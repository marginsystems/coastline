import bpy, bmesh, sys, math
import numpy as np
from mathutils import Vector, noise

args = sys.argv[sys.argv.index('--') + 1:]
out, samples, atlas = args[0], int(args[1]), int(args[2])
RADIUS = 0.292
HEIGHT = 0.88
SEGMENTS = 40
SHADOW_RES = 128
SHADOW_REACH = 1.6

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
world = bpy.data.worlds.new('overcast')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
scene.world = world


def node(nodes, kind, **inputs):
    made = nodes.new(kind)
    for key, value in inputs.items():
        made.inputs[key].default_value = value
    return made


def mix(nodes, links, factor, a, b, blend='MIX'):
    made = nodes.new('ShaderNodeMix')
    made.data_type = 'RGBA'
    made.blend_type = blend
    if isinstance(factor, float):
        made.inputs['Factor'].default_value = factor
    else:
        links.new(factor, made.inputs['Factor'])
    for slot, value in ((6, a), (7, b)):
        if isinstance(value, tuple):
            made.inputs[slot].default_value = value
        else:
            links.new(value, made.inputs[slot])
    return made.outputs[2]


def ramp(nodes, links, source, low, high):
    made = nodes.new('ShaderNodeMapRange')
    made.inputs['From Min'].default_value = low
    made.inputs['From Max'].default_value = high
    links.new(source, made.inputs['Value'])
    return made.outputs['Result']


def multiply(nodes, links, a, b):
    made = nodes.new('ShaderNodeMath')
    made.operation = 'MULTIPLY'
    made.use_clamp = True
    links.new(a, made.inputs[0])
    links.new(b, made.inputs[1])
    return made.outputs[0]


def painted_steel():
    mat = bpy.data.materials.new('drum')
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes['Principled BSDF']
    coord = nodes.new('ShaderNodeTexCoord')
    obj = coord.outputs['Object']
    split = nodes.new('ShaderNodeSeparateXYZ')
    links.new(obj, split.inputs[0])
    height = split.outputs['Z']
    paint = node(nodes, 'ShaderNodeTexNoise', Scale=6.0, Detail=10.0, Roughness=0.6)
    links.new(obj, paint.inputs['Vector'])
    base = mix(nodes, links, paint.outputs['Fac'], (0.035, 0.16, 0.27, 1), (0.07, 0.27, 0.42, 1))
    sun = ramp(nodes, links, height, 0.2, 0.9)
    faded = mix(nodes, links, multiply(nodes, links, sun, paint.outputs['Fac']), base, (0.2, 0.33, 0.4, 1))
    chips = node(nodes, 'ShaderNodeTexNoise', Scale=38.0, Detail=12.0, Roughness=0.75)
    links.new(obj, chips.inputs['Vector'])
    chip_mask = ramp(nodes, links, chips.outputs['Fac'], 0.63, 0.7)
    hoop = nodes.new('ShaderNodeMath')
    hoop.operation = 'PINGPONG'
    links.new(height, hoop.inputs[0])
    hoop.inputs[1].default_value = HEIGHT / 6
    edge_wear = ramp(nodes, links, hoop.outputs[0], 0.03, 0.0)
    bottom = ramp(nodes, links, height, 0.16, 0.0)
    rim = ramp(nodes, links, height, HEIGHT - 0.05, HEIGHT)
    wear = nodes.new('ShaderNodeMath')
    wear.operation = 'MAXIMUM'
    links.new(bottom, wear.inputs[0])
    links.new(rim, wear.inputs[1])
    wear_any = nodes.new('ShaderNodeMath')
    wear_any.operation = 'MAXIMUM'
    links.new(wear.outputs[0], wear_any.inputs[0])
    links.new(edge_wear, wear_any.inputs[1])
    rust_noise = node(nodes, 'ShaderNodeTexNoise', Scale=22.0, Detail=8.0)
    links.new(obj, rust_noise.inputs['Vector'])
    rust_mask = multiply(nodes, links, wear_any.outputs[0], ramp(nodes, links, rust_noise.outputs['Fac'], 0.35, 0.6))
    rust_any = nodes.new('ShaderNodeMath')
    rust_any.operation = 'MAXIMUM'
    rust_any.use_clamp = True
    links.new(rust_mask, rust_any.inputs[0])
    links.new(multiply(nodes, links, chip_mask, ramp(nodes, links, height, 0.5, 0.1)), rust_any.inputs[1])
    rust_tone = mix(nodes, links, rust_noise.outputs['Fac'], (0.16, 0.07, 0.03, 1), (0.36, 0.17, 0.07, 1))
    rusted = mix(nodes, links, rust_any.outputs[0], faded, rust_tone)
    chipped = mix(nodes, links, multiply(nodes, links, chip_mask, ramp(nodes, links, height, 0.1, 0.5)), rusted, (0.34, 0.34, 0.33, 1))
    streak_coord = nodes.new('ShaderNodeMapping')
    streak_coord.inputs['Scale'].default_value = (60, 60, 1.2)
    links.new(obj, streak_coord.inputs['Vector'])
    streak = node(nodes, 'ShaderNodeTexNoise', Scale=1.0, Detail=4.0)
    links.new(streak_coord.outputs['Vector'], streak.inputs['Vector'])
    drip = multiply(nodes, links, ramp(nodes, links, streak.outputs['Fac'], 0.55, 0.75), ramp(nodes, links, height, 0.9, 0.35))
    dripped = mix(nodes, links, multiply(nodes, links, drip, ramp(nodes, links, height, 0.0, 0.2)), chipped, (0.2, 0.12, 0.07, 1))
    sand = node(nodes, 'ShaderNodeTexNoise', Scale=70.0, Detail=6.0)
    links.new(obj, sand.inputs['Vector'])
    sand_mask = multiply(nodes, links, ramp(nodes, links, height, 0.12, 0.0), ramp(nodes, links, sand.outputs['Fac'], 0.4, 0.6))
    dusted = mix(nodes, links, sand_mask, dripped, (0.6, 0.54, 0.43, 1))
    links.new(dusted, bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.55
    return mat


def plain(name, colour, roughness):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*colour, 1)
    bsdf.inputs['Roughness'].default_value = roughness
    return mat


