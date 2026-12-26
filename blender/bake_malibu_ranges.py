import argparse
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bake_street_probes import BOUNCES, LUMA, ROOT, SUN_POWER, daylight, diffuse, digest

SAMPLES = 128
ALBEDO = (0.113, 0.103, 0.057)
SKY = {'path': 'hdr/malibu_sky_4k.hdr', 'horizonScale': 1.45, 'sunU': 0.5952, 'sunElevation': 48}
ANGLE = (16.7 / 24 - 0.25) * 2 * math.pi
LIGHT = Vector((-math.cos(ANGLE), 0.82 * math.sin(ANGLE), 0.095)).normalized()


def survey(data):
    angles = data['angle'][::2]
    distance = data['radius'][::2]
    relief = data['heights'][::2, ::2] * data['quantum']
    vertices = np.stack([distance * np.sin(angles), distance * np.cos(angles), relief], axis=-1)
    height, width = relief.shape
    rows, cols = np.indices((height, width))
    uv = np.stack((cols / (width - 1), rows / (height - 1)), axis=-1)
    base = (rows * width + cols)[:-1, :-1].reshape(-1, 1)
    faces = (base + np.array([0, 1, width, 1, width + 1, width])).astype('i').reshape(-1, 3)
    mesh = bpy.data.meshes.new('Santa Monica Mountains')
    mesh.vertices.add(height * width)
    mesh.vertices.foreach_set('co', vertices.astype('f').ravel())
    mesh.loops.add(faces.size)
    mesh.loops.foreach_set('vertex_index', faces.ravel())
    mesh.polygons.add(len(faces))
    mesh.polygons.foreach_set('loop_start', np.arange(0, faces.size, 3, dtype='i'))
    mesh.polygons.foreach_set('use_smooth', np.ones(len(faces), dtype=bool))
    mesh.update()
    texture = mesh.uv_layers.new()
    texture.data.foreach_set('uv', uv.reshape(-1, 2)[faces].astype('f').ravel())
    mountains = bpy.data.objects.new(mesh.name, mesh)
    bpy.context.scene.collection.objects.link(mountains)
    mountains.select_set(True)
    bpy.context.view_layer.objects.active = mountains
    material = diffuse('Coastal scrub', ALBEDO)
    mesh.materials.append(material)
    target = material.node_tree.nodes.new('ShaderNodeTexImage')
    target.image = bpy.data.images.new('Valley light', width - 1, height - 1, float_buffer=True)
    material.node_tree.nodes.active = target
    return target.image


def capture(image, passes):
    if 'FINISHED' not in bpy.ops.object.bake(type='DIFFUSE', pass_filter=passes, margin=0):
        raise RuntimeError('Terrain bake failed')
    pixels = np.empty((image.size[1], image.size[0], 4), 'f')
    image.pixels.foreach_get(pixels.ravel())
    if not np.isfinite(pixels).all() or np.any(pixels[:, :, 3] < 0.99):
        raise ValueError('Missing pixels in mountain lighting')
    values = pixels[:, :, :3] @ LUMA
    print('Light levels', np.percentile(values, [0, 1, 5, 25, 50, 75, 95, 99, 100]), flush=True)
    return values


def bake(source, output):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = SAMPLES
    scene.cycles.max_bounces = BOUNCES
    scene.cycles.diffuse_bounces = BOUNCES
    scene.cycles.use_denoising = False
    scene.cycles.use_adaptive_sampling = False
    hdr = ROOT / 'public' / SKY['path']
    sky, sun = daylight(scene, {'panorama': SKY, 'sun': LIGHT}, hdr)
    sun.energy = 0
    with np.load(source) as data:
        image = survey(data)
    indirect = capture(image, {'DIRECT', 'INDIRECT'})
    sky.default_value = 0
    sun.energy = SUN_POWER
    lamp = next(obj for obj in scene.objects if obj.type == 'LIGHT')
    bounce = []
    for side in (1, -1):
        lamp.rotation_euler = Vector((-side * LIGHT.x, LIGHT.z, -LIGHT.y)).to_track_quat('-Z', 'Y').to_euler()
        bpy.context.view_layer.update()
        bounce.append(capture(image, {'INDIRECT'}))
    np.savez(output, sky=indirect, east=bounce[0], west=bounce[1], sky_hash=digest(hdr),
             survey_hash=digest(source), samples=SAMPLES, bounces=BOUNCES, blender=bpy.app.version_string)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('survey', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
    bake(args.survey, args.output)
