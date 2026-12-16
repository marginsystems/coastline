from pathlib import Path
import sys
import bpy
import numpy as np

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT_PATH = Path(args[0]) if args else Path(__file__).resolve().parents[1] / 'public/textures/interior-lightmass.png'
ATLAS_SIZE = 1024
TILE = ATLAS_SIZE // 2
SAMPLES = int(args[1]) if len(args) > 1 else 96


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 2
    scene.cycles.transparent_max_bounces = 2
    scene.view_settings.view_transform = 'Standard'
    world = bpy.data.worlds.new('InteriorWorld')
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background')
    if bg:
        bg.inputs['Color'].default_value = (0.04, 0.045, 0.055, 1.0)
        bg.inputs['Strength'].default_value = 0.25
    scene.world = world


def make_diffuse_mat(name: str, color: tuple[float, float, float], roughness: float = 0.85) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bsdf = nodes.get('Principled BSDF')
    if bsdf:
        bsdf.inputs['Base Color'].default_value = (*color, 1.0)
        bsdf.inputs['Roughness'].default_value = roughness
    return mat


def add_box(name: str, loc: tuple[float, float, float], size: tuple[float, float, float], mat: bpy.types.Material) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    obj = bpy.context.object
    obj.name = name
    obj.scale = size
    obj.data.materials.append(mat)
    return obj


def add_quad(name: str, verts: list[tuple[float, float, float]], mat: bpy.types.Material) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], [(0, 1, 2, 3)])
    mesh.update()
    uv = mesh.uv_layers.new(name='UVMap').data
    coords = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    for i, loop in enumerate(mesh.loops):
        uv[i].uv = coords[loop.vertex_index]
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def add_area_light(name: str, loc: tuple[float, float, float], rot: tuple[float, float, float], size_x: float, size_y: float, color: tuple[float, float, float], energy: float) -> None:
    light_data = bpy.data.lights.new(name=name, type='AREA')
    light_data.shape = 'RECTANGLE'
    light_data.size = size_x
    light_data.size_y = size_y
    light_data.color = color
    light_data.energy = energy
    obj = bpy.data.objects.new(name=name, object_data=light_data)
    obj.location = loc
    obj.rotation_euler = rot
    bpy.context.collection.objects.link(obj)


def bake_quad(obj: bpy.types.Object, img_name: str, size: int) -> np.ndarray:
    mat = obj.data.materials[0]
    nodes = mat.node_tree.nodes
    img = bpy.data.images.new(img_name, width=size, height=size, alpha=False, float_buffer=True)
    img.colorspace_settings.name = 'Non-Color'
    tex = nodes.new('ShaderNodeTexImage')
    tex.image = img
    nodes.active = tex
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=4, use_clear=True)
    arr = np.empty(size * size * 4, dtype=np.float32)
    img.pixels.foreach_get(arr)
    arr = arr.reshape((size, size, 4))[:, :, :3]
    nodes.remove(tex)
    bpy.data.images.remove(img)
    return arr


def smooth_irradiance(arr: np.ndarray, radius: int = 7, wrap_x: bool = True, wrap_y: bool = False) -> np.ndarray:
    x = np.arange(-radius, radius + 1, dtype=np.float32)
    k = np.exp(-0.5 * (x / (radius * 0.45)) ** 2)
    k /= np.sum(k)
    mode_x = 'wrap' if wrap_x else 'edge'
    mode_y = 'wrap' if wrap_y else 'edge'
    padded = np.pad(arr, ((0, 0), (radius, radius), (0, 0)), mode=mode_x)
    horiz = np.zeros_like(arr)
    for i, w in enumerate(k):
        horiz += w * padded[:, i:i + arr.shape[1], :]
    padded_y = np.pad(horiz, ((radius, radius), (0, 0), (0, 0)), mode=mode_y)
    out = np.zeros_like(arr)
    for i, w in enumerate(k):
        out += w * padded_y[i:i + arr.shape[0], :, :]
    return out


