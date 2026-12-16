from collections import defaultdict
from math import radians
from pathlib import Path
from random import Random
import sys
from tempfile import TemporaryDirectory

import bpy
import numpy as np
from mathutils import Matrix, Vector

TOWN_TREE = {
    'near_cards': 222,
    'far_cards': 72,
    'trunk_triangles': 245,
    'branch_triangles': 195,
    'branch_islands': 32,
    'texture_size': 2048,
    'source_resolution': '2k',
    'near_coverage': 1.32,
    'far_coverage': 1.42,
    'cluster_cell': 0.135,
    'far_card_size': [0.23, 0.38],
    'alpha_cutoff': 0.48,
    'min_area': 0.00000001,
    'seed': 451,
    'atlas_grid': 2,
    'atlas_margin': 0.004,
    'bake_samples': 16,
    'bake_fill': 1.05,
    'bake_colour': [0.72, 0.79, 0.82, 1.0],
    'bake_key': 10,
    'bake_frame': 1.04,
    'shoots': [(0.0, 0, 0, 1.0), (0.04, -38, 14, 0.94), (0.12, 42, -13, 0.92),
               (0.23, -58, -21, 0.76), (0.32, 54, 20, 0.73),
               (0.40, -31, 27, 0.74), (0.51, 27, -24, 0.62)],
    'card_size': [0.145, 0.28],
    'max_triangles': 900,
}


def image_for(roots: Path, asset: str, suffix: str) -> bpy.types.Image:
    path = next(roots.glob(f"{asset}_{suffix}_{TOWN_TREE['source_resolution']}.*"))
    image = bpy.data.images.load(str(path), check_existing=True)
    image.scale(TOWN_TREE['texture_size'], TOWN_TREE['texture_size'])
    return image


def material(roots: Path, asset: str, name: str, diffuse: str, alpha: bool) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    shader = nodes.get('Principled BSDF')
    colour = nodes.new('ShaderNodeTexImage')
    source = image_for(roots, asset, diffuse)
    if alpha:
        mask = image_for(roots, asset, 'leaves_alpha')
        mask.colorspace_settings.name = 'Non-Color'
        mask.scale(TOWN_TREE['texture_size'], TOWN_TREE['texture_size'])
        rgba = np.empty(TOWN_TREE['texture_size'] ** 2 * 4, dtype=np.float32)
        mask_pixels = np.empty_like(rgba)
        source.pixels.foreach_get(rgba)
        mask.pixels.foreach_get(mask_pixels)
        rgba[3::4] = mask_pixels[::4]
        source = bpy.data.images.new(f'{name}_RGBA', width=TOWN_TREE['texture_size'],
                                     height=TOWN_TREE['texture_size'], alpha=True)
        source.pixels.foreach_set(rgba)
        source.pack()
    colour.image = source
    if not alpha:
        pixels = np.empty(TOWN_TREE['texture_size'] ** 2 * 4, dtype=np.float32)
        source.pixels.foreach_get(pixels)
        resized = bpy.data.images.new(f"{asset}_{diffuse}_{TOWN_TREE['texture_size']}", width=TOWN_TREE['texture_size'],
                                      height=TOWN_TREE['texture_size'])
        resized.pixels.foreach_set(pixels)
        resized.pack()
        colour.image = resized
    mat.node_tree.links.new(colour.outputs['Color'], shader.inputs['Base Color'])
    shader.inputs['Roughness'].default_value = 0.88
    if alpha:
        mat.surface_render_method = 'DITHERED'
        threshold = nodes.new('ShaderNodeMath')
        threshold.operation = 'GREATER_THAN'
        threshold.inputs[1].default_value = TOWN_TREE['alpha_cutoff']
        mat.node_tree.links.new(colour.outputs['Alpha'], threshold.inputs[0])
        mat.node_tree.links.new(threshold.outputs[0], shader.inputs['Alpha'])
    return mat


