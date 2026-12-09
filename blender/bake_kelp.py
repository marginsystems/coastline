import bpy, bmesh, sys, math, random
import mathutils
from collections.abc import Callable
from typing import TypedDict


class Variant(TypedDict):
    seed: int
    stipes: int
    length: tuple[float, float]
    colour: tuple[tuple[float, float, float], tuple[float, float, float]]
    eelgrass: int
    pile: float
    blade: tuple[float, float, float, float]
    roughness: float


args = sys.argv[sys.argv.index('--') + 1:]
out, samples = args[0], int(args[1])
WIDTH, HEIGHT = 2.4, 1.2
RES = (512, 256)
VARIANTS: list[Variant] = [
    {'seed': 11, 'stipes': 26, 'length': (0.7, 1.7), 'colour': ((0.15, 0.095, 0.022), (0.06, 0.036, 0.01)), 'eelgrass': 6, 'pile': 0.07, 'blade': (0.24, 0.44, 0.05, 0.085), 'roughness': 0.35},
    {'seed': 23, 'stipes': 16, 'length': (0.6, 1.5), 'colour': ((0.17, 0.11, 0.03), (0.07, 0.045, 0.014)), 'eelgrass': 0, 'pile': 0.045, 'blade': (0.22, 0.4, 0.05, 0.08), 'roughness': 0.38},
    {'seed': 37, 'stipes': 8, 'length': (0.6, 1.8), 'colour': ((0.14, 0.09, 0.022), (0.055, 0.034, 0.01)), 'eelgrass': 12, 'pile': 0.02, 'blade': (0.2, 0.38, 0.045, 0.075), 'roughness': 0.35},
    {'seed': 53, 'stipes': 14, 'length': (0.5, 1.3), 'colour': ((0.075, 0.05, 0.025), (0.035, 0.024, 0.014)), 'eelgrass': 0, 'pile': 0.03, 'blade': (0.12, 0.26, 0.025, 0.045), 'roughness': 0.8},
]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
try:
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'
    prefs.get_devices()
    for device in prefs.devices:
        device.use = True
    scene.cycles.device = 'GPU'
except Exception as error:
    print('GPU unavailable', error)
scene.cycles.samples = samples
scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.view_settings.view_transform = 'Standard'
scene.render.resolution_x, scene.render.resolution_y = RES
scene.render.image_settings.color_mode = 'RGBA'

world = bpy.data.worlds.new('overcast')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
scene.world = world

camera_data = bpy.data.cameras.new('cam')
camera_data.type = 'ORTHO'
camera_data.ortho_scale = WIDTH
camera = bpy.data.objects.new('cam', camera_data)
camera.location = (0, 0, 5)
scene.collection.objects.link(camera)
scene.camera = camera

bpy.ops.mesh.primitive_plane_add(size=6, location=(0, 0, 0))
bpy.context.view_layer.objects.active.is_shadow_catcher = True


def material(name: str, colour: tuple[float, float, float], roughness: float, translucency: float) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes['Principled BSDF']
    settings = {'Base Color': (*colour, 1), 'Roughness': roughness, 'IOR Level': 0.15, 'Specular': 0.15, 'Subsurface Weight': translucency, 'Subsurface': translucency, 'Subsurface Radius': (0.02, 0.012, 0.004)}
    for key, value in settings.items():
        if key in bsdf.inputs:
            bsdf.inputs[key].default_value = value
    return mat


def pile(x: float, y: float, height: float) -> float:
    return height * math.exp(-(x * x / 0.45 + y * y / 0.09))


def inside(x: float, y: float) -> bool:
    return abs(x) < WIDTH / 2 - 0.42 and abs(y) < HEIGHT / 2 - 0.3