drum_mat = painted_steel()
bag_mat = plain('bag', (0.025, 0.025, 0.028), 0.3)


def hoop_bulge(z):
    bulge = 0.0
    for centre in (HEIGHT / 3, 2 * HEIGHT / 3):
        bulge += 0.011 * math.exp(-((z - centre) / 0.012) ** 2)
    for centre in (0.012, HEIGHT - 0.012):
        bulge += 0.008 * math.exp(-((z - centre) / 0.01) ** 2)
    return bulge


bm = bmesh.new()
rings = []
features = [0.0, 0.012, HEIGHT / 3, 2 * HEIGHT / 3, HEIGHT - 0.012, HEIGHT]
heights = sorted(set(round(min(max(c + o, 0.0), HEIGHT), 5) for c in features for o in (-0.03, -0.014, -0.006, 0.0, 0.006, 0.014, 0.03)) | set(round(HEIGHT * k / 10, 5) for k in range(11)))
for z in heights:
    ring = []
    for s in range(SEGMENTS):
        angle = 2 * math.pi * s / SEGMENTS
        dent = 0.0
        for cx, cz, depth, size in ((0.4, 0.5, 0.018, 0.09), (2.6, 0.22, 0.012, 0.07), (4.4, 0.72, 0.009, 0.06)):
            d = math.hypot((angle - cx) * RADIUS, z - cz)
            dent += depth * math.exp(-(d / size) ** 2)
        wobble = 0.0025 * noise.noise(Vector((math.cos(angle) * 3, math.sin(angle) * 3, z * 4)))
        r = RADIUS + hoop_bulge(z) - dent + wobble
        ring.append(bm.verts.new((r * math.cos(angle), r * math.sin(angle), z)))
    rings.append(ring)
for a, b in zip(rings, rings[1:]):
    for s in range(SEGMENTS):
        bm.faces.new((a[s], a[(s + 1) % SEGMENTS], b[(s + 1) % SEGMENTS], b[s]))
inner = []
for z in (HEIGHT - 0.004, 0.08):
    ring = []
    for s in range(SEGMENTS):
        angle = 2 * math.pi * s / SEGMENTS
        r = RADIUS - 0.006
        ring.append(bm.verts.new((r * math.cos(angle), r * math.sin(angle), z)))
    inner.append(ring)
top = rings[-1]
for s in range(SEGMENTS):
    bm.faces.new((top[s], inner[0][s], inner[0][(s + 1) % SEGMENTS], top[(s + 1) % SEGMENTS]))
    bm.faces.new((inner[0][s], inner[1][s], inner[1][(s + 1) % SEGMENTS], inner[0][(s + 1) % SEGMENTS]))
