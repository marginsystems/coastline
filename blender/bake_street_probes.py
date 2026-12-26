import argparse
import hashlib
import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree


HEIGHTS = (0.38, 1.72, 4.2, 8.4)
SPACING = 2
COARSE = 4
PADDING = 16
DETAIL_RADIUS = 11
WALL_GUARD = 0.13
BOUNCES = 4
SAMPLES = 128
BATCH = 24576
PROBE_RADIUS = 0.002
SKY_EXPOSURE = 1.25
SUN_POWER = 10.8
SUN_SRGB = (255, 230, 200)
AXES = [(1, 0, 0), (-1, 0, 0), (0, 0, 1), (0, 0, -1), (0, -1, 0), (0, 1, 0)]
LUMA = np.array([0.2126, 0.7152, 0.0722], 'f')
ROOT = Path(__file__).resolve().parents[1]


def xyz(coords):
    return np.asarray(coords, 'f').reshape(-1, 3)[:, [0, 2, 1]] * np.array([1, -1, 1], 'f')


def diffuse(name, rgb):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    tree = material.node_tree
    shader = tree.nodes.new('ShaderNodeBsdfDiffuse')
    shader.inputs['Color'].default_value = (*rgb, 1)
    tree.links.new(shader.outputs[0], tree.nodes.get('Material Output').inputs[0])
    return material


def load_geometry(scene, layout):
    terrain = {}
    for part in layout['meshes']:
        points = xyz(part['positions'])
        tris = np.asarray(part['indices'], 'i').reshape(-1, 3)
        name = part['name']
        if name in {'hills', 'sand', 'canopy', 'roofs', 'asphalt', 'ramps'}:
            terrain[name] = BVHTree.FromPolygons(points.tolist(), tris.tolist(), all_triangles=True)
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(points.tolist(), [], tris.tolist())
        mesh.materials.append(diffuse(name, part['color']))
        scene.collection.objects.link(bpy.data.objects.new(name, mesh))
    return terrain