def tube(bm: bmesh.types.BMesh, points: list[tuple[float, float]], radius: float, lift: Callable[[float, float], float]) -> None:
    rings = []
    for i, (x, y) in enumerate(points):
        a = points[max(i - 1, 0)]
        b = points[min(i + 1, len(points) - 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        norm = math.hypot(dx, dy) or 1
        side = mathutils.Vector((-dy / norm, dx / norm, 0))
        up = mathutils.Vector((0, 0, 1))
        centre = mathutils.Vector((x, y, radius + lift(x, y)))
        rings.append([bm.verts.new(centre + (side * math.cos(t) + up * math.sin(t)) * radius) for t in [k * math.pi / 3 for k in range(6)]])
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(6):
            bm.faces.new((r0[k], r0[(k + 1) % 6], r1[(k + 1) % 6], r1[k]))


def blade(bm: bmesh.types.BMesh, rng: random.Random, origin: mathutils.Vector, angle: float, length: float, width: float, lift: Callable[[float, float], float], ruffle: float) -> None:
    rows = 12
    prev = None
    bend = rng.gauss(0, 0.6)
    for i in range(rows + 1):
        t = i / rows
        heading = angle + bend * t * t
        along = mathutils.Vector((math.cos(heading), math.sin(heading), 0))
        side = mathutils.Vector((-along.y, along.x, 0))
        centre = origin + along * (length * t)
        half = width * (0.35 + 0.65 * math.sin(math.pi * min(t * 1.15, 1.0))) / 2
        z = lift(centre.x, centre.y) + 0.004
        row = []
        for s in (-1, 0, 1):
            wave = ruffle * math.sin(t * 38 + s * 1.7) * abs(s)
            p = centre + side * (half * s)
            row.append(bm.verts.new((p.x, p.y, z + wave + 0.002 * (1 - abs(s)))))
        if prev:
            for k in range(2):
                bm.faces.new((prev[k], prev[k + 1], row[k + 1], row[k]))
        prev = row


def bladder(bm: bmesh.types.BMesh, centre: mathutils.Vector, heading: float, size: float) -> None:
    result = bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=1)
    rotation = mathutils.Matrix.Rotation(heading, 4, 'Z')
    scale = mathutils.Matrix.Diagonal((size * 1.9, size, size * 0.85, 1))
    bmesh.ops.transform(bm, matrix=mathutils.Matrix.Translation(centre) @ rotation @ scale, verts=result['verts'])


def clump(index: int, spec: Variant) -> list[bpy.types.Object]:
    rng = random.Random(spec['seed'])
    dark, light = spec['colour']
    lift: Callable[[float, float], float] = lambda x, y: pile(x, y, spec['pile'])
    objects: list[bpy.types.Object] = []
    for s in range(spec['stipes']):
        tone = rng.random()
        colour = tuple(d + (l - d) * tone for d, l in zip(dark, light))
        mat = material(f'kelp{index}_{s}', colour, spec['roughness'], 0.05)
        bm = bmesh.new()
        heading = rng.choice((0, math.pi)) + rng.gauss(0, 0.35)
        x, y = rng.uniform(-0.6, 0.6), rng.gauss(0, 0.08)
        points = [(x, y)]
        length = rng.uniform(*spec['length'])
        layer = rng.uniform(0, 0.012)
        stack: Callable[[float, float], float] = lambda px, py: lift(px, py) + layer
        step = 0.035
        travelled, next_leaf = 0.0, rng.uniform(0.05, 0.12)
        while travelled < length:
            heading += rng.gauss(0, 0.13)
            x += math.cos(heading) * step
            y += math.sin(heading) * step
            if not inside(x, y):
                break
            points.append((x, y))
            travelled += step
            if travelled > next_leaf:
                next_leaf += rng.uniform(0.05, 0.1)
                flank = rng.choice((-1, 1))
                off = mathutils.Vector((-math.sin(heading), math.cos(heading), 0)) * (0.012 * flank)
                base = mathutils.Vector((x, y, 0)) + off
                bladder(bm, mathutils.Vector((base.x, base.y, stack(base.x, base.y) + 0.011)), heading + flank * 0.4, rng.uniform(0.008, 0.012))
                short, long, narrow, wide = spec['blade']
                blade(bm, rng, base, heading + flank * rng.uniform(0.2, 0.9), rng.uniform(short, long), rng.uniform(narrow, wide), stack, rng.uniform(0.003, 0.008))
        if len(points) > 2:
            tube(bm, points, rng.uniform(0.004, 0.007), stack)
        mesh = bpy.data.meshes.new(f'stipe{index}_{s}')
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(mesh.name, mesh)
        obj.data.materials.append(mat)
        for poly in obj.data.polygons:
            poly.use_smooth = True
        scene.collection.objects.link(obj)
        objects.append(obj)
    grass = material(f'eelgrass{index}', (0.07, 0.1, 0.025), 0.5, 0.12)
    for g in range(spec['eelgrass']):
        bm = bmesh.new()
        origin = mathutils.Vector((rng.uniform(-0.7, 0.7), rng.gauss(0, 0.06), 0))
        blade(bm, rng, origin, rng.choice((0, math.pi)) + rng.gauss(0, 0.3), rng.uniform(0.35, 0.6), 0.007, lambda px, py: lift(px, py) + 0.01, 0.001)
        mesh = bpy.data.meshes.new(f'grass{index}_{g}')
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(mesh.name, mesh)
        obj.data.materials.append(grass)
        scene.collection.objects.link(obj)
        objects.append(obj)
    return objects


for index, spec in enumerate(VARIANTS):
    objects = clump(index, spec)
    scene.render.filepath = f'{out}/kelp_{index}.png'
    bpy.ops.render.render(write_still=True)
    print('KELP', index, len(objects))
    for obj in objects:
        bpy.data.objects.remove(obj)
