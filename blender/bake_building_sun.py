import argparse
import gzip
import io
import json
import math
from pathlib import Path
import struct
import sys
import tempfile
from collections import defaultdict

import bpy
import numpy as np


def cut(verts, axis, boundary, sign):
    result = []
    previous = verts[-1]
    distance = (previous[axis] - boundary) * sign
    for point in verts:
        next_distance = (point[axis] - boundary) * sign
        if (distance >= 0) != (next_distance >= 0):
            ratio = distance / (distance - next_distance)
            result.append(tuple(previous[i] + ratio * (point[i] - previous[i]) for i in range(3)))
        if next_distance >= 0:
            result.append(point)
        previous, distance = point, next_distance
    return result


def tiles_from_scene(data):
    basis = np.array(data['basis'], dtype=np.float64)
    grid = data['grid']
    metres = grid['metres']
    texel = metres / (grid['tile'] - 2 * grid['guard'])
    guard = grid['guard'] * texel
    tiles = defaultdict(list)
    for batch in data['meshes']:
        positions = np.array(batch['positions'], dtype=np.float64).reshape(-1, 3)
        indices = np.array(batch['indices'], dtype=np.int32).reshape(-1, 3)
        matrices = np.array(batch['transforms'], dtype=np.float64).reshape(-1, 4, 4).transpose(0, 2, 1)
        projected = np.einsum('vp,mpq,rq->mvr', positions, matrices[:, :3, :3].transpose(0, 2, 1), basis)
        projected += np.einsum('mp,rp->mr', matrices[:, :3, 3], basis)[:, None, :]
        if not np.isfinite(projected).all():
            raise ValueError('Non-finite geometry in the Malibu shadow bake')
        low = np.floor((projected[:, :, :2].min(axis=1) - guard) / metres).astype(int)
        high = np.floor((projected[:, :, :2].max(axis=1) + guard) / metres).astype(int)
        for i, (x, y) in enumerate(low.tolist()):
            tx, ty = high[i]
            if x == tx and y == ty:
                tiles[x, y].append((projected[i], indices))
                continue
            for triangle in projected[i, indices]:
                lo = np.floor((triangle[:, :2].min(axis=0) - guard) / metres).astype(int).tolist()
                hi = np.floor((triangle[:, :2].max(axis=0) + guard) / metres).astype(int).tolist()
                for col in range(lo[0], hi[0] + 1):
                    for row in range(lo[1], hi[1] + 1):
                        poly = [tuple(v) for v in triangle]
                        for axis, cell in enumerate((col, row)):
                            poly = cut(poly, axis, cell * metres - guard, 1) if poly else []
                            poly = cut(poly, axis, (cell + 1) * metres + guard, -1) if poly else []
                        if len(poly) >= 3:
                            faces = np.array([(0, j, j + 1) for j in range(1, len(poly) - 1)], dtype=np.int32)
                            tiles[col, row].append((np.array(poly), faces))
    return tiles, texel


def packed_scene(data):
    tiles, texel = tiles_from_scene(data)
    keys = sorted(tiles)
    grid = data['grid']
    tile = grid['tile']
    guard = texel * grid['guard']
    metres = grid['metres']
    columns = math.ceil(math.sqrt(len(keys)))
    rows = math.ceil(len(keys) / columns)
    width, height = columns * tile, rows * tile
    if max(width, height) > 4096:
        raise ValueError(f'Shadow atlas exceeds 4096 pixels: {width}x{height}')
    xmin, ymin = min(x for x, _ in keys), min(y for _, y in keys)
    cells = [max(x for x, _ in keys) - xmin + 1, max(y for _, y in keys) - ymin + 1]
    pages = []
    chunks = []
    triangles = []
    offset, depth_range = 0, 0.0
    for index, (x, y) in enumerate(keys):
        col, row = index % columns, index // columns
        pieces = tiles[x, y]
        origin = math.floor(min(points[:, 2].min() for points, _ in pieces)) - 1
        translation = np.array([(col * tile - width / 2) * texel - x * metres + guard,
            (row * tile - height / 2) * texel - y * metres + guard, -origin])
        pages.append((x, y, col * tile, row * tile, origin))
        for points, faces in pieces:
            chunks.append(points + translation)
            triangles.append(faces + offset)
            offset += len(points)
        depth_range = max(depth_range, max(points[:, 2].max() for points, _ in pieces) - origin)
    header = dict(width=width, height=height, minimum=[xmin, ymin], cells=cells, pages=pages, basis=data['basis'])
    vertices = np.concatenate(chunks).astype(np.float32)
    faces = np.concatenate(triangles)
    print(f'Malibu buildings: {data["buildings"]}; sources: {data["statistics"]}', flush=True)
    print(f'{len(keys)} pages; {width}x{height}; {len(faces)} triangles; {texel:.3f} m per texel; {depth_range:.2f} m depth', flush=True)
    return vertices, faces, header, texel, math.ceil(depth_range + 1)