bm.faces.new(list(reversed(inner[1])))
bm.faces.new(rings[0])
drum_mesh = bpy.data.meshes.new('drum')
bm.to_mesh(drum_mesh)
bm.free()
drum = bpy.data.objects.new('drum', drum_mesh)
scene.collection.objects.link(drum)
drum.data.materials.append(drum_mat)

bm = bmesh.new()
BAG_ROWS = 7
fold = []
for r in range(BAG_ROWS + 1):
    t = r / BAG_ROWS
    ring = []
    for s in range(SEGMENTS):
        angle = 2 * math.pi * s / SEGMENTS
        hang = 0.11 + 0.05 * (0.5 + 0.5 * math.sin(angle * 5 + 0.7)) + 0.03 * noise.noise(Vector((math.cos(angle) * 4, math.sin(angle) * 4, 0.3)))
        if t < 0.25:
            k = t / 0.25
            radius = RADIUS - 0.01 + 0.028 * math.sin(k * math.pi / 2)
            z = HEIGHT - 0.03 + 0.04 * math.sin(k * math.pi)
        else:
            k = (t - 0.25) / 0.75
            radius = RADIUS + 0.018 + 0.004 * k + 0.006 * math.sin(angle * 11) * k
            z = HEIGHT + 0.005 - hang * k
        crease = 0.004 * noise.noise(Vector((math.cos(angle) * 9, math.sin(angle) * 9, t * 5)))
        ring.append(bm.verts.new(((radius + crease) * math.cos(angle), (radius + crease) * math.sin(angle), z)))
    fold.append(ring)
for a, b in zip(fold, fold[1:]):
    for s in range(SEGMENTS):
        bm.faces.new((a[s], a[(s + 1) % SEGMENTS], b[(s + 1) % SEGMENTS], b[s]))
liner = []
for z in (HEIGHT - 0.03, 0.35):
    ring = []
    for s in range(SEGMENTS):
        angle = 2 * math.pi * s / SEGMENTS
        radius = RADIUS - 0.014 - (0.04 if z < 0.5 else 0.0) + 0.006 * math.sin(angle * 7)
        ring.append(bm.verts.new((radius * math.cos(angle), radius * math.sin(angle), z)))
    liner.append(ring)
for s in range(SEGMENTS):
    bm.faces.new((liner[1][s], liner[1][(s + 1) % SEGMENTS], liner[0][(s + 1) % SEGMENTS], liner[0][s]))
bm.faces.new(liner[1])
bag_mesh = bpy.data.meshes.new('bag')
bm.to_mesh(bag_mesh)
bm.free()
bag = bpy.data.objects.new('bag', bag_mesh)
scene.collection.objects.link(bag)
bag.data.materials.append(bag_mat)
solid = bag.modifiers.new('solid', 'SOLIDIFY')
solid.thickness = 0.002
bpy.context.view_layer.objects.active = bag
bpy.ops.object.modifier_apply(modifier='solid')

bpy.ops.object.select_all(action='DESELECT')
drum.select_set(True)
bag.select_set(True)
bpy.context.view_layer.objects.active = drum
bpy.ops.object.join()
barrel = bpy.context.active_object
barrel.name = 'TrashBarrel'
bpy.ops.object.shade_smooth()
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004)
bpy.ops.object.mode_set(mode='OBJECT')

bpy.ops.mesh.primitive_plane_add(size=8, location=(0, 0, 0))
ground = bpy.context.active_object
sand = plain('sand', (0.55, 0.48, 0.38), 0.9)
ground.data.materials.append(sand)

image = bpy.data.images.new('colour', atlas, atlas, alpha=False, float_buffer=True)
occlusion = bpy.data.images.new('occlusion', atlas, atlas, alpha=False, float_buffer=True)


