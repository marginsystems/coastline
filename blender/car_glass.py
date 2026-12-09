import math

import bmesh
import bpy
from mathutils import Vector

from car_body import cut_away
from car_materials import Mats
from car_parts import hull, slab
from car_shape import COWL, DECK, EDGE, HEADER, ROOF_END, SHOULDER, TOP, at, crown, lin, section
from car_surface import Frame, Surface, Vec3, frame_on, patch, prism, revolve, rounded_rect, strip

WindowSpan = tuple[tuple[float, float], tuple[float, float]]
WindowEdges = tuple[list[Vector], list[Vector]]

DOOR_GLASS: WindowSpan = ((HEADER + 0.03, COWL - 0.06), (-0.52, -0.52))
QUARTER_GLASS: WindowSpan = ((-0.62, -0.62), (ROOF_END + 0.02, -1.34))
SIDE_GLASS_SAMPLES = 21
SIDE_GLASS_ROWS = 9
SCREEN_SAMPLES = 25
SCREEN_ROWS = 14
SIDE_GLASS_TOP_INSET = 0.035
SIDE_GLASS_BELT_LIFT = 0.024
SCREEN_BASE = COWL - 0.035
SCREEN_HEADER = HEADER + 0.035
SCREEN_INSET = 0.073
SCREEN_FRAME = 0.035
HATCH_TOP = ROOF_END - 0.035
HATCH_BOTTOM = DECK + 0.06
HATCH_HALF = (0.53, 0.6)
HATCH_FRAME = 0.035
GLASS_LIFT = 0.007
FRAME_LIFT = 0.005
SIDE_FRAME = (0.036, 0.027)
SCREEN_CUT_DEPTH = 2.26
SIDE_CUT_DEPTH = 2.75
CUT_OVERLAP = 0.004
WIPER_WIDTH = 0.016
WIPER_HEIGHT = 0.014
WIPER_ROOT = (0.5, COWL + 0.06)
WIPER_TIP = (0.0, COWL - 0.03)
WIPER_PIVOT_DIAMETER = 0.039
WIPER_STEPS = 16
MIRROR_U = COWL - 0.08
MIRROR_STALK = (0.085, 0.09, 0.045)
MIRROR_OFFSET = 0.066
MIRROR_LIFT = 0.065
MIRROR_EDGE = 0.012
MIRROR_GLASS = (0.147, 0.065, 0.023)
MIRROR_SECTIONS = (
    (-0.119, 0.071, 0.041, 0.011),
    (-0.077, 0.149, 0.078, 0.019),
    (-0.026, 0.179, 0.096, 0.027),
    (0.0, 0.176, 0.09, 0.026),
)


def across(u: float, half: float, z: float, count: int) -> list[Vector]:
    return [Vector(at(half * (2.0 * k / (count - 1) - 1.0), u, z)) for k in range(count)]


def side_edges(span: WindowSpan, side: float) -> WindowEdges:
    (top_front, bottom_front), (top_rear, bottom_rear) = span
    bottom: list[Vector] = []
    top: list[Vector] = []
    for k in range(SIDE_GLASS_SAMPLES):
        t = k / (SIDE_GLASS_SAMPLES - 1)
        ub = bottom_front + (bottom_rear - bottom_front) * t
        ut = top_front + (top_rear - top_front) * t
        bottom.append(Vector(at(side * 3.0, ub, lin(SHOULDER, ub) + SIDE_GLASS_BELT_LIFT)))
        top.append(Vector(at(side * 3.0, ut, lin(TOP, ut) - crown(ut) - SIDE_GLASS_TOP_INSET)))
    return bottom, top


def outline(edges: WindowEdges, rows: int) -> list[Vector]:
    bottom, top = edges
    right = [bottom[-1].lerp(top[-1], i / rows) for i in range(1, rows)]
    left = [top[0].lerp(bottom[0], i / rows) for i in range(1, rows)]
    return [*bottom, *right, *reversed(top), *left]


def inset(edges: WindowEdges, along: float, across_offset: float) -> WindowEdges:
    bottom, top = edges
    bottom_dir = (bottom[-1] - bottom[0]).normalized()
    top_dir = (top[-1] - top[0]).normalized()
    inner_bottom: list[Vector] = []
    inner_top: list[Vector] = []
    for i, (a, b) in enumerate(zip(bottom, top)):
        shift = along * (1.0 - 2.0 * i / (len(bottom) - 1))
        rise = (b - a).normalized()
        inner_bottom.append(a + bottom_dir * shift + rise * across_offset)
        inner_top.append(b + top_dir * shift - rise * across_offset)
    return inner_bottom, inner_top


def panel(s: Surface, body: bpy.types.Object, m: Mats, cut: bpy.types.Material, name: str, edges: WindowEdges, ray: Vec3, rows: int, depth: float, rim: tuple[float, float]) -> list[bpy.types.Object]:
    inside = inset(edges, *rim)
    overlap = inset(edges, rim[0] - CUT_OVERLAP, rim[1] - CUT_OVERLAP)
    opening = outline(inside, rows)
    outer = outline(edges, rows)
    cut_away(body, slab(f"{name}Cut", cut, opening, Vector(ray) * depth), cut)
    seal = patch(s, f"{name}Seal", [m.trim], [*outer, outer[0]], [*opening, opening[0]], ray, rows=2, offset=FRAME_LIFT)
    pane = patch(s, name, [m.glass], *overlap, ray, rows=rows, offset=GLASS_LIFT)
    if seal is None or pane is None:
        raise RuntimeError(f"Could not build {name}")
    return [seal, pane]


