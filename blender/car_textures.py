import math
import struct
import zlib
from pathlib import Path

import bmesh
import bpy
import numpy as np
from numpy.typing import NDArray

Pixels = NDArray[np.float32]
Field = NDArray[np.float32]
Color = tuple[float, float, float]
Point = tuple[float, float]
Rect = tuple[int, int, int, int]

EMBLEM_INNER = 0.8
EMBLEM_ROUND = 0.12
EMBLEM_EXTENT = EMBLEM_INNER + EMBLEM_ROUND
SUPERSAMPLE = 4

ATLAS_SIZE = 1024
ATLAS: dict[str, Rect] = {
    "wordmark": (0, 0, 1024, 128),
    "model": (0, 128, 512, 128),
}
WORDMARK_WIDTH = 0.5
MODEL_WIDTH = 0.32
PLATE_SIZE = (0.3048, 0.1524)
PLATE_PIXELS = (1024, 512)
PLATE_TEXT = "FABLE 5"
PLATE_MOUNT_X = 0.0889
PLATE_MOUNT_Z = 0.061
PLATE_NUMBER_AREA: Rect = (89, 185, 846, 239)
PLATE_SCRIPT_ORIGIN = (230, 57)
PLATE_SCRIPT_SCALE = 1.02
PLATE_REFLECTIVE_WHITE = (0.92, 0.923, 0.902)
PLATE_BLUE = (0.057, 0.106, 0.265)
PLATE_RED = (0.63, 0.062, 0.119)
PLATE_STATE_PATHS: tuple[tuple[float, tuple[Point, ...]], ...] = (
    (6.9, ((102, 28), (118, 10), (88, -2), (63, 10), (30, 25), (13, 49), (18, 69), (25, 99), (80, 91), (107, 64))),
    (5.2, ((135, 47), (119, 37), (103, 52), (105, 68), (109, 89), (128, 71), (138, 48), (133, 60), (124, 84), (142, 73), (151, 67), (163, 49), (174, 25))),
    (5.1, ((162, 71), (167, 57), (190, 5), (181, 9), (168, 11), (150, 56), (155, 72), (159, 83), (175, 76), (189, 56))),
    (5.2, ((189, 54), (185, 60), (178, 78), (188, 77), (200, 75), (206, 56), (220, 49))),
    (4.6, ((193, 40), (194, 39), (195, 38), (196, 37))),
    (5.4, ((216, 57), (233, 46), (247, 22), (241, 14), (234, 5), (219, 34), (215, 58), (210, 81), (205, 105), (194, 104), (182, 101), (204, 71), (245, 60))),
    (4.2, ((203, 55), (215, 53), (229, 50), (240, 50))),
    (5.2, ((266, 51), (253, 39), (237, 53), (239, 69), (242, 86), (260, 71), (266, 58), (269, 50), (263, 46), (263, 51), (265, 60), (282, 59), (293, 51))),
    (5.2, ((282, 76), (286, 65), (291, 50), (298, 45), (305, 40), (295, 56), (302, 59), (307, 61), (313, 56), (320, 50))),
    (5.3, ((314, 75), (318, 62), (322, 55), (326, 48), (322, 58), (319, 67), (317, 73), (331, 57), (344, 46), (349, 51), (352, 57), (334, 76), (344, 77), (356, 79), (362, 66), (371, 54))),
    (5.0, ((371, 54), (368, 62), (360, 77), (370, 77), (379, 77), (387, 62), (396, 56))),
    (4.6, ((375, 41), (376, 40), (377, 39), (378, 38))),
    (5.5, ((417, 48), (399, 41), (385, 57), (388, 72), (395, 84), (413, 67), (421, 48), (417, 58), (407, 79), (420, 75), (435, 71), (447, 57), (457, 57))),
    (3.0, ((97, 100), (191, 87), (326, 83), (429, 87))),
)
WORDMARK_BOLD = 0.13
MODEL_BOLD = 0.09
PLATE_BOLD = 0.049
EMBLEM_PEAK_TOP = 0.4
STROKE_KEEP = 0.97
STROKE_SEARCH = 40
TAIL_LENS_SIZE = (384, 96)
TAIL_LENS_CELLS = 3
TAIL_LENS_FLUTES = 38
TAIL_LENS_ROWS = 6
REAR_INSERT_SIZE = (192, 128)
AMBER_FLUTES = 14
AMBER_ROWS = 7
REVERSE_COLUMNS = 12
REVERSE_ROWS = 8
REVERSE_FRESNEL_RINGS = 8
AMBER_POLYCARBONATE = (0.95, 0.47, 0.105)
CLEAR_POLYCARBONATE = (0.88, 0.91, 0.94)
CARBON_TEXTURE_SIZE = 192
CARBON_TOWS = 12
CARBON_COOL_TINT = (0.96, 0.98, 1.0)
CARGO_TEXTURE_SIZE = 256
HEAD_LENS_SIZE = (384, 144)
HEAD_LENS_FLUTES = 17
HEAD_LENS_ROWS = 4
TYRE_TEXTURE_SIZE = (1024, 256)
TYRE_TREAD_BAND = (0.33, 0.66)
TYRE_OUTER_BAND = (0.70, 0.985)
TYRE_INNER_BAND = (0.015, 0.29)
TYRE_TREAD_PITCHES = 38
TYRE_LABEL = "KALDERA"
TYRE_LABEL_SIZE = (295, 41)
TYRE_LABEL_TOP = 17
TYRE_SIZE_MARK = "SPORT 18"
TYRE_SIZE_MARK_SIZE = (252, 33)
TYRE_SIZE_MARK_TOP = 25
ROTOR_TEXTURE_SIZE = (608, 192)
ROTOR_SLOT_COUNT = 12
ROTOR_BAND = (0.08, 0.88)