def daylight(scene, layout, path):
    sky = layout['panorama']
    sx, sy, sz = layout['sun']
    photo = bpy.data.images.load(str(path))
    w, h = photo.size
    if (w, h) != (4096, 2048):
        raise ValueError('Expected the shipped 4K sky')
    pixels = np.empty((h, w, 4), 'f')
    photo.pixels.foreach_get(pixels.ravel())
    output = np.zeros_like(pixels)
    output[:, :, 3] = 1
    bearing = ((np.arange(w) + 0.5) / w - 0.5) * 2 * math.pi - math.atan2(sz, sx)
    t = np.clip((np.cos(bearing) - 0.3) / 0.7, 0, 1)
    slope = np.clip(sy / math.hypot(sx, sz), 0.18, 4)
    scale = sky['horizonScale'] + t * t * (3 - 2 * t) * (
        math.tan(math.radians(sky['sunElevation'])) / slope - sky['horizonScale'])
    source_u = np.floor((bearing / (2 * math.pi) + sky['sunU']) * w).astype(int) % w
    for y in range(h // 2, h):
        angle = ((y + 0.5) / h - 0.5) * math.pi
        source_v = np.floor(h * (0.5 + np.arctan(math.tan(angle) * scale) / math.pi)).astype(int)
        rgb = pixels[source_v, source_u, :3] * SKY_EXPOSURE
        output[y, :, :3] = rgb / (1 + 0.22 * np.maximum(rgb @ LUMA - 2.4, 0))[:, None]
    image = bpy.data.images.new('Malibu diffuse sky', w, h, float_buffer=True)
    image.pixels.foreach_set(output.ravel())
    image.update()
    bpy.data.images.remove(photo)
    scene.world = bpy.data.worlds.new('Malibu daylight')
    scene.world.use_nodes = True
    tree = scene.world.node_tree
    env = tree.nodes.new('ShaderNodeTexEnvironment')
    env.image = image
    background = tree.nodes.get('Background')
    tree.links.new(env.outputs['Color'], background.inputs['Color'])
    light = bpy.data.lights.new('Indirect sun', 'SUN')
    light.color = [((v / 255 + 0.055) / 1.055) ** 2.4 for v in SUN_SRGB]
    lamp = bpy.data.objects.new(light.name, light)
    scene.collection.objects.link(lamp)
    lamp.rotation_euler = Vector((-sx, sz, -sy)).to_track_quat('-Z', 'Y').to_euler()
    return background.inputs['Strength'], light


def receivers(points):
    axes = np.asarray(AXES, 'f')
    u = np.roll(axes, 1, axis=1)
    v = np.cross(axes, u)
    offsets = np.stack([axes - u - v, axes + u - v, axes + u + v, axes - u + v], axis=1)
    positions = xyz(points)[:, None, None, :] + offsets * PROBE_RADIUS
    faces = len(points) * len(axes)
    width = min(faces, 512)
    height = math.ceil(faces / width)
    rows, cols = np.divmod(np.arange(faces), width)
    coordinates = np.stack([cols, rows], axis=1)[:, None, :] + np.array([[0, 0], [1, 0], [1, 1], [0, 1]])
    mesh = bpy.data.meshes.new('White diffuse receivers')
    mesh.vertices.add(faces * 4)
    mesh.vertices.foreach_set('co', positions.ravel())
    mesh.loops.add(faces * 4)
    mesh.loops.foreach_set('vertex_index', np.arange(faces * 4, dtype='i'))
    mesh.polygons.add(faces)
    mesh.polygons.foreach_set('loop_start', np.arange(0, faces * 4, 4, dtype='i'))
    mesh.update()
    uv = mesh.uv_layers.new()
    uv.data.foreach_set('uv', (coordinates / [width, height]).astype('f').ravel())
    ob = bpy.data.objects.new('Probe capture', mesh)
    bpy.context.scene.collection.objects.link(ob)
    for channel in ('diffuse', 'glossy', 'transmission', 'shadow', 'volume_scatter'):
        setattr(ob, 'visible_' + channel, False)
    material = diffuse('Probe white', (1, 1, 1))
    mesh.materials.append(material)
    image = bpy.data.images.new('Irradiance', width, height, float_buffer=True)
    tree = material.node_tree
    target = tree.nodes.new('ShaderNodeTexImage')
    target.image = image
    tree.nodes.active = target
    return ob, image


def capture(points, sky, sun):
    ob, image = receivers(points)
    mesh = ob.data
    material = mesh.materials[0]
    try:
        bpy.ops.object.select_all(action='DESELECT')
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        fields = []
        for solar in (False, True):
            sky.default_value = 0 if solar else 1
            sun.energy = SUN_POWER if solar else 0
            passes = {'INDIRECT'} if solar else {'DIRECT', 'INDIRECT'}
            if 'FINISHED' not in bpy.ops.object.bake(type='DIFFUSE', pass_filter=passes, margin=0):
                raise RuntimeError('Street probe bake failed')
            pixels = np.empty((image.size[0] * image.size[1], 4), 'f')
            image.pixels.foreach_get(pixels.ravel())
            samples = pixels[:len(points) * 6]
            if not np.isfinite(samples).all() or np.any(samples[:, 3] < 0.99):
                raise ValueError('Missing or invalid probe faces')
            fields.append(samples[:, :3].reshape(-1, 6, 3).copy())
        return np.stack(fields, axis=1)
    finally:
        bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.meshes.remove(mesh)
        bpy.data.materials.remove(material)
        bpy.data.images.remove(image)


def setup(layout, path, samples):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = samples
    scene.cycles.max_bounces = BOUNCES
    scene.cycles.diffuse_bounces = BOUNCES
    scene.cycles.use_denoising = False
    scene.cycles.use_adaptive_sampling = False
    scene.render.bake.margin = 0
    terrain = load_geometry(scene, layout)
    sky, sun = daylight(scene, layout, path)
    return terrain, sky, sun


def axis(start, end):
    origin = math.floor((start - PADDING) / SPACING)
    steps = math.ceil(((end + PADDING) / SPACING - origin) / COARSE) * COARSE
    return (np.arange(steps + 1, dtype='f') + origin) * SPACING


def profile(xs, zs, terrain):
    heights = np.zeros((len(zs), len(xs)), 'f')
    for tree in (terrain['hills'], terrain['sand']):
        for j, z in enumerate(zs):
            for i, x in enumerate(xs):
                point = tree.ray_cast((x, -z, 180), (0, 0, -1), 200)[0]
                if point is not None:
                    heights[j, i] = max(heights[j, i], point.z)
    return heights


def layout_grid(layout, terrain):
    bounds = layout['bounds']
    xs = axis(bounds['minX'], bounds['maxX'])
    zs = axis(bounds['minZ'], bounds['maxZ'])
    floor = profile(xs, zs, terrain)
    if floor.max() > 85:
        raise ValueError('Terrain exceeds the probe height range')
    solid = np.zeros((len(HEIGHTS), len(zs), len(xs)), bool)
    detail = np.zeros_like(solid)
    for x, y, z, width, height, depth, yaw in layout['boxes']:
        c, s = math.cos(yaw), math.sin(yaw)
        dx = (abs(c) * width + abs(s) * depth) / 2 + DETAIL_RADIUS
        dz = (abs(s) * width + abs(c) * depth) / 2 + DETAIL_RADIUS
        ix = slice(*np.searchsorted(xs, [x - dx, x + dx]))
        iz = slice(*np.searchsorted(zs, [z - dz, z + dz]))
        px, pz = xs[None, ix] - x, zs[iz, None] - z
        gap_x = np.abs(c * px - s * pz) - width / 2
        gap_z = np.abs(s * px + c * pz) - depth / 2
        side = np.maximum(gap_x, gap_z)
        for k, lift in enumerate(HEIGHTS):
            gap_y = np.abs(floor[iz, ix] + lift - y) - height / 2
            solid[k, iz, ix] |= (side < WALL_GUARD) & (gap_y < WALL_GUARD)
            detail[k, iz, ix] |= (side < DETAIL_RADIUS) & (gap_y < DETAIL_RADIUS)
    for j, z in enumerate(zs):
        for i, x in enumerate(xs):
            if terrain['asphalt'].ray_cast((x, -z, 1), (0, 0, -1), 2)[0] is not None:
                detail[:, j, i] = True
            for k, lift in enumerate(HEIGHTS):
                p = (x, -z, floor[j, i] + lift)
                for shape in ('canopy', 'roofs', 'ramps'):
                    hit, normal, _, distance = terrain[shape].ray_cast(p, (0, 0, 1), 20)
                    if hit is not None and (normal.z > 0 or distance < WALL_GUARD):
                        solid[k, j, i] = True
    selected = detail.copy()
    selected[:, ::COARSE, ::COARSE] = True
    selected &= ~solid
    return xs, zs, floor, selected, solid


def reduce_faces(rgb):
    if not np.isfinite(rgb).all() or rgb.max() <= 0:
        raise ValueError('No usable irradiance')
    diff = rgb[:, ::2] - rgb[:, 1::2]
    moment = diff @ LUMA
    strength = np.linalg.norm(moment, axis=1, keepdims=True)
    incoming = moment / np.maximum(strength, 1e-6)
    ambient = np.minimum(rgb[:, ::2], rgb[:, 1::2]).mean(axis=1)
    color = np.maximum((diff * incoming[:, :, None]).sum(axis=1), 0)
    return np.c_[moment, ambient @ LUMA, color + ambient, np.ones(len(rgb), 'f')]


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def bake(source, output):
    layout = json.loads(source.read_text())
    hdr = ROOT / 'public' / layout['panorama']['path']
    terrain, sky, sun = setup(layout, hdr, SAMPLES)
    xs, zs, floor, selected, solid = layout_grid(layout, terrain)
    count = int(selected.sum())
    print('Street grid', len(xs), len(zs), 'captures', count, 'masked', solid.sum(), flush=True)
    layers = {}
    done = 0
    for k, lift in enumerate(HEIGHTS):
        rows, cols = np.where(selected[k])
        points = np.c_[xs[cols], floor[rows, cols] + lift, zs[rows]]
        values = np.empty((2, len(points), 8), 'f')
        for start in range(0, len(points), BATCH):
            subset = points[start:start + BATCH]
            samples = capture(subset, sky, sun)
            for channel in (0, 1):
                values[channel, start:start + len(subset)] = reduce_faces(samples[:, channel])
            done += len(subset)
            print('Captured', done, '/', count, 'probes at', lift, 'm', flush=True)
        layers['level' + str(k)] = values[:, :, :7].copy()
    header = json.dumps({
        'version': 1, 'blender': bpy.app.version_string, 'samples': SAMPLES, 'bounces': BOUNCES,
        'sun': layout['sun'], 'panorama': layout['panorama'], 'skyHash': digest(hdr),
        'sceneHash': digest(source), 'count': count, 'masked': int(solid.sum()),
        'origin': [float(xs[0]), float(zs[0])], 'width': len(xs), 'depth': len(zs),
        'spacing': SPACING, 'coarse': COARSE, 'heights': HEIGHTS,
    }, separators=(',', ':'))
    np.savez(output, header=header, floor=floor, selected=selected, solid=solid, **layers)
    print(header, output.stat().st_size, flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('scene', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
    bake(args.scene, args.output)
