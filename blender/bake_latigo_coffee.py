from pathlib import Path
from subprocess import check_output
from typing import TypedDict
import json
import sys

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bake_scan import bake_scene_ao, bake_target, pixels, reset_scene

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / 'public/textures/latigo-coffee-ao.png'
CONTACT_RAY_DISTANCE = 2.4
RECEIVER_OFFSET = 0.006
BAKE_SAMPLES = 128
MIN_OPEN_AO = 0.8
BLUR_WEIGHTS = (0.25, 0.5, 0.25)
BLUR_PAD = 1

Vec3 = tuple[float, float, float]
Box = tuple[float, float, float, float, float, float]


class Layout(TypedDict):
    atlasSize: int
    tilePadding: int
    y: list[float]
    z: list[float]
    width: float
    wall: list[Box]
    canopy: list[Box]
    frame: list[Box]
    tables: list[Box]
    chairs: list[Box]
    slab: Box


def read_layout() -> Layout:
    module = "import {COFFEE_LIGHT_LAYOUT} from './src/world/open-world/latigo-coffee-layout.ts';"
    source = module + "console.log(JSON.stringify(COFFEE_LIGHT_LAYOUT));"
    return json.loads(check_output(['node', '--input-type=module', '--eval', source], cwd=ROOT))


def xyz(point: Vec3) -> Vec3:
    x, y, z = point
    return x, -z, y


def build_box(piece: Box) -> bpy.types.Object:
    x, y, z, width, height, depth = piece
    bpy.ops.mesh.primitive_cube_add(size=1, location=xyz((x, y, z)))
    obj = bpy.context.object
    obj.scale = (width, depth, height)
    return obj


def receiver(layout: Layout) -> bpy.types.Object:
    half = layout['width'] / 2
    low, high = layout['y']
    back, front = layout['z']
    slab = low + RECEIVER_OFFSET
    offset = RECEIVER_OFFSET
    points = [
        (-half, low, offset), (half, low, offset), (half, high, offset), (-half, high, offset),
        (-half, slab, back), (half, slab, back), (half, slab, front), (-half, slab, front),
    ]
    mesh = bpy.data.meshes.new('Latigo Coffee AO receivers')
    mesh.from_pydata([xyz(point) for point in points], [], [(0, 1, 2, 3), (4, 7, 6, 5)])
    mesh.update()
    uv = mesh.uv_layers.new().data
    pad = layout['tilePadding'] / layout['atlasSize']
    for face in mesh.polygons:
        left = face.index / 2 + pad
        right = (face.index + 1) / 2 - pad
        coords = [(left, pad), (right, pad), (right, 1 - pad), (left, 1 - pad)]
        for index in face.loop_indices:
            uv[index].uv = coords[mesh.loops[index].vertex_index % 4]
    obj = bpy.data.objects.new(mesh.name, mesh)
    bpy.context.collection.objects.link(obj)
    material = bpy.data.materials.new('Latigo Coffee AO')
    material.use_nodes = True
    mesh.materials.append(material)
    return obj


def save_tiles(image: bpy.types.Image, layout: Layout, dest: Path) -> None:
    size = layout['atlasSize']
    padding = layout['tilePadding']
    colour = pixels(image)
    tiles = np.ones_like(colour)
    for i in range(2):
        left = i * size // 2 + padding
        right = (i + 1) * size // 2 - padding
        tile = colour[padding:size-padding, left:right, 0]
        expanded = np.pad(tile, BLUR_PAD, mode='edge')
        across = BLUR_WEIGHTS[0] * expanded[:, :-2] + BLUR_WEIGHTS[1] * expanded[:, 1:-1] + BLUR_WEIGHTS[2] * expanded[:, 2:]
        core = np.clip(BLUR_WEIGHTS[0] * across[:-2] + BLUR_WEIGHTS[1] * across[1:-1] + BLUR_WEIGHTS[2] * across[2:], 0, 1)
        if core.max() < MIN_OPEN_AO:
            raise RuntimeError(f'Latigo Coffee AO tile {i} is missing unoccluded areas')
        padded = np.pad(core, ((padding, padding), (padding, padding)), mode='edge')
        tiles[:, i*size//2:(i+1)*size//2, :3] = padded[:, :, None]
        print(f'tile {i} AO luma {core.min():.3f}…{core.max():.3f}, mean {core.mean():.3f}')
    tiles[-padding:, -padding:, :3] = 1
    image.pixels.foreach_set(tiles.ravel())
    image.filepath_raw = str(dest)
    image.file_format = 'PNG'
    image.save()


def main() -> None:
    layout = read_layout()
    reset_scene()
    scene = bpy.context.scene
    scene.cycles.device = 'CPU'
    scene.cycles.samples = BAKE_SAMPLES
    scene.world.light_settings.distance = CONTACT_RAY_DISTANCE
    for group in ['wall', 'canopy', 'frame', 'tables', 'chairs']:
        for piece in layout[group]:
            build_box(piece)
    build_box(layout['slab'])
    target = receiver(layout)
    image = bake_target(target, 'LatigoCoffeeAmbient', layout['atlasSize'], False)
    bake_scene_ao(target)
    save_tiles(image, layout, OUTPUT)


if __name__ == '__main__':
    main()