def render(vertices, faces, header, texel, depth_range, output):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 1
    scene.cycles.use_denoising = False
    scene.cycles.filter_width = 0.01
    scene.cycles.pixel_filter_type = 'BOX'
    scene.cycles.max_bounces = 0
    if scene.world is None:
        scene.world = bpy.data.worlds.new('Unoccluded sky')
    scene.world.use_nodes = True
    scene.world.node_tree.nodes.get('Background').inputs['Strength'].default_value = 0

    mesh = bpy.data.meshes.new('Malibu opaque building geometry in sun space')
    mesh.vertices.add(len(vertices))
    mesh.vertices.foreach_set('co', vertices.ravel())
    mesh.loops.add(faces.size)
    mesh.loops.foreach_set('vertex_index', faces.ravel())
    mesh.polygons.add(len(faces))
    mesh.polygons.foreach_set('loop_start', np.arange(len(faces), dtype=np.int32) * 3)
    mesh.polygons.foreach_set('loop_total', np.full(len(faces), 3, dtype=np.int32))
    mesh.update(calc_edges=True)
    geometry = bpy.data.objects.new(mesh.name, mesh)
    scene.collection.objects.link(geometry)

    surface = bpy.data.materials.new('First visible surface depth')
    surface.use_nodes = True
    nodes = surface.node_tree.nodes
    links = surface.node_tree.links
    nodes.clear()
    position = nodes.new('ShaderNodeNewGeometry')
    xyz = nodes.new('ShaderNodeSeparateXYZ')
    emission = nodes.new('ShaderNodeEmission')
    end = nodes.new('ShaderNodeOutputMaterial')
    links.new(position.outputs['Position'], xyz.inputs['Vector'])
    links.new(xyz.outputs['Z'], emission.inputs['Color'])
    links.new(emission.outputs[0], end.inputs['Surface'])
    mesh.materials.append(surface)

    camera_data = bpy.data.cameras.new('Coastline afternoon sun direction')
    camera_data.type = 'ORTHO'
    camera_data.ortho_scale = max(header['width'], header['height']) * texel
    camera = bpy.data.objects.new(camera_data.name, camera_data)
    scene.collection.objects.link(camera)
    camera.location.z = depth_range + 2
    camera_data.clip_end = depth_range + 3
    scene.camera = camera
    scene.render.resolution_x = header['width']
    scene.render.resolution_y = header['height']
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_depth = '32'
    scene.render.image_settings.color_mode = 'RGB'
    scene.view_settings.view_transform = 'Raw'
    with tempfile.TemporaryDirectory() as temporary:
        scene.render.filepath = str(Path(temporary) / 'building-sun.exr')
        bpy.ops.render.render(write_still=True)
        image = bpy.data.images.load(scene.render.filepath)
        image.colorspace_settings.name = 'Non-Color'
        raw = np.empty(len(image.pixels), dtype=np.float32)
        image.pixels.foreach_get(raw)
        depth = raw.reshape(header['height'], header['width'], image.channels)[:, :, 0]
        header['depthStep'] = depth_range / 65534
        valid = depth > 0.01
        if not np.any(valid):
            raise ValueError('Cycles did not see any Coastline building geometry')
        depths = np.zeros(depth.shape, dtype=np.uint16)
        depths[valid] = np.rint(depth[valid] / header['depthStep']).astype(np.uint16) + 1
        prediction = np.diff(depths, axis=1, prepend=np.zeros((depth.shape[0], 1), dtype=np.uint16))
        print(f'Cycles measured {valid.sum()} occluder texels; depth from {depth[valid].min():.2f} to {depth[valid].max():.2f} m', flush=True)
        metadata = json.dumps(header, separators=(',', ':')).encode()
        with io.BytesIO() as target:
            with gzip.GzipFile(fileobj=target, filename='', mode='wb', compresslevel=9, mtime=0) as packed:
                packed.write(struct.pack('<I', len(metadata)))
                packed.write(metadata)
                packed.write(prediction.astype('<u2', copy=False).tobytes())
            compressed = target.getvalue()
        midpoint = (len(compressed) + 1) // 2
        output.write_bytes(compressed[:midpoint])
        output.with_name(f'{output.stem}-2{output.suffix}').write_bytes(compressed[midpoint:])
        print(f'Saved {output.name} and its second part ({len(compressed):,} bytes total)', flush=True)


args = argparse.ArgumentParser()
args.add_argument('scene', type=Path)
args.add_argument('output', nargs='?', type=Path, default=Path('public/models/scenery/malibu-building-sun.atlas'))
options = args.parse_args(sys.argv[sys.argv.index('--') + 1:])
scene_data = json.loads(options.scene.read_text())
render(*packed_scene(scene_data), options.output)