def bake(kind, target):
    for mat in barrel.data.materials:
        tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image = target
        mat.node_tree.nodes.active = tex
    bpy.ops.object.select_all(action='DESELECT')
    barrel.select_set(True)
    bpy.context.view_layer.objects.active = barrel
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = False
    scene.render.bake.use_pass_color = True
    scene.render.bake.margin = 8
    bpy.ops.object.bake(type=kind)
    for mat in barrel.data.materials:
        for tex in [n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE']:
            mat.node_tree.nodes.remove(tex)
    return np.array(target.pixels[:], np.float32).reshape(atlas, atlas, 4)


colour = bake('DIFFUSE', image)
ao = bake('AO', occlusion)
final = colour.copy()
final[:, :, :3] = colour[:, :, :3] * (0.3 + 0.7 * ao[:, :, :1])
linear = np.clip(final[:, :, :3], 0.0, 1.0)
final[:, :, :3] = np.where(linear <= 0.0031308, linear * 12.92, 1.055 * np.power(linear, 1 / 2.4) - 0.055)
baked_img = bpy.data.images.new('trash_barrel', atlas, atlas, alpha=False)
baked_img.pixels = final.ravel()
baked = bpy.data.materials.new('trash_barrel')
baked.use_nodes = True
tex = baked.node_tree.nodes.new('ShaderNodeTexImage')
tex.image = baked_img
bsdf = baked.node_tree.nodes['Principled BSDF']
baked.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = 0.58
plastic = plain('trash_bag', (0.03, 0.03, 0.033), 0.32)
plastic_tex = plastic.node_tree.nodes.new('ShaderNodeTexImage')
plastic_tex.image = baked_img
plastic.node_tree.links.new(plastic_tex.outputs['Color'], plastic.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
bag_slot = next(slot for slot, mat in enumerate(barrel.data.materials) if mat.name == 'bag')
for poly in barrel.data.polygons:
    poly.material_index = 1 if poly.material_index == bag_slot else 0
barrel.data.materials[0] = baked
barrel.data.materials[1] = plastic
while len(barrel.data.materials) > 2:
    barrel.data.materials.pop()

ground.is_shadow_catcher = True
camera_data = bpy.data.cameras.new('cam')
camera_data.type = 'ORTHO'
camera_data.ortho_scale = SHADOW_REACH * 2
camera = bpy.data.objects.new('cam', camera_data)
camera.location = (0, 0, 10)
scene.collection.objects.link(camera)
scene.camera = camera
barrel.visible_camera = False
scene.render.film_transparent = True
scene.view_settings.view_transform = 'Raw'
scene.render.resolution_x = SHADOW_RES
scene.render.resolution_y = SHADOW_RES
scene.render.filepath = f'{out}/barrel_shadow_raw.png'
bpy.ops.render.render(write_still=True)
shadow = bpy.data.images.load(scene.render.filepath)
alpha = np.array(shadow.pixels[:], np.float32).reshape(SHADOW_RES, SHADOW_RES, 4)[:, :, 3]
grid = np.linspace(-1.0, 1.0, SHADOW_RES)
radial = np.sqrt(grid[None, :] ** 2 + grid[:, None] ** 2)
t = np.clip((radial - 0.7) / 0.28, 0.0, 1.0)
alpha = alpha * (1.0 - t * t * (3.0 - 2.0 * t))
rgba = np.zeros((SHADOW_RES, SHADOW_RES, 4), np.float32)
rgba[:, :, 3] = alpha / max(float(alpha.max()), 1e-6)
decal = bpy.data.images.new('barrel_shadow', SHADOW_RES, SHADOW_RES, alpha=True)
decal.pixels.foreach_set(rgba.ravel())
decal.filepath_raw = f'{out}/trash-barrel-shadow.png'
decal.file_format = 'PNG'
decal.save()

barrel.visible_camera = True
bpy.data.objects.remove(ground)
bpy.ops.object.select_all(action='DESELECT')
barrel.select_set(True)
bpy.ops.export_scene.gltf(filepath=f'{out}/trash-barrel.glb', export_format='GLB', export_image_format='WEBP', use_selection=True, export_apply=True)

camera.location = (1.6, -1.9, 1.15)
camera.rotation_euler = (math.radians(78), 0, math.radians(40))
camera_data.type = 'PERSP'
camera_data.lens = 50
scene.render.film_transparent = False
scene.view_settings.view_transform = 'AgX'
scene.render.resolution_x = 512
scene.render.resolution_y = 640
bpy.ops.mesh.primitive_plane_add(size=8, location=(0, 0, 0))
bpy.context.active_object.data.materials.append(sand)
scene.render.filepath = f'{out}/barrel_preview.png'
bpy.ops.render.render(write_still=True)
print('BARREL', len(barrel.data.vertices), len(barrel.data.polygons), float(final[:, :, :3].mean()), float(alpha.mean()))