def make_periodic_x(arr: np.ndarray) -> np.ndarray:
    w = arr.shape[1]
    u = np.linspace(0.0, 1.0, w, endpoint=False, dtype=np.float32)
    blend = 0.5 - 0.5 * np.cos(2.0 * np.pi * u)
    rolled = np.roll(arr, w // 2, axis=1)
    w_blend = blend[None, :, None]
    return arr * w_blend + rolled * (1.0 - w_blend)


def make_periodic_xy(arr: np.ndarray) -> np.ndarray:
    px = make_periodic_x(arr)
    h = px.shape[0]
    v = np.linspace(0.0, 1.0, h, endpoint=False, dtype=np.float32)
    blend = 0.5 - 0.5 * np.cos(2.0 * np.pi * v)
    rolled = np.roll(px, h // 2, axis=0)
    h_blend = blend[:, None, None]
    return px * h_blend + rolled * (1.0 - h_blend)


def build_room(cool: bool) -> dict[str, bpy.types.Object]:
    reset_scene()
    w, d, h = 6.0, 6.0, 3.2
    wall_mat = make_diffuse_mat('Wall', (0.86, 0.85, 0.82) if not cool else (0.84, 0.87, 0.90), 0.88)
    floor_mat = make_diffuse_mat('Floor', (0.76, 0.72, 0.66) if not cool else (0.72, 0.75, 0.78), 0.78)
    ceil_mat = make_diffuse_mat('Ceil', (0.92, 0.91, 0.89), 0.9)
    trim_mat = make_diffuse_mat('Trim', (0.36, 0.30, 0.25) if not cool else (0.30, 0.34, 0.38), 0.74)

    inset = 0.04
    floor_q = add_quad('FloorReceiver', [(-w / 2 + inset, -d / 2 + inset, 0.0), (w / 2 - inset, -d / 2 + inset, 0.0), (w / 2 - inset, d / 2 - inset, 0.0), (-w / 2 + inset, d / 2 - inset, 0.0)], floor_mat)
    ceil_q = add_quad('CeilReceiver', [(-w / 2 + inset, d / 2 - inset, h), (w / 2 - inset, d / 2 - inset, h), (w / 2 - inset, -d / 2 + inset, h), (-w / 2 + inset, -d / 2 + inset, h)], ceil_mat)
    back_wall_q = add_quad('WallReceiver', [(-w / 2 + inset, d / 2, inset), (w / 2 - inset, d / 2, inset), (w / 2 - inset, d / 2, h - inset), (-w / 2 + inset, d / 2, h - inset)], wall_mat)

    add_box('FloorOccluder', (0.0, 0.0, -0.14), (w + 0.4, d + 0.4, 0.2), floor_mat)
    add_box('CeilOccluder', (0.0, 0.0, h + 0.14), (w + 0.4, d + 0.4, 0.2), ceil_mat)
    add_box('LeftWall', (-w / 2 - 0.1, 0.0, h / 2), (0.2, d + 0.2, h), wall_mat)
    add_box('RightWall', (w / 2 + 0.1, 0.0, h / 2), (0.2, d + 0.2, h), wall_mat)
    add_box('FrontWallL', (-w / 2 + 0.85, -d / 2 - 0.1, h / 2), (1.7, 0.2, h), wall_mat)
    add_box('FrontWallR', (w / 2 - 0.85, -d / 2 - 0.1, h / 2), (1.7, 0.2, h), wall_mat)
    add_box('FrontHeader', (0.0, -d / 2 - 0.1, h - 0.35), (w, 0.2, 0.7), wall_mat)

    add_box('BaseboardB', (0.0, d / 2 - 0.04, 0.03), (w, 0.06, 0.06), trim_mat)
    add_box('CorniceB', (0.0, d / 2 - 0.05, h - 0.03), (w, 0.08, 0.06), trim_mat)
    add_box('CorniceL', (-w / 2 + 0.05, 0.0, h - 0.05), (0.08, d, 0.08), trim_mat)
    add_box('CorniceR', (w / 2 - 0.05, 0.0, h - 0.05), (0.08, d, 0.08), trim_mat)
    add_box('CorniceF', (0.0, -d / 2 + 0.05, h - 0.05), (w, 0.08, 0.08), trim_mat)

    if cool:
        lamp_col = (0.88, 0.95, 1.0)
        for lx in (-1.45, 1.45):
            add_area_light(f'Troffer_{lx}', (lx, 0.0, h - 0.10), (0.0, 0.0, 0.0), 0.55, 2.4, lamp_col, 95.0)
        add_area_light('WallWash', (0.0, d / 2 - 0.65, h - 0.16), (0.42, 0.0, 0.0), 3.8, 0.28, (0.90, 0.96, 1.0), 55.0)
        add_area_light('WindowSpill', (0.0, -d / 2 - 0.3, 1.55), (1.35, 0.0, 0.0), 2.5, 2.1, (0.78, 0.89, 1.0), 65.0)
    else:
        lamp_col = (1.0, 0.85, 0.64)
        for lx in (-1.35, 1.35):
            for ly in (-1.15, 1.25):
                add_area_light(f'Down_{lx}_{ly}', (lx, ly, h - 0.10), (0.0, 0.0, 0.0), 0.72, 0.72, lamp_col, 56.0)
        add_area_light('WallWashL', (-1.5, d / 2 - 0.55, h - 0.25), (0.48, 0.0, 0.0), 0.85, 0.28, (1.0, 0.84, 0.60), 38.0)
        add_area_light('WallWashR', (1.5, d / 2 - 0.55, h - 0.25), (0.48, 0.0, 0.0), 0.85, 0.28, (1.0, 0.84, 0.60), 38.0)
        add_area_light('WindowWarm', (0.0, -d / 2 - 0.3, 1.5), (1.35, 0.0, 0.0), 2.5, 2.1, (0.86, 0.92, 1.0), 52.0)

    return {'wall': back_wall_q, 'floor': floor_q, 'ceil': ceil_q}


def normalize_tile(raw: np.ndarray, floor_min: float, ceiling_max: float) -> np.ndarray:
    p96 = float(np.percentile(raw, 96))
    scale = ceiling_max / max(p96, 1e-4)
    scaled = np.clip(raw * scale, floor_min, 1.0)
    srgb = np.where(scaled <= 0.0031308, scaled * 12.92, 1.055 * np.power(np.maximum(scaled, 1e-6), 1.0 / 2.4) - 0.055)
    return np.clip(srgb, 0.0, 1.0)


def pad_tile_edges(tile: np.ndarray, pad: int = 3) -> np.ndarray:
    out = tile.copy()
    out[:pad, :, :] = out[pad:pad + 1, :, :]
    out[-pad:, :, :] = out[-pad - 1:-pad, :, :]
    out[:, :pad, :] = out[:, pad:pad + 1, :]
    out[:, -pad:, :] = out[:, -pad - 1:-pad, :]
    return out


def main() -> None:
    warm_objs = build_room(cool=False)
    warm_wall_raw = smooth_irradiance(make_periodic_x(bake_quad(warm_objs['wall'], 'WarmWall', TILE)), radius=8, wrap_x=True, wrap_y=False)
    warm_floor_raw = smooth_irradiance(make_periodic_xy(bake_quad(warm_objs['floor'], 'WarmFloor', TILE)), radius=8, wrap_x=True, wrap_y=True)
    warm_ceil_raw = smooth_irradiance(make_periodic_xy(bake_quad(warm_objs['ceil'], 'WarmCeil', TILE)), radius=8, wrap_x=True, wrap_y=True)

    cool_objs = build_room(cool=True)
    cool_wall_raw = smooth_irradiance(make_periodic_x(bake_quad(cool_objs['wall'], 'CoolWall', TILE)), radius=8, wrap_x=True, wrap_y=False)

    warm_wall = normalize_tile(warm_wall_raw, 0.24, 0.96)
    warm_floor = normalize_tile(warm_floor_raw, 0.30, 0.98)
    warm_ceil = normalize_tile(warm_ceil_raw, 0.36, 0.95)
    cool_wall = normalize_tile(cool_wall_raw, 0.26, 0.97)

    atlas = np.ones((ATLAS_SIZE, ATLAS_SIZE, 4), dtype=np.float32)
    atlas[0:TILE, 0:TILE, :3] = pad_tile_edges(warm_wall)
    atlas[0:TILE, TILE:ATLAS_SIZE, :3] = pad_tile_edges(warm_floor)
    atlas[TILE:ATLAS_SIZE, 0:TILE, :3] = pad_tile_edges(warm_ceil)
    atlas[TILE:ATLAS_SIZE, TILE:ATLAS_SIZE, :3] = pad_tile_edges(cool_wall)

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    out_img = bpy.data.images.new('InteriorLightmassAtlas', width=ATLAS_SIZE, height=ATLAS_SIZE, alpha=False)
    out_img.pixels.foreach_set(atlas.ravel())
    out_img.filepath_raw = str(OUT_PATH)
    out_img.file_format = 'PNG'
    out_img.save()
    print(f'Baked Cycles interior lightmass atlas -> {OUT_PATH} ({ATLAS_SIZE}x{ATLAS_SIZE})')


if __name__ == '__main__':
    main()