def write_png(path: Path, rgba: Pixels) -> None:
    data = (np.clip(rgba, 0.0, 1.0) * 255.0 + 0.5).astype(np.uint8)
    height, width = data.shape[:2]
    raw = b"".join(b"\x00" + data[row].tobytes() for row in range(height))

    def chunk(tag: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + tag + body + struct.pack(">I", zlib.crc32(tag + body) & 0xFFFFFFFF)

    header = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def blank(width: int, height: int) -> Pixels:
    return np.zeros((height, width, 4), dtype=np.float32)


def coords(width: int, height: int) -> tuple[Field, Field]:
    ys, xs = np.mgrid[0:height, 0:width]
    return xs.astype(np.float32) + 0.5, ys.astype(np.float32) + 0.5


def coverage(distance: Field) -> Field:
    return np.clip(0.5 - distance, 0.0, 1.0).astype(np.float32)


def paint(img: Pixels, mask: Field, color: Color | Field, alpha: float = 1.0) -> None:
    src = (mask * alpha)[..., None]
    rgb = np.broadcast_to(np.asarray(color, dtype=np.float32), img[..., :3].shape)
    dst = img[..., 3:4]
    out = src + dst * (1.0 - src)
    img[..., :3] = np.where(out > 1e-6, (rgb * src + img[..., :3] * dst * (1.0 - src)) / np.maximum(out, 1e-6), rgb)
    img[..., 3:4] = out


def bleed(img: Pixels, color: Color) -> None:
    clear = img[..., 3] < 1e-4
    img[..., :3][clear] = color


def sd_box(x: Field, y: Field, cx: float, cy: float, hw: float, hh: float, radius: float = 0.0) -> Field:
    qx = np.abs(x - cx) - (hw - radius)
    qy = np.abs(y - cy) - (hh - radius)
    outside = np.hypot(np.maximum(qx, 0.0), np.maximum(qy, 0.0))
    return outside + np.minimum(np.maximum(qx, qy), 0.0) - radius


def sd_segment(x: Field, y: Field, a: Point, b: Point, radius: float = 0.0) -> Field:
    ex, ey = b[0] - a[0], b[1] - a[1]
    t = np.clip(((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey), 0.0, 1.0)
    return np.hypot(x - a[0] - t * ex, y - a[1] - t * ey) - radius


def sd_polygon(x: Field, y: Field, pts: list[Point]) -> Field:
    n = len(pts)
    best = np.full(x.shape, 1e9, dtype=np.float32)
    inside = np.zeros(x.shape, dtype=bool)
    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]
        best = np.minimum(best, sd_segment(x, y, a, b))
        crosses = (a[1] > y) != (b[1] > y)
        slope = (b[0] - a[0]) / (b[1] - a[1] + 1e-12)
        inside ^= crosses & (x < a[0] + slope * (y - a[1]))
    return np.where(inside, -best, best).astype(np.float32)


def smooth(a: float, b: float, x: Field) -> Field:
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return (t * t * (3.0 - 2.0 * t)).astype(np.float32)


def emblem_outline(arc_steps: int = 6) -> list[Point]:
    out: list[Point] = []
    for k in range(6):
        centre = math.radians(90 + 60 * k)
        cx, cy = EMBLEM_INNER * math.cos(centre), EMBLEM_INNER * math.sin(centre)
        for s in range(arc_steps + 1):
            a = centre - math.radians(30) + math.radians(60) * s / arc_steps
            out.append((cx + EMBLEM_ROUND * math.cos(a), cy + EMBLEM_ROUND * math.sin(a)))
    return out


def dilate(mask: Field, radius: float) -> Field:
    r = int(math.ceil(radius))
    height, width = mask.shape
    padded = np.pad(mask, r)
    out = mask.copy()
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            if dx * dx + dy * dy <= radius * radius + 0.25:
                out = np.maximum(out, padded[r + dy:r + dy + height, r + dx:r + dx + width])
    return out


def text_triangles(text: str, spacing: float, shear: float) -> Field:
    curve = bpy.data.curves.new("glyphs", "FONT")
    curve.body = text
    curve.size = 1.0
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    curve.space_character = 1.0 + spacing
    curve.shear = shear
    curve.resolution_u = 8
    holder = bpy.data.objects.new("glyphs", curve)
    bpy.context.collection.objects.link(holder)
    evaluated = holder.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = evaluated.to_mesh()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    tris = np.array([[(v.co.x, v.co.y) for v in face.verts] for face in bm.faces], dtype=np.float32)
    bm.free()
    evaluated.to_mesh_clear()
    bpy.data.objects.remove(holder, do_unlink=True)
    bpy.data.curves.remove(curve)
    return tris


def text_mask(text: str, width: int, height: int, pad_x: float = 0.0, pad_y: float = 0.0, bold: float = 0.03, spacing: float = 0.0, shear: float = 0.0, fill: bool = False, squeeze: float = 1.0) -> Field:
    tris = text_triangles(text, spacing, shear)
    lo = tris.reshape(-1, 2).min(axis=0) - bold
    hi = tris.reshape(-1, 2).max(axis=0) + bold
    span = hi - lo
    scale_y = (height - 2 * pad_y) / span[1]
    scale_x = scale_y * squeeze
    if fill or span[0] * scale_x > width - 2 * pad_x:
        scale_x = (width - 2 * pad_x) / span[0]
    cx, cy = (lo + hi) * 0.5
    big_w, big_h = width * SUPERSAMPLE, height * SUPERSAMPLE
    grid = np.zeros((big_h, big_w), dtype=bool)
    px = (tris[..., 0] - cx) * scale_x * SUPERSAMPLE + big_w * 0.5
    py = big_h * 0.5 - (tris[..., 1] - cy) * scale_y * SUPERSAMPLE
    for i in range(len(tris)):
        xs, ys = px[i], py[i]
        x0, x1 = max(int(xs.min()), 0), min(int(math.ceil(xs.max())) + 1, big_w)
        y0, y1 = max(int(ys.min()), 0), min(int(math.ceil(ys.max())) + 1, big_h)
        if x0 >= x1 or y0 >= y1:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
        e0 = (xs[1] - xs[0]) * (gy - ys[0]) - (ys[1] - ys[0]) * (gx - xs[0])
        e1 = (xs[2] - xs[1]) * (gy - ys[1]) - (ys[2] - ys[1]) * (gx - xs[1])
        e2 = (xs[0] - xs[2]) * (gy - ys[2]) - (ys[0] - ys[2]) * (gx - xs[2])
        hit = ((e0 >= 0) & (e1 >= 0) & (e2 >= 0)) | ((e0 <= 0) & (e1 <= 0) & (e2 <= 0))
        grid[y0:y1, x0:x1] |= hit
    mask = grid.reshape(height, SUPERSAMPLE, width, SUPERSAMPLE).mean(axis=(1, 3)).astype(np.float32)
    return dilate(mask, bold * scale_y) if bold * scale_y > 0.4 else mask


def place(img: Pixels, rect: Rect, layer: Pixels) -> None:
    x, y, w, h = rect
    img[y:y + h, x:x + w] = layer


def emblem_texture(size: int = 256) -> Pixels:
    img = blank(size, size)
    x, y = coords(size, size)
    half = size / 2
    ux, uy = (x - half) / half, -(y - half) / half
    paint(img, np.ones_like(x), (0.05, 0.035, 0.12))
    top = EMBLEM_PEAK_TOP / 2.0
    peak = [(-0.62, -0.42), (-top, 0.4), (top, 0.4), (0.62, -0.42)]
    paint(img, coverage(sd_polygon(ux, uy, peak) * half), (1.0, 0.45, 0.04))
    return img


def erode(mask: Field, radius: int) -> Field:
    height, width = mask.shape
    padded = np.pad(mask, radius)
    out = mask.copy()
    for dy in range(-radius, radius + 1):
        for dx in range(-radius, radius + 1):
            if dx * dx + dy * dy <= radius * radius + 0.25:
                out = np.minimum(out, padded[radius + dy:radius + dy + height, radius + dx:radius + dx + width])
    return out


def stroke_pixels(mask: Field) -> int:
    solid = (mask > 0.5).astype(np.float32)
    rows, cols = np.nonzero(solid)
    solid = solid[rows.min():rows.max() + 1, cols.min():cols.max() + 1]
    total = float(solid.sum())
    low, high = 0, STROKE_SEARCH
    while low < high:
        mid = (low + high + 1) // 2
        kept = float(np.minimum(dilate(erode(solid, mid), float(mid)), solid).sum())
        if kept / total >= STROKE_KEEP:
            low = mid
        else:
            high = mid - 1
    return 2 * low + 1


def lettering(text: str, width: int, height: int, top: Color, bottom: Color, bold: float, spacing: float, shear: float = 0.0, pad_y: float = 0.1, fill: bool = True) -> tuple[Pixels, Field]:
    img = blank(width, height)
    mask = text_mask(text, width, height, pad_x=4, pad_y=height * pad_y, bold=bold, spacing=spacing, shear=shear, fill=fill)
    _, y = coords(width, height)
    t = (y / height)[..., None]
    paint(img, mask, np.array(top, dtype=np.float32) * (1 - t) + np.array(bottom, dtype=np.float32) * t)
    bleed(img, bottom)
    return img, mask


def atlas_texture() -> tuple[Pixels, dict[str, float]]:
    img = blank(ATLAS_SIZE, ATLAS_SIZE)
    silver = (0.93, 0.94, 0.96)
    steel = (0.72, 0.74, 0.8)
    word, word_mask = lettering("KALDERA", 1024, 128, silver, steel, WORDMARK_BOLD, 0.5, fill=False, pad_y=0.12)
    model, model_mask = lettering("GT-5", 512, 128, silver, steel, MODEL_BOLD, 0.3, shear=0.2, pad_y=0.12, fill=False)
    place(img, ATLAS["wordmark"], word)
    place(img, ATLAS["model"], model)
    strokes = {"wordmarkStroke": stroke_pixels(word_mask) * WORDMARK_WIDTH / 1024, "modelStroke": stroke_pixels(model_mask) * MODEL_WIDTH / 512}
    return img, strokes


def state_script(x: Field, y: Field) -> Field:
    ox, oy = PLATE_SCRIPT_ORIGIN
    local_x, local_y = (x - ox) / PLATE_SCRIPT_SCALE, (y - oy) / PLATE_SCRIPT_SCALE
    distance = np.full(x.shape, 1e3, dtype=np.float32)
    for radius, path in PLATE_STATE_PATHS:
        start = np.asarray(path[0])
        for i in range(1, len(path), 3):
            first, second, end = (np.asarray(point) for point in path[i:i + 3])
            last = start
            for step in range(1, 9):
                t = step / 8.0
                u = 1.0 - t
                point = start * u ** 3 + 3 * first * u ** 2 * t + 3 * second * u * t ** 2 + end * t ** 3
                join = sd_segment(local_x, local_y, (float(last[0]), float(last[1])), (float(point[0]), float(point[1])), radius)
                distance = np.minimum(distance, join)
                last = point
            start = end
    return coverage(distance * PLATE_SCRIPT_SCALE)


def registration_tab(img: Pixels, x: Field, y: Field, left: int, label: str, paper: Color, ink: Color) -> None:
    top, width, height = 83, 121, 74
    cx, cy = left + width / 2, top + height / 2
    backing = sd_box(x, y, cx - 2, cy + 3, width / 2, height / 2, 4)
    paint(img, coverage(backing), (0.72, 0.72, 0.66))
    paint(img, coverage(sd_box(x, y, cx, cy, width / 2, height / 2, 4)), paper)
    paint(img, coverage(sd_box(x, y, cx, top + 9, width / 2 - 6, 1.5, 1)), ink, alpha=0.46)
    area = img[top + 15:top + 65, left + 8:left + width - 8]
    mask = text_mask(label, area.shape[1], area.shape[0], pad_y=7, bold=0.04, spacing=0.08)
    paint(area, mask, ink)


def plate_textures() -> tuple[Pixels, Pixels, Pixels, float]:
    width, height = PLATE_PIXELS
    img = blank(width, height)
    x, y = coords(width, height)
    rim = sd_box(x, y, width / 2, height / 2, width / 2 - 20, height / 2 - 20, 24)
    enamel = 1.0 - 0.045 * smooth(height * 0.62, height, y) * (0.5 + 0.5 * np.sin(x * 0.012 + y * 0.02) ** 2)
    paint(img, np.ones_like(x), enamel[..., None] * PLATE_REFLECTIVE_WHITE)
    paint(img, coverage(np.abs(rim - 2) - 1.5), (0.67, 0.68, 0.66), alpha=0.43)
    paint(img, state_script(x, y), PLATE_RED)
    lx, ly, lw, lh = PLATE_NUMBER_AREA
    letters = text_mask(PLATE_TEXT, lw, lh, pad_x=4, pad_y=12, bold=PLATE_BOLD, spacing=0.27, fill=True)
    paint(img[ly:ly + lh, lx:lx + lw], letters, PLATE_BLUE)
    relief = 1.8 * np.exp(-(rim / 6.0) ** 2)
    relief[ly:ly + lh, lx:lx + lw] += 2.3 * letters
    for side in (-1, 1):
        cx = (0.5 + side * PLATE_MOUNT_X / PLATE_SIZE[0]) * width
        for mount_height, half_width in ((PLATE_MOUNT_Z, 32.0), (-PLATE_MOUNT_Z, 20.0)):
            cy = (0.5 - mount_height / PLATE_SIZE[1]) * height
            well = sd_box(x, y, cx, cy, half_width, 7.5, 7.5)
            paint(img, coverage(well), (0.31, 0.32, 0.33), alpha=0.66)
            relief -= 1.9 * (1.0 - smooth(-3.5, 0.5, well))
    rear = img.copy()
    registration_tab(rear, x, y, 72, "DEC", (0.84, 0.846, 0.817), (0.11, 0.14, 0.2))
    registration_tab(rear, x, y, 831, "27", (0.835, 0.446, 0.473), (0.18, 0.071, 0.13))
    return img, rear, height_normal(relief), stroke_pixels(letters) * PLATE_SIZE[0] / width


def tail_lens_textures() -> tuple[Pixels, Pixels, Pixels]:
    width, height = TAIL_LENS_SIZE
    x, y = coords(width, height)
    u, v = x / width, y / height
    chamber = (u * TAIL_LENS_CELLS) % 1.0
    bulb = np.exp(-(((chamber - 0.49) / 0.25) ** 2 + ((v - 0.48) / 0.38) ** 2))
    edge = smooth(0.004, 0.093, np.minimum(u * 1.8, (1.0 - u) * 1.8))
    edge *= smooth(0.02, 0.24, np.minimum(v, 1.0 - v))
    flutes = np.cos(math.tau * u * TAIL_LENS_FLUTES)
    rows = np.cos(math.tau * v * TAIL_LENS_ROWS)
    spreading = edge * (0.26 + 0.54 * bulb + 0.045 * flutes)
    dye = 0.43 + edge * (0.36 + 0.07 * flutes + 0.035 * rows)
    colour, glow = blank(width, height), blank(width, height)
    paint(colour, np.ones_like(dye), dye[..., None] * (0.62, 0.074, 0.069))
    paint(glow, np.ones_like(spreading), spreading[..., None] * (1.0, 0.13, 0.075))
    relief = edge * (0.32 * flutes + 0.22 * rows)
    return colour, glow, height_normal(relief)


def rear_insert_textures() -> dict[str, Pixels]:
    width, height = REAR_INSERT_SIZE
    x, y = coords(width, height)
    u, v = x / width, y / height
    edge = smooth(0.01, 0.18, np.minimum(u, 1.0 - u)) * smooth(0.01, 0.21, np.minimum(v, 1.0 - v))
    amber_flute = np.cos(math.tau * u * AMBER_FLUTES)
    amber_step = np.cos(math.tau * v * AMBER_ROWS)
    amber_relief = 0.62 * amber_flute + 0.21 * amber_step
    amber_dye = 0.43 + edge * (0.30 + 0.115 * amber_flute + 0.065 * amber_step)
    clear_x = np.cos(math.tau * u * REVERSE_COLUMNS)
    clear_y = np.cos(math.tau * v * REVERSE_ROWS)
    radius = np.hypot((u - 0.5) * 1.15, (v - 0.51) * 0.8)
    fresnel = np.cos(math.tau * radius * REVERSE_FRESNEL_RINGS)
    clear_relief = 0.38 * (clear_x + clear_y) + 0.19 * fresnel
    silver = 0.47 + edge * (0.28 + 0.075 * clear_relief + 0.032 * fresnel)
    spread = edge * (0.64 + 0.26 * np.exp(-8.5 * radius * radius) + 0.065 * clear_relief)
    amber, reverse, reverse_glow = (blank(width, height) for _ in range(3))
    opaque = np.ones_like(edge)
    paint(amber, opaque, amber_dye[..., None] * AMBER_POLYCARBONATE)
    paint(reverse, opaque, silver[..., None] * CLEAR_POLYCARBONATE)
    paint(reverse_glow, opaque, np.repeat(spread[..., None], 3, axis=-1))
    return {
        "rear_amber": amber, "rear_amber_normal": height_normal(edge * amber_relief),
        "rear_reverse": reverse, "rear_reverse_normal": height_normal(edge * clear_relief), "rear_reverse_glow": reverse_glow,
    }


def carbon_textures() -> tuple[Pixels, Pixels]:
    size = CARBON_TEXTURE_SIZE
    x, y = coords(size, size)
    u, v = x / size * CARBON_TOWS, y / size * CARBON_TOWS
    warp = ((np.floor(u) - np.floor(v)) % 4.0) < 2.0
    across = np.where(warp, u, v)
    along = np.where(warp, v, u)
    crest = np.sin(math.pi * (across % 1.0))
    fibres = np.cos(math.tau * across * 4.0)
    interlace = np.cos(math.pi * along)
    height = crest * (0.34 + 0.075 * interlace) + 0.023 * fibres
    tone = 0.13 + 0.066 * crest + 0.013 * fibres + 0.028 * warp
    colour = blank(size, size)
    paint(colour, np.ones_like(tone), tone[..., None] * CARBON_COOL_TINT)
    return colour, height_normal(height)


def cargo_carpet_texture() -> Pixels:
    width = CARGO_TEXTURE_SIZE
    x, y = coords(width, width)
    weave = 0.026 * np.cos(math.tau * x / 4.0) * np.cos(math.tau * y / 4.0)
    fibres = np.random.default_rng(24).random(x.shape, dtype=np.float32) * 0.06
    carpet = blank(width, width)
    paint(carpet, np.ones_like(x), (0.33 + weave + fibres)[..., None] * (1.02, 1.0, 0.97))
    return carpet


def head_lens_texture() -> Pixels:
    width, height = HEAD_LENS_SIZE
    x, y = coords(width, height)
    vertical = (x / width * HEAD_LENS_FLUTES) % 1.0
    horizontal = (y / height * HEAD_LENS_ROWS) % 1.0
    glass = 0.48 + 0.29 * np.sin(math.pi * vertical) ** 2 + 0.07 * np.sin(math.pi * horizontal)
    hot_spot = np.exp(-(((x - width * 0.51) / (width * 0.29)) ** 2 + ((y - height * 0.47) / (height * 0.38)) ** 2))
    frame = smooth(0.0, 7.0, -sd_box(x, y, width / 2, height / 2, width / 2 - 6, height / 2 - 5, 10))
    beam = (glass + hot_spot * 0.14) * (0.32 + 0.68 * frame)
    img = blank(width, height)
    paint(img, np.ones_like(beam), beam[..., None] * (1.0, 0.976, 0.925))
    return img


def tyre_textures() -> tuple[Pixels, Pixels]:
    width, height = TYRE_TEXTURE_SIZE
    x, y = coords(width, height)
    t = x / width
    v = 1.0 - y / height
    lo, hi = TYRE_TREAD_BAND
    shoulder = np.clip((v - lo) / (hi - lo) * 2.0 - 1.0, -1.0, 1.0)
    phase = t * TYRE_TREAD_PITCHES + 0.14 * np.sin(math.tau * t * 7.0)
    zigzag = np.abs(shoulder) * 0.82 + 0.18 * shoulder * shoulder
    route = (phase + zigzag) % 1.0 - 0.5
    channels = (1.0 - smooth(0.05, 0.22, np.abs(route))) * smooth(lo - 0.01, lo + 0.01, v) * (1.0 - smooth(hi - 0.01, hi + 0.01, v))
    rings = np.exp(-((v - 0.76) / 0.008) ** 2) + np.exp(-((v - 0.952) / 0.008) ** 2)
    label_w, label_h = TYRE_LABEL_SIZE
    letters = text_mask(TYRE_LABEL, label_w, label_h, pad_x=10, pad_y=5, bold=0.07, spacing=0.22, fill=False, squeeze=0.86)
    markings = np.zeros_like(x)
    label_left = (width - label_w) // 2
    markings[TYRE_LABEL_TOP:TYRE_LABEL_TOP + label_h, label_left:label_left + label_w] = letters
    mark_w, mark_h = TYRE_SIZE_MARK_SIZE
    mark = text_mask(TYRE_SIZE_MARK, mark_w, mark_h, pad_x=6, pad_y=5, bold=0.05, spacing=0.28)
    mark_layer = np.zeros_like(x)
    mark_left = (width - mark_w) // 2
    mark_layer[TYRE_SIZE_MARK_TOP:TYRE_SIZE_MARK_TOP + mark_h, mark_left:mark_left + mark_w] = mark[::-1, ::-1]
    markings += np.roll(mark_layer, width // 2, axis=1) * 0.74
    rubber_grain = 0.004 * np.cos(math.tau * 131.0 * t + 0.43 * y) * np.sin(1.8 * y)
    rubber = 0.148 - channels * 0.066 + markings * 0.076 + rings * 0.017 + rubber_grain
    diffuse = blank(width, height)
    paint(diffuse, np.ones_like(x), rubber[..., None] * (0.96, 0.98, 1.01))
    relief = -channels * 2.1 + markings * 0.34 + rings * 0.19
    return diffuse, height_normal(relief)


def height_normal(relief: Field) -> Pixels:
    du = (np.roll(relief, -1, axis=1) - np.roll(relief, 1, axis=1)) * 0.5
    dv = np.gradient(relief, axis=0)
    vector = np.stack((-du, dv, np.ones_like(relief)), axis=-1)
    vector /= np.linalg.norm(vector, axis=-1, keepdims=True)
    image = blank(relief.shape[1], relief.shape[0])
    paint(image, np.ones_like(relief), vector * 0.5 + 0.5)
    return image


def rotor_textures() -> tuple[Pixels, Pixels]:
    width, height = ROTOR_TEXTURE_SIZE
    x, y = coords(width, height)
    angular = x / width
    lo, hi = ROTOR_BAND
    radius = np.clip((1.0 - y / height - lo) / (hi - lo), 0.0, 1.0)
    phase = (angular * ROTOR_SLOT_COUNT + radius * 0.36) % 1.0 - 0.5
    cut = np.hypot(phase / 0.083, (radius - 0.69) / 0.26)
    slots = 1.0 - smooth(0.60, 1.10, cut)
    inner_phase = (angular * ROTOR_SLOT_COUNT - 0.33) % 1.0 - 0.5
    bores = 1.0 - smooth(0.66, 1.0, np.hypot(inner_phase / 0.095, (radius - 0.29) / 0.075))
    machining = np.cos(radius * math.tau * 19.0) * 0.012 + np.cos(radius * math.tau * 43.0) * 0.008
    sweep = 0.40 + 0.11 * smooth(0.12, 0.75, radius)
    steel = (sweep + machining) * (1.0 - 0.77 * np.maximum(slots, bores))
    diffuse = blank(width, height)
    paint(diffuse, np.ones_like(steel), steel[..., None] * (0.97, 1.0, 1.02))
    return diffuse, height_normal(-np.maximum(slots, bores) * 1.6 + machining * 3.0)


def build_textures(directory: Path) -> tuple[dict[str, Path], dict[str, float]]:
    directory.mkdir(parents=True, exist_ok=True)
    atlas, strokes = atlas_texture()
    front, rear, plate_normal, plate_stroke = plate_textures()
    tail_lens, tail_glow, tail_normal = tail_lens_textures()
    carbon, carbon_normal = carbon_textures()
    rubber, rubber_normal = tyre_textures()
    rotor, rotor_normal = rotor_textures()
    files = {
        "emblem": emblem_texture(), "decals": atlas, "plate_front": front, "plate_rear": rear, "plate_normal": plate_normal,
        "tail_lens": tail_lens, "tail_glow": tail_glow, "tail_normal": tail_normal,
        "cargo_carpet": cargo_carpet_texture(), "carbon": carbon, "carbon_normal": carbon_normal,
        **rear_insert_textures(),
        "head_lens": head_lens_texture(), "tyre_rubber": rubber, "tyre_normal": rubber_normal,
        "rotor_steel": rotor, "rotor_normal": rotor_normal,
    }
    out: dict[str, Path] = {}
    for name, pixels in files.items():
        out[name] = directory / f"{name}.png"
        write_png(out[name], pixels)
    return out, {**strokes, "plateTextStroke": plate_stroke}
