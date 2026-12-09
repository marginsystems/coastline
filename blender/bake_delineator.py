import bpy, bmesh, sys, math
import numpy as np

args = sys.argv[sys.argv.index('--') + 1:]
out, samples = args[0], int(args[1])
WIDTH, DEPTH, THICK, HEIGHT, BURY = 0.076, 0.011, 0.0035, 1.22, 0.08
ARC, ROWS = 10, 24
TEX = (64, 512)
REFLECTOR = (0.93, 1.13, 0.065, 0.405)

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

world = bpy.data.worlds.new('sky')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
scene.world = world


def profile(offset: float) -> list[tuple[float, float, float]]:
    points: list[tuple[float, float, float]] = []
    for i in range(ARC + 1):
        t = i / ARC
        x = (t - 0.5) * WIDTH
        y = DEPTH * (1 - (2 * t - 1) ** 2) + offset
        points.append((x, y, t))
    return points


bm = bmesh.new()
uv_layer = bm.loops.layers.uv.new('UVMap')
heights = [-BURY + (HEIGHT + BURY) * r / ROWS for r in range(ROWS + 1)]


def sheet(points: list[tuple[float, float, float]], u_from: float, u_to: float, flip: bool) -> list[list[bmesh.types.BMVert]]:
    grid = [[bm.verts.new((x, y, z)) for (x, y, _) in points] for z in heights]
    for r in range(ROWS):
        for i in range(ARC):
            quad = [grid[r][i], grid[r][i + 1], grid[r + 1][i + 1], grid[r + 1][i]]
            uvs = [(points[i][2], r), (points[i + 1][2], r), (points[i + 1][2], r + 1), (points[i][2], r + 1)]
            if flip:
                quad.reverse()
                uvs.reverse()
            face = bm.faces.new(quad)
            for loop, (t, row) in zip(face.loops, uvs):
                loop[uv_layer].uv = (u_from + (u_to - u_from) * t, (heights[row] + BURY) / (HEIGHT + BURY))
    return grid


front = sheet(profile(0), 0.0, 0.47, False)
back = sheet(profile(-THICK), 0.53, 1.0, True)
for i in range(ARC):
    face = bm.faces.new([front[-1][i], back[-1][i], back[-1][i + 1], front[-1][i + 1]])
    for loop in face.loops:
        loop[uv_layer].uv = (0.5, 0.999)
for edge_index in (0, ARC):
    quads = [[front[r][edge_index], front[r + 1][edge_index], back[r + 1][edge_index], back[r][edge_index]] for r in range(ROWS)]
    for quad in quads:
        if edge_index == ARC:
            quad.reverse()
        face = bm.faces.new(quad)
        for loop in face.loops:
            loop[uv_layer].uv = (0.5, (loop.vert.co.z + BURY) / (HEIGHT + BURY))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
mesh = bpy.data.meshes.new('delineator')
bm.to_mesh(mesh)
bm.free()
post = bpy.data.objects.new('delineator', mesh)
scene.collection.objects.link(post)
for poly in mesh.polygons:
    poly.use_smooth = True

bpy.ops.mesh.primitive_plane_add(size=4, location=(0, 0, 0))

mat = bpy.data.materials.new('delineator')
mat.use_nodes = True
nodes, links = mat.node_tree.nodes, mat.node_tree.links
bsdf = nodes['Principled BSDF']
coord = nodes.new('ShaderNodeTexCoord')
sep = nodes.new('ShaderNodeSeparateXYZ')
links.new(coord.outputs['UV'], sep.inputs[0])


def noise(scale: float, detail: float, stretch: tuple[float, float, float]) -> bpy.types.NodeSocket:
    mapping = nodes.new('ShaderNodeMapping')
    mapping.inputs['Scale'].default_value = stretch
    links.new(coord.outputs['UV'], mapping.inputs['Vector'])
    tex = nodes.new('ShaderNodeTexNoise')
    tex.inputs['Scale'].default_value = scale
    tex.inputs['Detail'].default_value = detail
    links.new(mapping.outputs['Vector'], tex.inputs['Vector'])
    return tex.outputs['Fac']


def ramp(source: bpy.types.NodeSocket, stops: list[tuple[float, tuple[float, float, float, float]]]) -> bpy.types.NodeSocket:
    node = nodes.new('ShaderNodeValToRGB')
    elements = node.color_ramp.elements
    elements[0].position, elements[0].color = stops[0]
    elements[1].position, elements[1].color = stops[1]
    for position, colour in stops[2:]:
        extra = elements.new(position)
        extra.color = colour
    links.new(source, node.inputs['Fac'])
    return node.outputs['Color']


def mix(a: bpy.types.NodeSocket, b: bpy.types.NodeSocket, factor: bpy.types.NodeSocket, blend: str = 'MIX') -> bpy.types.NodeSocket:
    node = nodes.new('ShaderNodeMix')
    node.data_type = 'RGBA'
    node.blend_type = blend
    links.new(factor, node.inputs['Factor'])
    links.new(a, node.inputs[6])
    links.new(b, node.inputs[7])
    return node.outputs[2]


