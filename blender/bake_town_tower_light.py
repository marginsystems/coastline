from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import struct
import subprocess
import sys
import zlib
from typing import Any, Sequence

import bpy
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
FACES = (
    ((1, 1, 1), (1, -1, 1), (1, -1, -1), (1, 1, -1)),
    ((-1, 1, -1), (-1, -1, -1), (-1, -1, 1), (-1, 1, 1)),
    ((-1, 1, -1), (-1, 1, 1), (1, 1, 1), (1, 1, -1)),
    ((-1, -1, 1), (-1, -1, -1), (1, -1, -1), (1, -1, 1)),
    ((-1, 1, 1), (-1, -1, 1), (1, -1, 1), (1, 1, 1)),
    ((1, 1, -1), (1, -1, -1), (-1, -1, -1), (-1, 1, -1)),
)
CORNERS = ((0, 1), (0, 0), (1, 0), (1, 1))
CAMERA_POINTS = (
    ((-195, 5, 260), (-130, 51, -175), 42),
    ((310, 54, 255), (4, 52, -195), 42),
)
SUN_ENERGY = 1.92
SUN_ANGLE = 0.035
SKY_FILL = 0.27
LIGHTMAP_WHITE = 1.0
LIGHTMAP_LEVELS = 63
LIGHTMAP_BYTE_STEP = 4


def blender_point(game: Sequence[float]) -> Vector:
    x, y, z = game
    return Vector((x, -z, y))


def add_box(
    verts: list[Vector],
    quads: list[tuple[int, ...]],
    at: Sequence[float],
    size: Sequence[float],
    axis: Sequence[float] | None = None,
    pivot: Sequence[float] | None = None,
    yaw: float = 0,
) -> None:
    centre = Vector(at)
    orientation = Vector((0, 1, 0)).rotation_difference(Vector(axis).normalized()) if axis else None
    for face in FACES:
        start = len(verts)
        for corner in face:
            offset = Vector(tuple(a * b / 2 for a, b in zip(corner, size)))
            point = centre + (orientation @ offset if orientation else offset)
            if pivot is not None:
                x, y, z = point
                sine, cosine = math.sin(yaw), math.cos(yaw)
                point = Vector(pivot) + Vector((x * cosine + z * sine, y, z * cosine - x * sine))
            verts.append(blender_point(point))
        quads.append(tuple(range(start, start + len(face))))


def mesh_object(name: str, verts: list[Vector], quads: list[tuple[int, ...]]) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], quads)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def parts_object(
    name: str,
    parts: Sequence[dict[str, Any]],
    pivot: Sequence[float] | None = None,
    yaw: float = 0,
) -> bpy.types.Object:
    verts: list[Vector] = []
    quads: list[tuple[int, ...]] = []
    for part in parts:
        add_box(verts, quads, part['at'], part['size'], part.get('axis'), pivot, yaw)
    return mesh_object(name, verts, quads)


def constant_material(name: str, tint: int, roughness: float = 0.86) -> bpy.types.Material:
    colour = tuple(((tint >> n) & 255) / 255 for n in (16, 8, 0))
    linear = tuple(c / 12.92 if c < 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in colour)
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    bsdf = next(node for node in material.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*linear, 1)
    bsdf.inputs['Roughness'].default_value = roughness
    return material


def tint_parts(obj: bpy.types.Object, parts: Sequence[dict[str, Any]], materials: dict[int, bpy.types.Material]) -> None:
    indices: dict[int, int] = {}
    for index, part in enumerate(parts):
        tint = part['tint']
        if tint not in indices:
            if tint not in materials:
                materials[tint] = constant_material(f'Finish {tint:06x}', tint)
            indices[tint] = len(obj.data.materials)
            obj.data.materials.append(materials[tint])
        for face in range(len(FACES)):
            obj.data.polygons[index * len(FACES) + face].material_index = indices[tint]