def bake_atlas(asset: str, leaf: bpy.types.Material, branch: bpy.types.Material) -> bpy.types.Image:
    samples = sorted((obj for obj in bpy.data.objects
                      if obj.name.startswith(f'{asset}_leaves_') and obj.name.endswith('_LOD1')), key=lambda obj: obj.name)
    original_scene = bpy.context.window.scene
    scene = bpy.data.scenes.new('Canopy cards')
    bpy.context.window.scene = scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = TOWN_TREE['bake_samples']
    scene.cycles.use_denoising = True
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.view_settings.view_transform = 'Standard'
    scene.world = bpy.data.worlds.new('Canopy fill')
    scene.world.use_nodes = True
    background = scene.world.node_tree.nodes.get('Background')
    background.inputs['Strength'].default_value = TOWN_TREE['bake_fill']
    background.inputs['Color'].default_value = TOWN_TREE['bake_colour']
    grid = TOWN_TREE['atlas_grid']
    size = TOWN_TREE['texture_size']
    tile = size // grid
    scene.render.resolution_x = scene.render.resolution_y = tile
    scene.render.resolution_percentage = 100
    atlas = np.zeros((size, size, 4), dtype=np.float32)
    camera = bpy.data.objects.new('Canopy camera', bpy.data.cameras.new('Canopy camera'))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.type = 'ORTHO'
    key = bpy.data.objects.new('Canopy key', bpy.data.lights.new('Canopy key', 'AREA'))
    scene.collection.objects.link(key)
    key.data.energy = TOWN_TREE['bake_key']
    with TemporaryDirectory(prefix='rainline-canopy-') as directory:
        for index in range(grid * grid):
            subjects: list[bpy.types.Object] = []
            branches: list[Vector] = []
            lead = samples[index % len(samples)]
            length = max(vertex.co.y for vertex in lead.data.vertices)
            for shoot, (offset, yaw, pitch, scale) in enumerate(TOWN_TREE['shoots']):
                subject = samples[(index + shoot) % len(samples)].copy()
                subject.data = subject.data.copy()
                scene.collection.objects.link(subject)
                for slot in subject.material_slots:
                    slot.material = leaf if slot.material and 'leaves' in slot.material.name else branch
                relative_length = length / max(vertex.co.y for vertex in subject.data.vertices)
                transform = (Matrix.Translation((0, length * offset, 0))
                             @ Matrix.Rotation(radians(yaw), 4, 'Z')
                             @ Matrix.Rotation(radians(pitch), 4, 'X')
                             @ Matrix.Scale(scale * relative_length, 4))
                subject.matrix_world = transform
                branches.extend(transform @ vertex.co for vertex in subject.data.vertices)
                subjects.append(subject)
            points = np.array(branches)
            spans = np.ptp(points, axis=0)
            centre = Vector((points.min(axis=0) + points.max(axis=0)) * 0.5)
            direction = Vector((0.14, -0.24, 0.23))
            direction[int(np.argmin(spans))] = 1
            direction.normalize()
            camera.location = centre + direction * 2
            orientation = (centre - camera.location).to_track_quat('-Z', 'Y')
            camera.rotation_euler = orientation.to_euler()
            axes = np.asarray(orientation.to_matrix())[:, :2]
            projection = points @ axes
            mid = 0.5 * (projection.min(axis=0) + projection.max(axis=0))
            camera.location += Vector(axes @ (mid - np.asarray(centre) @ axes))
            camera.data.ortho_scale = float(np.ptp(projection, axis=0).max()) * TOWN_TREE['bake_frame']
            key.location = centre + Vector((-0.38, -0.24, 0.63))
            key.rotation_euler = (centre - key.location).to_track_quat('-Z', 'Y').to_euler()
            key.data.size = camera.data.ortho_scale
            path = Path(directory) / f'card-{index}.png'
            scene.render.filepath = str(path)
            bpy.ops.render.render(write_still=True)
            image = bpy.data.images.load(str(path))
            pixels = np.empty(tile * tile * 4, dtype=np.float32)
            image.pixels.foreach_get(pixels)
            x, y = (index % grid) * tile, (index // grid) * tile
            atlas[y:y + tile, x:x + tile] = pixels.reshape(tile, tile, 4)
            bpy.data.images.remove(image)
            for subject in subjects:
                mesh = subject.data
                bpy.data.objects.remove(subject, do_unlink=True)
                bpy.data.meshes.remove(mesh)
    bpy.context.window.scene = original_scene
    bpy.data.scenes.remove(scene)
    image = bpy.data.images.new('CanopyAtlas', width=size, height=size, alpha=True)
    image.pixels.foreach_set(atlas.ravel())
    image.pack()
    return image


def atlas_material(source: bpy.types.Material, atlas: bpy.types.Image) -> bpy.types.Material:
    mat = source.copy()
    mat.name = 'Crown cards'
    for node in mat.node_tree.nodes:
        if node.type == 'TEX_IMAGE':
            node.image = atlas
    return mat


def make_mesh(name: str, vertices: list, faces: list, uv_faces: list,
              mat: bpy.types.Material) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    uv = mesh.uv_layers.new(name='UVMap').data
    for face, corners in zip(mesh.polygons, uv_faces):
        face.use_smooth = True
        for loop, coord in zip(face.loop_indices, corners):
            uv[loop].uv = coord
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def components(source: bpy.types.Mesh, material_index: int) -> tuple[dict[int, int], list[list[int]]]:
    parents = list(range(len(source.vertices)))

    def root(index: int) -> int:
        while parents[index] != index:
            parents[index] = parents[parents[index]]
            index = parents[index]
        return index

    used: dict[int, int] = {}
    for face in source.polygons:
        if face.material_index != material_index:
            continue
        first = root(face.vertices[0])
        for index, loop in zip(face.vertices, face.loop_indices):
            parents[root(index)] = first
            used[index] = loop
    groups: defaultdict[int, list[int]] = defaultdict(list)
    for vertex in used:
        groups[root(vertex)].append(vertex)
    return used, list(groups.values())


def wood(source: bpy.types.Mesh, material_index: int, mat: bpy.types.Material,
         branch: bool, anchor: np.ndarray, height: float, name: str) -> bpy.types.Object:
    remap: dict[int, int] = {}
    vertices: list = []
    faces: list = []
    face_uv: list = []
    layer = source.uv_layers[1 if branch and len(source.uv_layers) > 1 else 0].data
    kept_vertices: set[int] | None = None
    if branch:
        _, islands = components(source, material_index)
        islands.sort(key=lambda island: float(np.linalg.norm(np.ptp(
            [source.vertices[index].co for index in island], axis=0))), reverse=True)
        kept_vertices = {index for island in islands[:TOWN_TREE['branch_islands']] for index in island}
    for face in source.polygons:
        if face.material_index != material_index or (kept_vertices is not None and face.vertices[0] not in kept_vertices):
            continue
        corners: list[int] = []
        for index in face.vertices:
            if index not in remap:
                remap[index] = len(vertices)
                vertices.append((np.asarray(source.vertices[index].co) - anchor) / height)
            corners.append(remap[index])
        faces.append(corners)
        face_uv.append([tuple(layer[i].uv) for i in face.loop_indices])
    obj = make_mesh(name, vertices, faces, face_uv, mat)
    bpy.context.view_layer.objects.active = obj
    modifier = obj.modifiers.new('Triangle budget', 'DECIMATE')
    budget = TOWN_TREE['branch_triangles' if branch else 'trunk_triangles']
    obj.data.calc_loop_triangles()
    modifier.ratio = min(1, budget / len(obj.data.loop_triangles))
    modifier.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    return obj


def leaf_components(source: bpy.types.Mesh, leaf_slot: int,
                    coordinates: np.ndarray) -> list[list[tuple[np.ndarray, tuple[float, float]]]]:
    loops, groups = components(source, leaf_slot)
    uv = source.uv_layers[0].data
    return [[(coordinates[index], tuple(uv[loops[index]].uv)) for index in group]
            for group in groups if len(group) >= 3]


def cards(groups: list, name: str, limit: int, spread: float,
          mat: bpy.types.Material, size_range: list[float]) -> bpy.types.Object:
    vertices: list = []
    faces: list = []
    face_uv: list = []
    grid = TOWN_TREE['atlas_grid']
    margin = TOWN_TREE['atlas_margin']
    for group in groups:
        xyz = np.array([point for point, _ in group])
        uv = np.array([coord for _, coord in group])
        left, bottom = uv.min(axis=0)
        right, top = uv.max(axis=0)
        if (right - left) * (top - bottom) <= TOWN_TREE['min_area']:
            continue
        corners = np.array([(left, bottom), (right, bottom), (right, top), (left, top)])
        mapping, _, rank, _ = np.linalg.lstsq(np.column_stack((uv, np.ones(len(uv)))), xyz, rcond=None)
        if rank != 3:
            continue
        positions = np.column_stack((corners, np.ones(len(corners)))) @ mapping
        centre = positions.mean(axis=0)
        u_axis = positions[1] - positions[0]
        v_axis = positions[3] - positions[0]
        width, height = np.linalg.norm(u_axis), np.linalg.norm(v_axis)
        if min(width, height) ** 2 <= TOWN_TREE['min_area']:
            continue
        side = float(np.clip(np.hypot(width, height) * spread, *size_range))
        u_axis *= side / (2 * width)
        v_axis *= side / (2 * height)
        first = len(vertices)
        vertices.extend([centre - u_axis - v_axis, centre + u_axis - v_axis,
                         centre + u_axis + v_axis, centre - u_axis + v_axis])
        index = len(faces) % (grid * grid)
        u, v = (index % grid) / grid, (index // grid) / grid
        edge = 1 / grid - margin
        face_uv.append([(u + margin, v + margin), (u + edge, v + margin),
                        (u + edge, v + edge), (u + margin, v + edge)])
        faces.append((first, first + 1, first + 2, first + 3))
        if len(faces) == limit:
            break
    return make_mesh(name, vertices, faces, face_uv, mat)


def main() -> None:
    asset, out = sys.argv[sys.argv.index('--') + 1:]
    src = bpy.data.objects[f'{asset}_LOD1'].data
    roots = Path(bpy.data.filepath).parent / 'textures'
    leaf_slot = next(i for i, mat in enumerate(src.materials) if 'leaves' in mat.name)
    branch_slot = next(i for i, mat in enumerate(src.materials) if 'branch' in mat.name)
    trunk_slot = next(i for i in range(len(src.materials)) if i not in [leaf_slot, branch_slot])
    xyz = np.zeros(len(src.vertices) * 3, dtype=np.float32)
    src.vertices.foreach_get('co', xyz)
    xyz = xyz.reshape(-1, 3)
    low = xyz[:, 2].min()
    height = float(xyz[:, 2].max() - low)
    roots_xy = np.median(xyz[xyz[:, 2] < low + height * 0.035, :2], axis=0)
    anchor = np.array([*roots_xy, low])
    branch_suffix = 'branches_diff' if (roots / f"{asset}_branches_diff_{TOWN_TREE['source_resolution']}.png").exists() else 'branch_diff'
    bark_mat = material(roots, asset, 'Bark', 'diff', False)
    branch_mat = material(roots, asset, 'Branches', branch_suffix, False)
    leaf_mat = material(roots, asset, 'Foliage', 'leaves_diff', True)
    crown_mat = atlas_material(leaf_mat, bake_atlas(asset, leaf_mat, branch_mat))
    parts = [
        wood(src, trunk_slot, bark_mat, False, anchor, height, 'Bark'),
        wood(src, branch_slot, branch_mat, True, anchor, height, 'Branches'),
    ]
    groups = leaf_components(src, leaf_slot, (xyz - anchor) / height)
    Random(TOWN_TREE['seed']).shuffle(groups)
    clusters: defaultdict[tuple[int, ...], list] = defaultdict(list)
    for group in groups:
        centre = np.mean([point for point, _ in group], axis=0)
        cell = tuple(int(axis) for axis in np.floor(centre / TOWN_TREE['cluster_cell']))
        clusters[cell].append(group)
    groups = [group for layer in range(max(map(len, clusters.values())))
              for bucket in clusters.values() for group in bucket[layer:layer + 1]]
    parts.extend([
        cards(groups, 'CrownNear', TOWN_TREE['near_cards'], (len(groups) / TOWN_TREE['near_cards']) ** 0.5 * TOWN_TREE['near_coverage'], crown_mat, TOWN_TREE['card_size']),
        cards(groups, 'CrownFar', TOWN_TREE['far_cards'], (len(groups) / TOWN_TREE['far_cards']) ** 0.5 * TOWN_TREE['far_coverage'], crown_mat, TOWN_TREE['far_card_size']),
    ])
    bpy.ops.object.select_all(action='DESELECT')
    for part in parts:
        part.data.calc_loop_triangles()
    if sum(len(part.data.loop_triangles) for part in parts[:3]) >= TOWN_TREE['max_triangles']:
        raise ValueError('Near tree exceeds its triangle budget')
    for part in parts:
        part.select_set(True)
    bpy.ops.export_scene.gltf(filepath=out, use_selection=True, export_format='GLB',
                              export_image_format='WEBP', export_image_quality=82,
                              export_yup=True, export_cameras=False, export_lights=False)


if __name__ == '__main__':
    main()
