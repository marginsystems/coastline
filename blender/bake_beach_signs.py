import bpy, bmesh, sys, math
import numpy as np

args = sys.argv[sys.argv.index('--') + 1:]
out, samples, atlas = args[0], int(args[1]), int(args[2])
DENSITY = 900
POST = 0.05
POST_HEIGHT = 2.75
BURY = 0.1
SHADOW = 160
SHADOW_SPAN = 3.2
WHITE = (0.93, 0.93, 0.9)
BLACK = (0.04, 0.04, 0.045)
RED = (0.72, 0.06, 0.05)
BLUE = (0.03, 0.22, 0.56)

SIGNS = {
    'tsunami': {'size': (0.61, 0.61), 'field': BLUE, 'border': WHITE, 'lines': [('TSUNAMI', 0.1, 0.2, WHITE), ('HAZARD ZONE', 0.068, 0.09, WHITE), ('IN CASE OF EARTHQUAKE,', 0.034, -0.01, WHITE), ('GO TO HIGH GROUND', 0.034, -0.06, WHITE), ('OR INLAND', 0.034, -0.11, WHITE)], 'band': None, 'wave': True},
    'dogs': {'size': (0.46, 0.61), 'field': WHITE, 'border': RED, 'lines': [('NO', 0.13, 0.15, BLACK), ('DOGS', 0.115, 0.0, BLACK), ('ON BEACH', 0.06, -0.12, BLACK), ('VIOLATORS SUBJECT TO FINE', 0.022, -0.22, BLACK)], 'band': None, 'wave': False},
    'rip': {'size': (0.61, 0.46), 'field': WHITE, 'border': BLACK, 'lines': [('DANGER', 0.085, 0.145, WHITE), ('RIP CURRENTS', 0.07, 0.0, BLACK), ('SWIM NEAR A LIFEGUARD', 0.036, -0.1, BLACK), ('IF CAUGHT, SWIM PARALLEL TO SHORE', 0.026, -0.16, BLACK)], 'band': RED, 'wave': False},
    'glass': {'size': (0.46, 0.46), 'field': WHITE, 'border': BLACK, 'lines': [('NO GLASS', 0.06, 0.1, BLACK), ('NO SMOKING', 0.06, 0.0, BLACK), ('NO FIRES', 0.06, -0.1, BLACK), ('ON BEACH', 0.034, -0.18, BLACK)], 'band': None, 'wave': False},
}
POSTS = [('tsunami', 'dogs'), ('rip', 'glass')]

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
rng = np.random.default_rng(37)


def emission(name, colour):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    nodes.remove(nodes['Principled BSDF'])
    emit = nodes.new('ShaderNodeEmission')
    emit.inputs['Color'].default_value = (*[c ** 2.2 for c in colour], 1)
    mat.node_tree.links.new(emit.outputs[0], nodes['Material Output'].inputs['Surface'])
    return mat


def flat_plane(name, width, height, z, colour, x=0.0, y=0.0):
    bpy.ops.mesh.primitive_plane_add(size=1, location=(x, y, z))
    plane = bpy.context.active_object
    plane.name = name
    plane.scale = (width, height, 1)
    plane.data.materials.append(emission(name, colour))
    return plane


def text(body, size, y, colour, z):
    curve = bpy.data.curves.new(body, 'FONT')
    curve.body = body
    curve.size = size
    curve.align_x = 'CENTER'
    curve.align_y = 'CENTER'
    curve.offset = size * 0.045
    curve.space_character = 1.02
    obj = bpy.data.objects.new(body, curve)
    obj.location = (0, y, z)
    scene.collection.objects.link(obj)
    obj.data.materials.append(emission(body, colour))
    return obj


def wave_icon(y, z):
    bm = bmesh.new()
    rows = []
    for edge in (0.0, 0.022):
        row = []
        for k in range(41):
            t = k / 40
            x = -0.2 + 0.4 * t
            crest = 0.018 * math.sin(t * math.tau * 1.5) + 0.035 * math.exp(-((t - 0.32) / 0.09) ** 2)
            row.append(bm.verts.new((x, y + crest + edge, z)))
        rows.append(row)
    for k in range(40):
        bm.faces.new((rows[0][k], rows[0][k + 1], rows[1][k + 1], rows[1][k]))
    mesh = bpy.data.meshes.new('wave')
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new('wave', mesh)
    scene.collection.objects.link(obj)
    obj.data.materials.append(emission('wave', WHITE))
    return obj


