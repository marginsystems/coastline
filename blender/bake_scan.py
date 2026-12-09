from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

BAKE_SCAN = {
    'texture_size': 1024,
    'shadow_size': 256,
    'samples': 128,
    'cage_share': 0.03,
    'ao_distance_share': 0.35,
    'ao_strength': 0.7,
    'shadow_distance_share': 0.6,
    'shadow_reach': 1.9,
    'shadow_floor': 0.0,
    'shadow_fade': [0.62, 0.98],
    'margin': 16,
    'image_quality': 84,
}


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = BAKE_SCAN['samples']
    scene.cycles.use_denoising = False
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for backend in ('METAL', 'NONE'):
        try:
            prefs.compute_device_type = backend
            break
        except TypeError:
            continue
    prefs.get_devices()
    for device in prefs.devices:
        device.use = True
    scene.cycles.device = 'GPU' if prefs.compute_device_type != 'NONE' else 'CPU'
    world = bpy.data.worlds.new('BakeSky')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.0
    scene.world = world


def import_scan(path: Path) -> bpy.types.Object:
    bpy.ops.import_scene.gltf(filepath=str(path))
    meshes = [obj for obj in bpy.context.selected_objects if obj.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    high = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    xyz = np.zeros(len(high.data.vertices) * 3, dtype=np.float32)
    high.data.vertices.foreach_get('co', xyz)
    xyz = xyz.reshape(-1, 3)
    centre = np.array([(xyz[:, 0].min() + xyz[:, 0].max()) / 2, (xyz[:, 1].min() + xyz[:, 1].max()) / 2, xyz[:, 2].min()])
    high.data.transform(Matrix.Translation(-Vector(centre.tolist())))
    high.data.update()
    high.name = 'ScanHigh'
    return high


def extent(obj: bpy.types.Object) -> np.ndarray:
    xyz = np.zeros(len(obj.data.vertices) * 3, dtype=np.float32)
    obj.data.vertices.foreach_get('co', xyz)
    xyz = xyz.reshape(-1, 3)
    return xyz.max(axis=0) - xyz.min(axis=0)


def triangles(obj: bpy.types.Object) -> int:
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def decimate(high: bpy.types.Object, target: int) -> bpy.types.Object:
    low = high.copy()
    low.data = high.data.copy()
    low.name = 'Scan'
    bpy.context.collection.objects.link(low)
    modifier = low.modifiers.new('Decimate', 'DECIMATE')
    modifier.ratio = min(1.0, target / max(triangles(high), 1))
    bpy.ops.object.select_all(action='DESELECT')
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    bpy.ops.object.modifier_apply(modifier='Decimate')
    low.active_material = high.active_material.copy()
    return low


def bake_target(obj: bpy.types.Object, name: str, size: int, colour: bool) -> bpy.types.Image:
    image = bpy.data.images.new(name, size, size, alpha=False, float_buffer=not colour)
    image.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
    nodes = obj.active_material.node_tree.nodes
    node = nodes.new('ShaderNodeTexImage')
    node.image = image
    nodes.active = node
    return image


def bake(kind: str, active: bpy.types.Object, selected: list[bpy.types.Object], cage: float = 0.0) -> None:
    bpy.ops.object.select_all(action='DESELECT')
    for obj in selected:
        obj.select_set(True)
    active.select_set(True)
    bpy.context.view_layer.objects.active = active
    settings = bpy.context.scene.render.bake
    settings.margin = BAKE_SCAN['margin']
    settings.use_selected_to_active = bool(selected)
    settings.cage_extrusion = cage
    settings.normal_space = 'TANGENT'
    bpy.ops.object.bake(type=kind)


def bake_scene_ao(receiver: bpy.types.Object) -> None:
    bake('AO', receiver, [])


def pixels(image: bpy.types.Image) -> np.ndarray:
    data = np.zeros(image.size[0] * image.size[1] * 4, dtype=np.float32)
    image.pixels.foreach_get(data)
    return data.reshape(image.size[1], image.size[0], 4)


def material_image(obj: bpy.types.Object, socket: str) -> bpy.types.ShaderNodeTexImage | None:
    tree = obj.active_material.node_tree
    principled = next(node for node in tree.nodes if node.type == 'BSDF_PRINCIPLED')
    stack = [link.from_node for link in principled.inputs[socket].links]
    while stack:
        node = stack.pop()
        if node.type == 'TEX_IMAGE':
            return node
        stack.extend(link.from_node for socket_in in node.inputs for link in socket_in.links)
    return None


def finish_rock(low: bpy.types.Object, high: bpy.types.Object, size: np.ndarray) -> None:
    texture = BAKE_SCAN['texture_size']
    world = bpy.context.scene.world
    normal = bake_target(low, 'ScanNormal', texture, False)
    bake('NORMAL', low, [high], float(size.max()) * BAKE_SCAN['cage_share'])
    high.hide_render = True
    world.light_settings.distance = float(size.max()) * BAKE_SCAN['ao_distance_share']
    occlusion = bake_target(low, 'ScanOcclusion', texture, False)
    bake('AO', low, [])
    colour = material_image(low, 'Base Color')
    if colour is None:
        raise ValueError('scan has no base colour texture')
    albedo = colour.image.copy()
    albedo.scale(texture, texture)
    shade = pixels(occlusion)[:, :, :1]
    mixed = pixels(albedo)
    mixed[:, :, :3] *= 1.0 - BAKE_SCAN['ao_strength'] * (1.0 - shade)
    albedo.pixels.foreach_set(mixed.ravel())
    albedo.update()
    colour.image = albedo
    normal_node = material_image(low, 'Normal')
    if normal_node is None:
        raise ValueError('scan has no normal map')
    normal_node.image = normal
    for node in low.active_material.node_tree.nodes:
        if node.type == 'TEX_IMAGE' and node.image and node.image not in (albedo, normal) and node.image.size[0] > texture:
            node.image.scale(texture, texture)
    for node in list(low.active_material.node_tree.nodes):
        if node.type == 'TEX_IMAGE' and node.image == occlusion:
            low.active_material.node_tree.nodes.remove(node)


def bake_shadow(low: bpy.types.Object, size: np.ndarray, out: Path) -> None:
    reach = float(max(size[0], size[1])) * BAKE_SCAN['shadow_reach']
    bpy.ops.mesh.primitive_plane_add(size=reach, location=(0, 0, BAKE_SCAN['shadow_floor']))
    plane = bpy.context.view_layer.objects.active
    plane.data.materials.append(bpy.data.materials.new('ShadowCatcher'))
    plane.active_material.use_nodes = True
    bpy.context.scene.world.light_settings.distance = float(size.max()) * BAKE_SCAN['shadow_distance_share']
    shadow = bake_target(plane, 'ScanShadow', BAKE_SCAN['shadow_size'], False)
    bake_scene_ao(plane)
    lit = pixels(shadow)[:, :, 0]
    grid = np.linspace(-1.0, 1.0, lit.shape[0])
    radius = np.sqrt(grid[None, :] ** 2 + grid[:, None] ** 2)
    inner, outer = BAKE_SCAN['shadow_fade']
    t = np.clip((radius - inner) / (outer - inner), 0.0, 1.0)
    alpha = np.clip(1.0 - lit, 0.0, 1.0) * (1.0 - t * t * (3.0 - 2.0 * t))
    rgba = np.zeros((*alpha.shape, 4), dtype=np.float32)
    rgba[:, :, 3] = alpha
    image = bpy.data.images.new('ShadowDecal', BAKE_SCAN['shadow_size'], BAKE_SCAN['shadow_size'], alpha=True)
    image.pixels.foreach_set(rgba.ravel())
    image.filepath_raw = str(out)
    image.file_format = 'PNG'
    image.save()
    bpy.data.objects.remove(plane)
    print(f'shadow reach {reach:.3f}')


def main() -> None:
    source, out, shadow_out, target = sys.argv[sys.argv.index('--') + 1:]
    reset_scene()
    high = import_scan(Path(source))
    size = extent(high)
    low = decimate(high, int(target))
    finish_rock(low, high, size)
    bpy.data.objects.remove(high)
    bake_shadow(low, size, Path(shadow_out))
    bpy.ops.object.select_all(action='DESELECT')
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    print(f'triangles {triangles(low)} size {size[0]:.3f} {size[1]:.3f} {size[2]:.3f}')
    bpy.ops.export_scene.gltf(filepath=out, use_selection=True, export_format='GLB',
                              export_image_format='WEBP', export_image_quality=BAKE_SCAN['image_quality'],
                              export_yup=True, export_cameras=False, export_lights=False)


if __name__ == '__main__':
    main()