def tower_mesh(plan: dict[str, Any]) -> bpy.types.Object:
    verts: list[Vector] = []
    quads: list[tuple[int, ...]] = []
    for section in plan['sections']:
        x, z, base, width, height, depth = (section[key] for key in ('x', 'z', 'base', 'width', 'height', 'depth'))
        add_box(verts, quads, (x, base + height / 2, z), (width, height, depth))
    obj = mesh_object('Malibu tower faces', verts, quads)
    uv = obj.data.uv_layers.new(name='Cycles lightmap')
    grid = plan['grid']
    tile, guard, columns, size = (grid[key] for key in ('tile', 'guard', 'columns', 'size'))
    for face in obj.data.polygons:
        x = face.index % columns * tile
        y = face.index // columns * tile
        for loop_index, (u, v) in zip(face.loop_indices, CORNERS):
            uv.data[loop_index].uv = ((x + guard + u * (tile - guard * 2)) / size, (y + guard + v * (tile - guard * 2)) / size)
    return obj


def add_sun(scene: bpy.types.Scene, direction: Sequence[float]) -> None:
    world = bpy.data.worlds.new('Afternoon sky bounce')
    world.use_nodes = True
    background = next(node for node in world.node_tree.nodes if node.type == 'BACKGROUND')
    background.inputs['Color'].default_value = (0.85, 0.91, 1, 1)
    background.inputs['Strength'].default_value = SKY_FILL
    scene.world = world
    light = bpy.data.lights.new('Fixed Malibu afternoon sun', 'SUN')
    light.energy = SUN_ENERGY
    light.angle = SUN_ANGLE
    sun = bpy.data.objects.new(light.name, light)
    bpy.context.collection.objects.link(sun)
    sun.rotation_euler = (-blender_point(direction)).to_track_quat('-Z', 'Y').to_euler()


def png_chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))