def value_noise(shape, cells, seed):
    local = np.random.default_rng(seed)
    grid = local.random((cells[0] + 2, cells[1] + 2))
    ys = np.linspace(0, cells[0], shape[0])
    xs = np.linspace(0, cells[1], shape[1])
    y0, x0 = np.floor(ys).astype(int), np.floor(xs).astype(int)
    fy, fx = ys - y0, xs - x0
    fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
    a = grid[y0][:, x0]
    b = grid[y0][:, x0 + 1]
    c = grid[y0 + 1][:, x0]
    d = grid[y0 + 1][:, x0 + 1]
    top = a + (b - a) * fx[None, :]
    bottom = c + (d - c) * fx[None, :]
    return top + (bottom - top) * fy[:, None]


def weather(rgb, seed):
    h, w = rgb.shape[:2]
    luma = rgb @ np.array([0.3, 0.59, 0.11])
    fade = 0.18 + 0.22 * value_noise((h, w), (3, 3), seed)
    rgb = rgb + (luma[:, :, None] - rgb) * fade[:, :, None] * 0.8
    rgb = rgb + (np.array([0.86, 0.86, 0.84]) - rgb) * (fade[:, :, None] * 0.35)
    grime = value_noise((h, w), (40, 40), seed + 1) * 0.5 + value_noise((h, w), (9, 9), seed + 2) * 0.5
    rgb *= (0.9 + 0.12 * grime)[:, :, None]
    yy, xx = np.mgrid[0:h, 0:w]
    edge = np.minimum(np.minimum(xx, w - 1 - xx), np.minimum(yy, h - 1 - yy)) / (0.04 * w)
    rgb *= (0.82 + 0.18 * np.clip(edge, 0, 1))[:, :, None]
    local = np.random.default_rng(seed)
    for _ in range(26):
        x0, y0 = local.integers(0, w), local.integers(0, h)
        angle = local.uniform(0, math.pi)
        length = local.integers(w // 20, w // 5)
        for t in range(length):
            x = int(x0 + math.cos(angle) * t)
            y = int(y0 + math.sin(angle) * t)
            if 0 <= x < w and 0 <= y < h:
                rgb[y, x] = rgb[y, x] * 0.55 + 0.45 * np.array([0.8, 0.8, 0.78])
    for bx, by, run in ((w // 2, int(h * 0.07), 1), (w // 2, int(h * 0.93), -1)):
        reach = (yy - by) * run
        streak = np.exp(-((xx - bx) / (w * 0.012)) ** 2) * np.clip(reach / (h * 0.25), 0, 1) * np.exp(-np.clip(reach, 0, None) / (h * 0.18))
        streak *= (reach > 0)
        rust = np.array([0.42, 0.2, 0.08])
        rgb = rgb + (rust - rgb) * (0.55 * streak)[:, :, None]
        hole = ((xx - bx) ** 2 + (yy - by) ** 2) < (w * 0.012) ** 2
        rgb[hole] = (0.25, 0.25, 0.26)
    if local.random() < 0.7:
        sx, sy = local.integers(w // 6, w * 2 // 3), local.integers(h // 2, h * 5 // 6)
        sw, sh = local.integers(w // 10, w // 5), local.integers(h // 14, h // 8)
        torn = value_noise((h, w), (30, 30), seed + 9) > 0.35
        patch = (xx > sx) & (xx < sx + sw) & (yy > sy) & (yy < sy + sh) & torn
        rgb[patch] = rgb[patch] * 0.3 + 0.7 * np.array([0.82, 0.8, 0.74])
    return np.clip(rgb, 0, 1)


scene.view_settings.view_transform = 'Standard'
scene.render.film_transparent = False
camera_data = bpy.data.cameras.new('cam')
camera_data.type = 'ORTHO'
camera = bpy.data.objects.new('cam', camera_data)
camera.location = (0, 0, 5)
scene.collection.objects.link(camera)
scene.camera = camera
scene.cycles.samples = 16
faces = {}
for index, (name, sign) in enumerate(SIGNS.items()):
    for obj in list(scene.objects):
        if obj.type != 'CAMERA':
            bpy.data.objects.remove(obj)
    w, h = sign['size']
    flat_plane('border', w, h, 0.0, sign['border'])
    inset = 0.018
    flat_plane('field', w - 2 * inset, h - 2 * inset, 0.001, sign['field'])
    if sign['band']:
        flat_plane('band', w - 2 * inset, h * 0.32, 0.002, sign['band'], y=h / 2 - inset - h * 0.16)
    for body, size, y, colour in sign['lines']:
        text(body, size, y, colour, 0.003)
    if sign['wave']:
        wave_icon(-0.215, 0.003)
    camera_data.ortho_scale = max(w, h)
    scene.render.resolution_x = int(w * DENSITY)
    scene.render.resolution_y = int(h * DENSITY)
    scene.render.filepath = f'{out}/face_{name}.png'
    bpy.ops.render.render(write_still=True)
    face = bpy.data.images.load(scene.render.filepath)
    pixels = np.array(face.pixels[:], np.float32).reshape(scene.render.resolution_y, scene.render.resolution_x, 4)[:, :, :3]
    faces[name] = weather(pixels.astype(np.float64), 100 + index)
    worn = bpy.data.images.new(f'worn_{name}', scene.render.resolution_x, scene.render.resolution_y, alpha=False)
    rgba = np.concatenate([faces[name], np.ones(faces[name].shape[:2] + (1,))], axis=2).astype(np.float32)
    worn.pixels.foreach_set(rgba.ravel())
    faces[name] = worn
for obj in list(scene.objects):
    if obj.type != 'CAMERA':
        bpy.data.objects.remove(obj)

world = bpy.data.worlds.new('overcast')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
scene.world = world
scene.cycles.samples = samples


def galvanised():
    mat = bpy.data.materials.new('galvanised')
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes['Principled BSDF']
    coord = nodes.new('ShaderNodeTexCoord')
    spangle = nodes.new('ShaderNodeTexVoronoi')
    spangle.inputs['Scale'].default_value = 90
    links.new(coord.outputs['Object'], spangle.inputs['Vector'])
    blotch = nodes.new('ShaderNodeTexNoise')
    blotch.inputs['Scale'].default_value = 7
    blotch.inputs['Detail'].default_value = 8
    links.new(coord.outputs['Object'], blotch.inputs['Vector'])
    ramp = nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = (0.22, 0.22, 0.21, 1)
    ramp.color_ramp.elements[1].color = (0.46, 0.46, 0.44, 1)
    mixer = nodes.new('ShaderNodeMath')
    mixer.operation = 'MULTIPLY_ADD'
    links.new(spangle.outputs['Distance'], mixer.inputs[0])
    mixer.inputs[1].default_value = 0.3
    links.new(blotch.outputs['Fac'], mixer.inputs[2])
    links.new(mixer.outputs[0], ramp.inputs['Fac'])
    split = nodes.new('ShaderNodeSeparateXYZ')
    geo = nodes.new('ShaderNodeNewGeometry')
    links.new(geo.outputs['Position'], split.inputs[0])
    low = nodes.new('ShaderNodeMapRange')
    low.inputs['From Min'].default_value = 0.35
    low.inputs['From Max'].default_value = 0.0
    links.new(split.outputs['Z'], low.inputs['Value'])
    rusty = nodes.new('ShaderNodeMix')
    rusty.data_type = 'RGBA'
    links.new(low.outputs['Result'], rusty.inputs['Factor'])
    links.new(ramp.outputs['Color'], rusty.inputs[6])
    rusty.inputs[7].default_value = (0.2, 0.11, 0.05, 1)
    links.new(rusty.outputs[2], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.5
    return mat


def face_material(name):
    mat = bpy.data.materials.new(f'face_{name}')
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    tex = nodes.new('ShaderNodeTexImage')
    tex.image = faces[name]
    uv = nodes.new('ShaderNodeUVMap')
    uv.uv_map = 'Face'
    links.new(uv.outputs['UV'], tex.inputs['Vector'])
    links.new(tex.outputs['Color'], nodes['Principled BSDF'].inputs['Base Color'])
    nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.55
    return mat


steel = galvanised()
plates = {name: face_material(name) for name in SIGNS}
built = []
for index, pair in enumerate(POSTS):
    parts = []
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, POST_HEIGHT / 2 - BURY))
    post = bpy.context.active_object
    post.scale = (POST, POST, POST_HEIGHT)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    post.data.materials.append(steel)
    parts.append(post)
    top = POST_HEIGHT - BURY - 0.06
    for slot, name in enumerate(pair):
        w, h = SIGNS[name]['size']
        centre = top - h / 2 - slot * (SIGNS[pair[0]]['size'][1] + 0.05)
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -POST / 2 - 0.004, centre))
        plate = bpy.context.active_object
        plate.scale = (w, 0.003, h)
        plate.data.materials.append(steel)
        plate.data.materials.append(plates[name])
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        face_uv = plate.data.uv_layers.new(name='Face')
        for poly in plate.data.polygons:
            front = poly.normal.y < -0.9
            poly.material_index = 1 if front else 0
            for loop_index in poly.loop_indices:
                co = plate.data.vertices[plate.data.loops[loop_index].vertex_index].co
                face_uv.data[loop_index].uv = (co.x / w + 0.5, co.z / h + 0.5) if front else (0.0, 0.0)
        parts.append(plate)
        for bz in (centre + h * 0.43, centre - h * 0.43):
            bpy.ops.mesh.primitive_cylinder_add(radius=0.008, depth=0.012, vertices=8, location=(0, -POST / 2 - 0.009, bz), rotation=(math.pi / 2, 0, 0))
            bolt = bpy.context.active_object
            bolt.data.materials.append(steel)
            parts.append(bolt)
    for part in parts:
        if 'Face' not in part.data.uv_layers:
            part.data.uv_layers.new(name='Face')
    bpy.ops.object.select_all(action='DESELECT')
    for part in parts:
        part.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    joined = bpy.context.active_object
    joined.name = f'SignPost{index}'
    joined.location.x += index * 2.0
    bake_uv = joined.data.uv_layers.new(name='Bake')
    joined.data.uv_layers.active = bake_uv
    built.append(joined)

bpy.ops.object.select_all(action='DESELECT')
for obj in built:
    obj.select_set(True)
bpy.context.view_layer.objects.active = built[0]
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.003)
bpy.ops.object.mode_set(mode='OBJECT')

bpy.ops.mesh.primitive_plane_add(size=20, location=(1, 0, 0))
ground = bpy.context.active_object
sand = bpy.data.materials.new('sand')
sand.use_nodes = True
sand.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.55, 0.48, 0.38, 1)
ground.data.materials.append(sand)