def screen_edges(u_bottom: float, u_top: float, half_bottom: float, half_top: float) -> WindowEdges:
    return across(u_bottom, half_bottom, 3.0, SCREEN_SAMPLES), across(u_top, half_top, 3.0, SCREEN_SAMPLES)


def remove_aperture_faces(body: bpy.types.Object, cut: bpy.types.Material) -> None:
    index = body.data.materials.find(cut.name)
    bm = bmesh.new()
    bm.from_mesh(body.data)
    removed = [face for face in bm.faces if face.material_index == index]
    if not removed:
        bm.free()
        raise RuntimeError("The cabin windows did not cut the body")
    bmesh.ops.delete(bm, geom=removed, context="FACES")
    bm.to_mesh(body.data)
    bm.free()
    bpy.data.materials.remove(cut)


TANDEM_WIPER_PIVOT_SHIFTS = (-0.56, 0.0)


def wipers(s: Surface, m: Mats) -> list[bpy.types.Object]:
    parts: list[bpy.types.Object] = []
    for pivot_shift in TANDEM_WIPER_PIVOT_SHIFTS:
        pts: list[Vector] = []
        for k in range(14):
            t = k / 13
            x = pivot_shift + WIPER_ROOT[0] + (WIPER_TIP[0] - WIPER_ROOT[0]) * t
            u = WIPER_ROOT[1] + (WIPER_TIP[1] - WIPER_ROOT[1]) * t
            hit = s.cast((x, -u, 3.0), (0.0, 0.0, -1.0))
            if hit is not None:
                pts.append(Vector(hit[0]))
        if len(pts) > 3:
            parts.append(strip(s, "WiperBlade", [m.trim], pts, WIPER_WIDTH, height=WIPER_HEIGHT, offset=0.006))
            frame = frame_on(s, (pivot_shift + WIPER_ROOT[0], -WIPER_ROOT[1], 3.0), (0.0, 0.0, -1.0), (0.0, -1.0, 0.0))
            if frame is not None:
                r = WIPER_PIVOT_DIAMETER / 2
                parts.append(revolve(frame, "WiperPivot", [m.trim], [(r, -0.009), (r, 0.011), (r * 0.77, 0.018), (0.0, 0.018)], WIPER_STEPS, 0))
    return parts


def mirror(side: float, m: Mats) -> list[bpy.types.Object]:
    sx, sz = section(MIRROR_U)[3]
    frame = Frame(at(side * (sx + MIRROR_OFFSET), MIRROR_U - 0.045, sz + MIRROR_LIFT), (side * 0.23, 1.0, 0.08), (0.0, 0.0, 1.0))
    housing_points = [frame.pt(x, z, depth) for depth, width, height, radius in MIRROR_SECTIONS for x, z in rounded_rect(width, height, radius)]
    housing = hull("Mirror", housing_points, m.paint, angle=math.radians(46))
    length, width, rise = MIRROR_STALK
    mount = Frame(at(side * sx, MIRROR_U, sz - 0.022), (side * 0.19, 0.0, 1.0), (0.0, -1.0, 0.0))
    stalk_points = [
        mount.pt(x + side * shift, y, h)
        for h, shift, scale in ((-rise, -0.023, 1.0), (rise, 0.028, 0.64))
        for x, y in rounded_rect(length * scale, width * scale, MIRROR_EDGE)
    ]
    stalk = hull("MirrorStalk", stalk_points, m.trim, angle=math.radians(42))
    glass_w, glass_h, radius = MIRROR_GLASS
    rim = rounded_rect(glass_w + MIRROR_EDGE, glass_h + MIRROR_EDGE, radius)
    bezel = prism(frame, "MirrorBezel", [m.trim], rim, -0.005, 0.004, 0, 0)
    glass = prism(frame, "MirrorGlass", [m.chrome], rounded_rect(glass_w, glass_h, radius), 0.0, 0.005, 0, 0)
    return [housing, stalk, bezel, glass]


def glass_features() -> list[tuple[str, float]]:
    return [
        ("wiperBlade", min(WIPER_WIDTH, WIPER_HEIGHT)),
        ("wiperPivot", WIPER_PIVOT_DIAMETER),
        ("mirrorStalk", min(MIRROR_STALK)),
        ("windscreenFrame", SCREEN_FRAME),
        ("hatchFrame", HATCH_FRAME),
        ("sideWindowSeal", min(SIDE_FRAME)),
        ("bPillar", abs(DOOR_GLASS[1][0] - QUARTER_GLASS[0][0])),
    ]


def glass(s: Surface, body: bpy.types.Object, m: Mats) -> list[bpy.types.Object]:
    cut = bpy.data.materials.new("CabinCut")
    parts = wipers(s, m)
    for side in (-1.0, 1.0):
        for name, span in (("DoorGlass", DOOR_GLASS), ("QuarterGlass", QUARTER_GLASS)):
            parts += panel(s, body, m, cut, name, side_edges(span, side), (-side, 0.0, 0.0), SIDE_GLASS_ROWS, SIDE_CUT_DEPTH, SIDE_FRAME)
    windscreen = screen_edges(SCREEN_BASE, SCREEN_HEADER, lin(EDGE, SCREEN_BASE) - SCREEN_INSET, lin(EDGE, SCREEN_HEADER) - SCREEN_INSET)
    parts += panel(s, body, m, cut, "Windscreen", windscreen, (0.0, 0.0, -1.0), SCREEN_ROWS, SCREEN_CUT_DEPTH, (SCREEN_FRAME, SCREEN_FRAME))
    remove_aperture_faces(body, cut)
    return parts


def mirrors(m: Mats) -> list[bpy.types.Object]:
    return mirror(-1.0, m) + mirror(1.0, m)