plastic = ramp(noise(6, 4, (1, 0.15, 1)), [(0.3, (0.74, 0.74, 0.7, 1)), (0.7, (0.86, 0.86, 0.83, 1))])
streak_tone = ramp(noise(40, 3, (1, 0.04, 1)), [(0.45, (1, 1, 1, 1)), (0.75, (0.8, 0.78, 0.74, 1))])
weathered = mix(plastic, streak_tone, ramp(sep.outputs['Y'], [(0.0, (1, 1, 1, 1)), (1.0, (0.35, 0.35, 0.35, 1))]), 'MULTIPLY')
splash_noise = noise(22, 6, (1, 1, 1))
height_math = nodes.new('ShaderNodeMath')
height_math.operation = 'MULTIPLY_ADD'
height_math.inputs[1].default_value = 3.2
links.new(sep.outputs['Y'], height_math.inputs[0])
links.new(splash_noise, height_math.inputs[2])
splash = ramp(height_math.outputs[0], [(0.62, (1, 1, 1, 1)), (0.95, (0, 0, 0, 1))])
dirt = mix(weathered, ramp(noise(30, 5, (1, 1, 1)), [(0.3, (0.24, 0.19, 0.13, 1)), (0.7, (0.38, 0.31, 0.22, 1))]), splash)
scuffs = ramp(noise(70, 2, (1, 1, 1)), [(0.68, (0, 0, 0, 1)), (0.74, (1, 1, 1, 1))])
body = mix(dirt, ramp(noise(9, 2, (1, 1, 1)), [(0.0, (0.55, 0.53, 0.5, 1)), (1.0, (0.62, 0.6, 0.56, 1))]), scuffs)

lo_z, hi_z, lo_u, hi_u = REFLECTOR
band_v = nodes.new('ShaderNodeMath')
band_v.operation = 'COMPARE'
band_v.inputs[1].default_value = ((lo_z + hi_z) / 2 + BURY) / (HEIGHT + BURY)
band_v.inputs[2].default_value = (hi_z - lo_z) / 2 / (HEIGHT + BURY)
links.new(sep.outputs['Y'], band_v.inputs[0])
band_u = nodes.new('ShaderNodeMath')
band_u.operation = 'PINGPONG'
band_u.inputs[1].default_value = 0.5
links.new(sep.outputs['X'], band_u.inputs[0])
inside_u = nodes.new('ShaderNodeMath')
inside_u.operation = 'COMPARE'
inside_u.inputs[1].default_value = (lo_u + hi_u) / 2
inside_u.inputs[2].default_value = (hi_u - lo_u) / 2
links.new(band_u.outputs[0], inside_u.inputs[0])
reflector = nodes.new('ShaderNodeMath')
reflector.operation = 'MULTIPLY'
links.new(band_v.outputs[0], reflector.inputs[0])
links.new(inside_u.outputs[0], reflector.inputs[1])
sheeting = ramp(noise(120, 2, (1, 1, 1)), [(0.3, (0.6, 0.62, 0.64, 1)), (0.7, (0.72, 0.74, 0.76, 1))])
albedo = mix(body, sheeting, reflector.outputs[0])
links.new(albedo, bsdf.inputs['Base Color'])
rough = nodes.new('ShaderNodeMapRange')
rough.inputs['To Min'].default_value = 0.55
rough.inputs['To Max'].default_value = 0.22
links.new(reflector.outputs[0], rough.inputs['Value'])
links.new(rough.outputs['Result'], bsdf.inputs['Roughness'])
post.data.materials.append(mat)


def bake(kind: str, name: str) -> np.ndarray:
    image = bpy.data.images.new(name, *TEX, alpha=False, float_buffer=True)
    target = nodes.new('ShaderNodeTexImage')
    target.image = image
    nodes.active = target
    bpy.context.view_layer.objects.active = post
    for o in scene.objects:
        o.select_set(o == post)
    if kind == 'DIFFUSE':
        scene.render.bake.use_pass_direct = False
        scene.render.bake.use_pass_indirect = False
        scene.render.bake.use_pass_color = True
    bpy.ops.object.bake(type=kind, margin=4)
    nodes.remove(target)
    return np.array(image.pixels[:], np.float32).reshape(TEX[1], TEX[0], 4)


colour = bake('DIFFUSE', 'colour')
occlusion = bake('AO', 'occlusion')
albedo_px = colour[:, :, :3] * (0.55 + 0.45 * occlusion[:, :, :1])
albedo_px = np.where(albedo_px <= 0.0031308, albedo_px * 12.92, 1.055 * np.power(np.clip(albedo_px, 0.0, 1.0), 1 / 2.4) - 0.055)
albedo_img = bpy.data.images.new('delineator_colour', *TEX, alpha=False)
albedo_img.pixels = np.concatenate([albedo_px, np.ones((TEX[1], TEX[0], 1), np.float32)], axis=2).ravel()
baked = bpy.data.materials.new('delineator_baked')
baked.use_nodes = True
bn = baked.node_tree.nodes
bl = baked.node_tree.links
bb = bn['Principled BSDF']
colour_node = bn.new('ShaderNodeTexImage')
colour_node.image = albedo_img
bl.new(colour_node.outputs['Color'], bb.inputs['Base Color'])
roughness_px = bake('ROUGHNESS', 'roughness')
roughness_img = bpy.data.images.new('delineator_roughness', *TEX, alpha=False)
roughness_img.colorspace_settings.name = 'Non-Color'
roughness_img.pixels = roughness_px.ravel()
roughness_node = bn.new('ShaderNodeTexImage')
roughness_node.image = roughness_img
bl.new(roughness_node.outputs['Color'], bb.inputs['Roughness'])
post.data.materials.clear()
post.data.materials.append(baked)
for o in list(scene.objects):
    if o != post:
        bpy.data.objects.remove(o)
albedo_img.file_format = 'PNG'
bpy.ops.export_scene.gltf(filepath=f'{out}/delineator.glb', export_format='GLB', export_image_format='WEBP', export_apply=True)
print('DELINEATOR', len(mesh.vertices), float(albedo_px.mean()), float(occlusion[:, :, 0].min()))