colour_img = bpy.data.images.new('colour', atlas, atlas, alpha=False, float_buffer=True)
ao_img = bpy.data.images.new('occlusion', atlas, atlas, alpha=False, float_buffer=True)


def bake(kind, target):
    materials = [steel, *plates.values()]
    for mat in materials:
        node = mat.node_tree.nodes.new('ShaderNodeTexImage')
        node.image = target
        uv = mat.node_tree.nodes.new('ShaderNodeUVMap')
        uv.uv_map = 'Bake'
        mat.node_tree.links.new(uv.outputs['UV'], node.inputs['Vector'])
        mat.node_tree.nodes.active = node
    bpy.ops.object.select_all(action='DESELECT')
    for obj in built:
        obj.select_set(True)
        obj.data.uv_layers.active = obj.data.uv_layers['Bake']
    bpy.context.view_layer.objects.active = built[0]
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = False
    scene.render.bake.use_pass_color = True
    scene.render.bake.margin = 6
    bpy.ops.object.bake(type=kind)
    for mat in materials:
        for node in [n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image == target]:
            mat.node_tree.nodes.remove(node)
    return np.array(target.pixels[:], np.float32).reshape(atlas, atlas, 4)


colour = bake('DIFFUSE', colour_img)
ao = bake('AO', ao_img)
print('BAKE', float(colour[:, :, :3].mean()), float(colour[:, :, :3].max()), float(ao[:, :, 0].mean()))
final = colour.copy()
linear = np.clip(colour[:, :, :3] * (0.4 + 0.6 * ao[:, :, :1]), 0.0, 1.0)
final[:, :, :3] = np.where(linear <= 0.0031308, linear * 12.92, 1.055 * np.power(linear, 1 / 2.4) - 0.055)
baked_img = bpy.data.images.new('beach_signs', atlas, atlas, alpha=False)
baked_img.pixels = final.ravel()
baked = bpy.data.materials.new('beach_signs')
baked.use_nodes = True
tex = baked.node_tree.nodes.new('ShaderNodeTexImage')
tex.image = baked_img
baked.node_tree.links.new(tex.outputs['Color'], baked.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
baked.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.5
baked.node_tree.nodes['Principled BSDF'].inputs['Metallic'].default_value = 0.0

ground.is_shadow_catcher = True
camera_data.type = 'ORTHO'
camera_data.ortho_scale = SHADOW_SPAN
camera.rotation_euler = (0, 0, 0)
scene.render.film_transparent = True
scene.view_settings.view_transform = 'Raw'
scene.render.resolution_x = scene.render.resolution_y = SHADOW
strips = []
for obj in built:
    obj.visible_camera = False
for index, obj in enumerate(built):
    camera.location = (index * 2.0, 0, 10)
    scene.render.filepath = f'{out}/sign_shadow_{index}.png'
    bpy.ops.render.render(write_still=True)
    shot = bpy.data.images.load(scene.render.filepath)
    alpha = np.array(shot.pixels[:], np.float32).reshape(SHADOW, SHADOW, 4)[:, :, 3]
    grid = np.linspace(-1, 1, SHADOW)
    fade = np.clip((np.sqrt(grid[None, :] ** 2 + grid[:, None] ** 2) - 0.7) / 0.28, 0, 1)
    strips.append(alpha * (1 - fade * fade * (3 - 2 * fade)))
stack = np.concatenate(strips, axis=1)
rgba = np.zeros((SHADOW, SHADOW * len(built), 4), np.float32)
rgba[:, :, 3] = stack / max(float(stack.max()), 1e-6)
decal = bpy.data.images.new('sign_shadow', SHADOW * len(built), SHADOW, alpha=True)
decal.pixels.foreach_set(rgba.ravel())
decal.filepath_raw = f'{out}/beach-sign-shadow.png'
decal.file_format = 'PNG'
decal.save()

bpy.data.objects.remove(ground)
for index, obj in enumerate(built):
    obj.visible_camera = True
    for slot in range(len(obj.data.materials)):
        obj.data.materials[slot] = baked
    while len(obj.data.materials) > 1:
        obj.data.materials.pop()
    for layer in [layer.name for layer in obj.data.uv_layers if layer.name != 'Bake']:
        obj.data.uv_layers.remove(obj.data.uv_layers[layer])
    obj.data.uv_layers['Bake'].active_render = True
    obj.location.x -= index * 2.0
bpy.ops.object.select_all(action='DESELECT')
for obj in built:
    obj.select_set(True)
bpy.ops.export_scene.gltf(filepath=f'{out}/beach-signs.glb', export_format='GLB', export_image_format='WEBP', use_selection=True, export_apply=True)

for index, obj in enumerate(built):
    obj.location.x = index * 1.1 - 0.55
camera.location = (0.4, -3.4, 1.9)
camera.rotation_euler = (math.radians(86), 0, math.radians(6))
camera_data.type = 'PERSP'
camera_data.lens = 45
scene.render.film_transparent = False
scene.view_settings.view_transform = 'AgX'
scene.render.resolution_x, scene.render.resolution_y = 800, 900
bpy.ops.mesh.primitive_plane_add(size=20)
bpy.context.active_object.data.materials.append(sand)
scene.render.filepath = f'{out}/signs_preview.png'
bpy.ops.render.render(write_still=True)
print('SIGNS', [len(o.data.vertices) for o in built])