def write_lightmap(image: bpy.types.Image, path: Path) -> None:
    width, height = image.size
    pixels = np.empty(width * height * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    rgb = pixels.reshape(height, width, 4)[::-1, :, :3]
    value = rgb @ np.array((0.2126, 0.7152, 0.0722), dtype=np.float32)
    edges = np.pad(value, 1, mode='edge')
    horizontal = (edges[:, :-2] + 2 * edges[:, 1:-1] + edges[:, 2:]) * 0.25
    soft = (horizontal[:-2] + 2 * horizontal[1:-1] + horizontal[2:]) * 0.25
    normalized = soft.clip(0, LIGHTMAP_WHITE) / LIGHTMAP_WHITE
    gray = np.round(normalized * LIGHTMAP_LEVELS).astype(np.uint8) * LIGHTMAP_BYTE_STEP
    scanlines = np.ones((height, width + 1), dtype=np.uint8)
    scanlines[:, 1] = gray[:, 0]
    scanlines[:, 2:] = gray[:, 1:] - gray[:, :-1]
    header = struct.pack('>IIBBBBB', width, height, 8, 0, 0, 0, 0)
    path.write_bytes(
        b'\x89PNG\r\n\x1a\n' + png_chunk(b'IHDR', header)
        + png_chunk(b'IDAT', zlib.compress(scanlines.tobytes(), 9)) + png_chunk(b'IEND', b'')
    )


def bake(scene: bpy.types.Scene, obj: bpy.types.Object, grid: dict[str, Any], path: Path) -> None:
    size = grid['size']
    image = bpy.data.images.new('Malibu tower light', width=size, height=size, alpha=False)
    image.colorspace_settings.name = 'Non-Color'
    material = constant_material('Neutral diffuse receiver', 0xffffff, 1)
    nodes = material.node_tree.nodes
    nodes.clear()
    diffuse = nodes.new('ShaderNodeBsdfDiffuse')
    diffuse.inputs['Color'].default_value = (1, 1, 1, 1)
    output = nodes.new('ShaderNodeOutputMaterial')
    material.node_tree.links.new(diffuse.outputs[0], output.inputs[0])
    target = nodes.new('ShaderNodeTexImage')
    target.image = image
    nodes.active = target
    obj.data.materials.append(material)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    scene.render.bake.use_pass_color = False
    scene.render.bake.use_pass_direct = True
    scene.render.bake.use_pass_indirect = True
    bpy.ops.object.bake(type='DIFFUSE', margin=grid['guard'], margin_type='EXTEND')
    write_lightmap(image, path)


def preview_windows(plan: dict[str, Any]) -> bpy.types.Object:
    verts: list[Vector] = []
    quads: list[tuple[int, ...]] = []
    for row in plan['sections']:
        x, z, b, width, depth, height = (row[key] for key in ('x', 'z', 'base', 'width', 'depth', 'height'))
        style = plan['styles'][row['facadeForm']]
        module_width, module_height = style['module']
        jamb, sill, head, _ = style['opening']
        floors = max(1, round(height / module_height))
        rise = height / floors
        for along in (False, True):
            span, other = (depth, width) if along else (width, depth)
            bays = max(1, round(span / module_width))
            pitch = span / bays
            across = pitch * (1 - 2 * jamb)
            for side in (-1, 1):
                for floor in range(floors):
                    y = b + rise * (floor + sill)
                    for bay in range(bays):
                        u = -span / 2 + (bay + 0.5) * pitch
                        face = side * (other / 2 + 0.03)
                        start = len(verts)
                        for du, dv in ((-1, 0), (1, 0), (1, 1), (-1, 1)):
                            position = u + du * across / 2
                            high = y + dv * rise * (head - sill)
                            at = (x + face, high, z + position) if along else (x + position, high, z + face)
                            verts.append(blender_point(at))
                        indices = tuple(range(start, start + 4))
                        quads.append(indices[::-1] if (side > 0) == along else indices)
    obj = mesh_object('Glazing at game bay spacing', verts, quads)
    obj.data.materials.append(constant_material('Smoked glazing', 0x51636d, 0.3))
    return obj


def render_preview(scene: bpy.types.Scene, tower: bpy.types.Object, objects: list[tuple[bpy.types.Object, Sequence[dict[str, Any]]]], plan: dict[str, Any], path: Path) -> None:
    tower.data.materials.clear()
    tower.data.materials.append(constant_material('Tower cladding', 0xb8b3a7))
    materials: dict[int, bpy.types.Material] = {}
    for obj, parts in objects:
        tint_parts(obj, parts, materials)
    for crane in plan['cranes']:
        obj = parts_object('Slewing jib', crane['jib'], crane['pivot'], crane['turn'])
        tint_parts(obj, crane['jib'], materials)
    lifts = [lift['cabin'] for lift in plan['lifts']]
    tint_parts(parts_object('Exterior lifts', lifts), lifts, materials)
    preview_windows(plan)
    data = bpy.data.cameras.new('Building inspection')
    camera = bpy.data.objects.new(data.name, data)
    bpy.context.collection.objects.link(camera)
    scene.camera = camera
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1360
    scene.render.resolution_y = 810
    scene.render.image_settings.file_format = 'PNG'
    for index, (origin, target, lens) in enumerate(CAMERA_POINTS):
        camera.location = blender_point(origin)
        camera.rotation_euler = (blender_point(target) - camera.location).to_track_quat('-Z', 'Y').to_euler()
        data.lens = lens
        scene.render.filepath = str(path.with_name(f'{path.stem}-{index + 1}.png'))
        bpy.ops.render.render(write_still=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path)
    parser.add_argument('--proof', type=Path)
    parser.add_argument('--samples', type=int, default=24)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    plan = json.loads(subprocess.check_output(['node', 'tools/export-town-tower-bake.ts'], cwd=ROOT))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = args.samples
    scene.cycles.diffuse_bounces = 3
    scene.cycles.max_bounces = 4
    add_sun(scene, plan['sun'])
    ground = [{'at': (0, -0.15, 0), 'size': (3200, 0.3, 2400), 'tint': 0x777a71}]
    parts = [(parts_object(name, items), items) for name, items in (
        ('Tower frames, decks and crane masts', plan['parts']), ('Building podiums and context', plan['baseBuildings']), ('Ground bounce', ground),
    )]
    neutral = constant_material('Neutral occluder', 0xb8b8b8)
    for obj, _ in parts:
        obj.data.materials.append(neutral)
    tower = tower_mesh(plan)
    if args.output or not args.proof:
        path = args.output or ROOT / 'public' / plan['grid']['filename']
        bake(scene, tower, plan['grid'], path.resolve())
    if args.proof:
        for obj, _ in parts:
            obj.data.materials.clear()
        render_preview(scene, tower, parts, plan, args.proof.resolve())


if __name__ == '__main__':
    main()
