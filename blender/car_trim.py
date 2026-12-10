import math
from itertools import pairwise

import bmesh
import bpy
from mathutils import Vector

from car_body import cut_away
from car_lights import FRONT_PLATE, PLATE_BORDER, UP
from car_materials import Mats
from car_parts import empty, hull, slab
from car_shape import ARCH_RADIUS, COWL, FRONT_AXLE, NOSE, REAR_AXLE, ROCKER, SHOULDER, TAIL, TOP, WHEEL_RADIUS, WIDTH, at, lin
from car_surface import Frame, Surface, frame_on, object_from, prism, project, revolve, rounded_rect, strip

RUB_Z = 0.39
RUB_WIDTH = 0.042
RUB_HEIGHT = 0.013
RUB_ARCH_GAP = 0.06
RUB_SAMPLES = 44
RUB_DOOR_SAMPLES = 24
NOSE_CENTRE = 1.44
TAIL_CENTRE = -1.32
ARCH_REACH_AT_RUB = math.sqrt(max(0.01, ARCH_RADIUS ** 2 - (RUB_Z - WHEEL_RADIUS) ** 2))
DOOR_CENTER = (0.14, 0.535)
DOOR_SIZE = (1.35, 0.625, 0.054)
DOOR_SHEAR = 0.075
DOOR_LINE_WIDTH = 0.013
DOOR_SEAM_OFFSET = 0.004
DOOR_SEAM_STEP = 0.018
DRIVER_DOOR_RUB_SPAN = (0.809, -0.561)
DRIVER_DOOR_BELT_REAR = -0.561
HOOD_LINE_X = 0.72
HOOD_LINE_SPAN = (COWL + 0.04, 1.88)
HOOD_LINE_WIDTH = 0.012
HANDLE_U = -0.34
HANDLE_Z = 0.775
HANDLE_APERTURE = (0.163, 0.052, 0.019)
HANDLE_GRIP = (0.111, 0.023, 0.01)
HANDLE_DEPTH = 0.025
HANDLE_BEZEL = ((0.190, 0.079, 0.026, -0.004), (0.180, 0.069, 0.024, 0.005), (0.155, 0.048, 0.017, 0.001), (0.147, 0.041, 0.016, -0.021))
HANDLE_LEVER = ((-0.009, 0.006, -0.014), (-0.009, 0.006, -0.007), (-0.009, 0.01, 0.001))
HANDLE_LOCK_OFFSET = (-0.119, -0.002)
HANDLE_LOCK_DIAMETER = 0.027
HANDLE_LOCK_SLOT = (0.014, 0.012, 0.004)
BELT_SPAN = (COWL - 0.03, -1.36)
BELT_DROP = 0.014
BELT_WIDTH = 0.014
EXHAUST_X = 0.48
EXHAUST_Z = 0.225
EXHAUST_TIP = -2.24
EXHAUST_LENGTH = 0.28
EXHAUST_RADIUS = 0.05
EXHAUST_WALL = 0.013
EXHAUST_SECTIONS = 32
EXHAUST_ROLL = 0.006
EXHAUST_SOOT_DEPTH = 0.055
FLAP = (-1.66, 0.8, 0.15, 0.11)
FLAP_SEAM_WIDTH = 0.012
FLAP_THUMB_RECESS = (0.032, 0.027, 0.008)
SPLITTER_OUT = 0.04
SPLITTER_THICK = 0.02
COOLER_FIN_WIDTH = 0.844
COOLER_FIN_HEIGHT = 0.014
COOLER_FIN_Z = (0.222, 0.243, 0.264, 0.285, 0.306, 0.327)
COOLER_DEPTH = 0.115
COOLER_FIN_FORWARD = 0.035
GRILLE_BLADE_THICKNESS = 0.014
SKIRT_OUT = 0.022
SKIRT_THICK = 0.022
DIFFUSER_STRAKES = (-0.28, -0.1, 0.1, 0.28)
DIFFUSER_FIN_THICK = 0.016
WING_X = 0.78
WING_STRUT_X = 0.44
WING_U_FRONT = TAIL + 0.26
WING_CHORD = 0.235
WING_LIFT = 0.13
WING_THICK = 0.026
CARBON_TILE_METRES = 0.056
WING_STRUT_THICK = 0.062
WING_STRUT_RADIUS = 0.012
WING_PROFILE = ((0.0, 0.32), (0.08, 0.03), (0.34, 0.0), (0.91, 0.42), (1.0, 0.62), (0.89, 0.87), (0.37, 1.0), (0.09, 0.77))
HOOD_VENT_X = 0.32
HOOD_VENT_U = 1.15
HOOD_VENT_APERTURE = (0.228, 0.138, 0.022)
HOOD_VENT_DEPTH = 0.034
HOOD_VENT_BEZEL = ((0.266, 0.174, 0.027, -0.006), (0.259, 0.169, 0.023, 0.004), (0.218, 0.128, 0.019, 0.001), (0.207, 0.119, 0.017, -0.027))
HOOD_CUT_ABOVE = 0.055
LOUVRE_CENTRES = (-0.038, -0.001, 0.036)
LOUVRE_WIDTH = 0.197
LOUVRE_DEPTH = 0.017
LOUVRE_THICKNESS = 0.013


def contour(s: Surface, centre_u: float, z: float, start: float, end: float, count: int) -> list[Vector]:
    out: list[Vector] = []
    for k in range(count):
        angle = start + (end - start) * k / (count - 1)
        dx, du = math.sin(angle), math.cos(angle)
        origin = Vector(at(3.0 * dx, centre_u + 3.0 * du, z))
        hit = s.cast(origin, Vector(at(-dx, -du, 0.0)))
        if hit is not None:
            out.append(hit[0])
    return out


def end_angle(centre_u: float, edge_u: float, x: float) -> float:
    return math.atan2(x, edge_u - centre_u)


def rubbing_strips(s: Surface, m: Mats, driver_parts: list[bpy.types.Object]) -> list[bpy.types.Object]:
    parts: list[bpy.types.Object] = []
    half = lin(WIDTH, 0.0)
    front_edge = FRONT_AXLE + ARCH_REACH_AT_RUB + RUB_ARCH_GAP
    rear_edge = REAR_AXLE - ARCH_REACH_AT_RUB - RUB_ARCH_GAP
    nose_side = end_angle(NOSE_CENTRE, front_edge, half)
    plate_gap = math.atan2(FRONT_PLATE[2] / 2.0 + PLATE_BORDER + 0.015, NOSE - NOSE_CENTRE)
    for start, end in ((-nose_side, -plate_gap), (plate_gap, nose_side)):
        pts = contour(s, NOSE_CENTRE, RUB_Z, start, end, RUB_SAMPLES // 2)
        if len(pts) > 3:
            parts.append(strip(s, "RubStrip", [m.trim], pts, RUB_WIDTH, height=RUB_HEIGHT, offset=0.0))
    tail_side = end_angle(TAIL_CENTRE, rear_edge, half)
    pts = contour(s, TAIL_CENTRE, RUB_Z, tail_side, math.tau - tail_side, RUB_SAMPLES)
    if len(pts) > 3:
        parts.append(strip(s, "RubStrip", [m.trim], pts, RUB_WIDTH, height=RUB_HEIGHT, offset=0.0))
    door = (FRONT_AXLE - ARCH_REACH_AT_RUB - RUB_ARCH_GAP, REAR_AXLE + ARCH_REACH_AT_RUB + RUB_ARCH_GAP)
    for side in (-1.0, 1.0):
        front, rear = DRIVER_DOOR_RUB_SPAN
        spans = [(door[0], door[1], parts)] if side < 0.0 else [
            (door[0], front, parts), (front, rear, driver_parts), (rear, door[1], parts),
        ]
        for from_u, to_u, destination in spans:
            line = [Vector(at(side * 3.0, from_u + (to_u - from_u) * k / (RUB_DOOR_SAMPLES - 1), RUB_Z)) for k in range(RUB_DOOR_SAMPLES)]
            projected = project(s, line, (-side, 0.0, 0.0))
            if len(projected) > 3:
                destination.append(strip(s, "RubStrip", [m.trim], projected, RUB_WIDTH, height=RUB_HEIGHT, offset=0.0))
    return parts


def passenger_door_line(s: Surface, m: Mats) -> list[bpy.types.Object]:
    outline = rounded_rect(*DOOR_SIZE, steps=6)
    outline_points = [Vector(at(-3.0, DOOR_CENTER[0] + u + DOOR_SHEAR * z, DOOR_CENTER[1] + z)) for u, z in outline]
    sampled: list[Vector] = []
    for a, b in pairwise([*outline_points, outline_points[0]]):
        steps = max(1, math.ceil((a - b).length / DOOR_SEAM_STEP))
        sampled.extend(a.lerp(b, k / steps) for k in range(steps))
    projected = project(s, sampled, (1.0, 0.0, 0.0))
    if len(projected) <= 3:
        return []
    return [strip(s, "DoorLine", [m.panel_gap], projected, DOOR_LINE_WIDTH, offset=DOOR_SEAM_OFFSET, closed=True)]


def recessed_bezel(body: bpy.types.Object, frame: Frame, name: str, m: Mats, aperture: tuple[float, float, float], depth: float, sections: tuple[tuple[float, float, float, float], ...]) -> bpy.types.Object:
    opening = [frame.pt(x, y, HOOD_CUT_ABOVE) for x, y in rounded_rect(*aperture)]
    cut_away(body, slab(f"{name}Cut", m.trim, opening, -frame.n * (HOOD_CUT_ABOVE + depth)), m.trim)
    bm = bmesh.new()
    rings = [
        [bm.verts.new(frame.pt(x, y, offset)) for x, y in rounded_rect(width, length, corner)]
        for width, length, corner, offset in sections
    ]
    rings.append(rings[0])
    for outside, inside in pairwise(rings):
        for i in range(len(outside)):
            j = (i + 1) % len(outside)
            bm.faces.new((outside[i], outside[j], inside[j], inside[i])).smooth = True
    return object_from(bm, name, [m.trim])


def door_handles(s: Surface, body: bpy.types.Object, m: Mats, driver_parts: list[bpy.types.Object]) -> list[bpy.types.Object]:
    parts: list[bpy.types.Object] = []
    for side in (-1.0, 1.0):
        destination = driver_parts if side > 0.0 else parts
        point = at(side * 3.0, HANDLE_U, HANDLE_Z)
        frame = frame_on(s, point, (-side, 0.0, 0.0), UP)
        if frame is None:
            raise RuntimeError("Could not fit the door handle")
        destination.append(recessed_bezel(body, frame, "HandleBezel", m, HANDLE_APERTURE, HANDLE_DEPTH, HANDLE_BEZEL))
        lever_points = [
            frame.pt(x + side * shift, y + rise, h + x * side * 0.08)
            for shift, rise, h in HANDLE_LEVER
            for x, y in rounded_rect(*HANDLE_GRIP)
        ]
        destination.append(hull("FlushHandleLever", lever_points, m.disc, angle=math.radians(48)))
        if side < 0.0:
            x, y = HANDLE_LOCK_OFFSET
            lock = Frame(frame.pt(x, y, 0.0), frame.n, frame.b)
            radius = HANDLE_LOCK_DIAMETER * 0.5
            path = [(radius, -0.004), (radius, 0.003), (radius * 0.77, 0.006), (0.0, 0.006)]
            parts.append(revolve(lock, "DoorLock", [m.disc], path, 16, 0))
            parts.append(prism(lock, "DoorLockSlot", [m.trim], rounded_rect(*HANDLE_LOCK_SLOT), 0.004, 0.0065, 0, 0))
    return parts


def hood_lines(s: Surface, m: Mats) -> list[bpy.types.Object]:
    parts: list[bpy.types.Object] = []
    u0, u1 = HOOD_LINE_SPAN
    for side in (-1.0, 1.0):
        pts = project(s, [Vector(at(side * HOOD_LINE_X, u0 + (u1 - u0) * k / 15, 3.0)) for k in range(16)], (0.0, 0.0, -1.0))
        if len(pts) > 3:
            parts.append(strip(s, "HoodLine", [m.panel_gap], pts, HOOD_LINE_WIDTH, offset=0.0014))
    return parts


def hood_vents(s: Surface, body: bpy.types.Object, m: Mats) -> list[bpy.types.Object]:
    parts: list[bpy.types.Object] = []
    for side in (-1.0, 1.0):
        frame = frame_on(s, at(side * HOOD_VENT_X, HOOD_VENT_U, 3.0), (0.0, 0.0, -1.0), (0.0, -1.0, 0.0))
        if frame is None:
            raise RuntimeError("Could not fit the hood vent")
        parts.append(recessed_bezel(body, frame, "HoodVentBezel", m, HOOD_VENT_APERTURE, HOOD_VENT_DEPTH, HOOD_VENT_BEZEL))
        for centre in LOUVRE_CENTRES:
            blade = [
                frame.pt(x, y + centre, bottom + top * LOUVRE_THICKNESS)
                for y, bottom in ((-LOUVRE_DEPTH / 2, -0.026), (LOUVRE_DEPTH / 2, -0.013))
                for x in (-LOUVRE_WIDTH / 2, LOUVRE_WIDTH / 2)
                for top in (0, 1)
            ]
            parts.append(hull("HoodLouvre", blade, m.trim, bevel=0.002))
    return parts


def belt_mouldings(s: Surface, m: Mats, driver_parts: list[bpy.types.Object]) -> list[bpy.types.Object]:
    parts: list[bpy.types.Object] = []
    u0, u1 = BELT_SPAN
    for side in (-1.0, 1.0):
        spans = [(u0, u1, parts)] if side < 0.0 else [
            (u0, DRIVER_DOOR_BELT_REAR, driver_parts), (DRIVER_DOOR_BELT_REAR, u1, parts),
        ]
        for from_u, to_u, destination in spans:
            line = [Vector(at(side * 3.0, u, lin(SHOULDER, u) - BELT_DROP)) for u in (from_u + (to_u - from_u) * k / 23 for k in range(24))]
            projected = project(s, line, (-side, 0.0, 0.0))
            if len(projected) > 3:
                destination.append(strip(s, "BeltMoulding", [m.accent], projected, BELT_WIDTH, offset=0.0022))
    return parts


def front_splitter(m: Mats) -> list[bpy.types.Object]:
    z_bot = 0.152
    z_top = z_bot + SPLITTER_THICK
    pts = [
        at(-0.62, NOSE + SPLITTER_OUT, z_bot),
        at(0.62, NOSE + SPLITTER_OUT, z_bot),
        at(-0.6, NOSE + SPLITTER_OUT - 0.012, z_top),
        at(0.6, NOSE + SPLITTER_OUT - 0.012, z_top),
        at(-0.82, 2.04, z_bot),
        at(0.82, 2.04, z_bot),
        at(-0.8, 2.04, z_top),
        at(0.8, 2.04, z_top),
        at(-0.86, 1.84, z_bot),
        at(0.86, 1.84, z_bot),
        at(-0.84, 1.84, z_top + 0.01),
        at(0.84, 1.84, z_top + 0.01),
    ]
    return [hull("FrontSplitter", pts, m.trim, angle=math.radians(30))]


def intercooler(m: Mats) -> list[bpy.types.Object]:
    core_u = NOSE - COOLER_DEPTH
    core = hull(
        "Intercooler",
        [
            at(-0.44, core_u, 0.215), at(0.44, core_u, 0.215),
            at(-0.44, core_u, 0.33), at(0.44, core_u, 0.33),
            at(-0.44, core_u - 0.05, 0.215), at(0.44, core_u - 0.05, 0.215),
            at(-0.44, core_u - 0.05, 0.33), at(0.44, core_u - 0.05, 0.33),
        ],
        m.trim,
    )
    parts = [core]
    for height in COOLER_FIN_Z:
        frame = Frame(at(0.0, core_u + COOLER_FIN_FORWARD, height), (0.0, -1.0, 0.0), UP)
        parts.append(prism(frame, "CoolerFin", [m.disc], rounded_rect(COOLER_FIN_WIDTH, COOLER_FIN_HEIGHT, 0.004), -0.046, 0.002, 0, 0, inset=0.02))
    for centre, width in ((-0.28, 0.24), (0.28, 0.24)):
        grille = Frame(at(centre, NOSE - 0.079, 0.455), (0.0, -1.0, 0.0), UP)
        parts.append(prism(grille, "GrilleRib", [m.trim], rounded_rect(width, GRILLE_BLADE_THICKNESS, 0.004), -0.026, 0.005, 0, 0))
    return parts


def side_skirts(m: Mats) -> list[bpy.types.Object]:
    parts: list[bpy.types.Object] = []
    u_front = FRONT_AXLE - ARCH_RADIUS - 0.05
    u_rear = REAR_AXLE + ARCH_RADIUS + 0.05
    z_bot = 0.135
    z_top = z_bot + SKIRT_THICK
    for side in (-1.0, 1.0):
        inner = lin(WIDTH, 0.0) - 0.08
        outer = lin(WIDTH, 0.0) + SKIRT_OUT
        pts = [
            at(side * inner, u_front, z_bot), at(side * outer, u_front, z_bot),
            at(side * inner, u_front, z_top + 0.03), at(side * (outer - 0.01), u_front, z_top),
            at(side * inner, u_rear, z_bot), at(side * outer, u_rear, z_bot),
            at(side * inner, u_rear, z_top + 0.03), at(side * (outer - 0.01), u_rear, z_top),
        ]
        parts.append(hull("SideSkirt", pts, m.trim, angle=math.radians(30)))
    return parts


def rear_diffuser(m: Mats) -> list[bpy.types.Object]:
    parts: list[bpy.types.Object] = []
    tray = hull(
        "DiffuserTray",
        [
            at(-0.64, TAIL + 0.01, 0.195), at(0.64, TAIL + 0.01, 0.195),
            at(-0.66, TAIL + 0.02, 0.315), at(0.66, TAIL + 0.02, 0.315),
            at(-0.6, TAIL + 0.24, 0.15), at(0.6, TAIL + 0.24, 0.15),
            at(-0.6, TAIL + 0.24, 0.27), at(0.6, TAIL + 0.24, 0.27),
        ],
        m.trim,
    )
    parts.append(tray)
    half_t = DIFFUSER_FIN_THICK / 2.0
    for fx in DIFFUSER_STRAKES:
        fin = hull(
            "DiffuserFin",
            [
                at(fx - half_t, TAIL - 0.02, 0.19), at(fx + half_t, TAIL - 0.02, 0.19),
                at(fx - half_t, TAIL + 0.01, 0.295), at(fx + half_t, TAIL + 0.01, 0.295),
                at(fx - half_t, TAIL + 0.22, 0.15), at(fx + half_t, TAIL + 0.22, 0.15),
                at(fx - half_t, TAIL + 0.22, 0.25), at(fx + half_t, TAIL + 0.22, 0.25),
            ],
            m.trim,
        )
        parts.append(fin)
    return parts


def exhausts(m: Mats) -> list[bpy.types.Object]:
    parts: list[bpy.types.Object] = []
    inner = EXHAUST_RADIUS - EXHAUST_WALL
    profile = [
        (EXHAUST_RADIUS, -EXHAUST_LENGTH),
        (EXHAUST_RADIUS, -EXHAUST_ROLL),
        (EXHAUST_RADIUS - EXHAUST_ROLL, 0.0),
        (inner + EXHAUST_ROLL / 2, 0.0),
        (inner, -EXHAUST_ROLL),
    ]
    core = [(inner, -EXHAUST_ROLL), (inner, -EXHAUST_SOOT_DEPTH), (0.0, -EXHAUST_SOOT_DEPTH)]
    for side, label in ((-1.0, "ExhaustL"), (1.0, "ExhaustR")):
        tip = at(side * EXHAUST_X, EXHAUST_TIP, EXHAUST_Z)
        frame = Frame(tip, (0.0, 1.0, 0.0), UP)
        parts.append(revolve(frame, "Exhaust", [m.chrome], profile, EXHAUST_SECTIONS, 0))
        parts.append(revolve(frame, "ExhaustCore", [m.trim], core, EXHAUST_SECTIONS, 0))
        empty(label, tip)
    return parts


def fuel_flap(s: Surface, m: Mats) -> list[bpy.types.Object]:
    u, z, width, height = FLAP
    frame = frame_on(s, at(3.0, u, z), (-1.0, 0.0, 0.0), UP)
    if frame is None:
        return []
    ring = [frame.pt(a, b, 0.0) for a, b in rounded_rect(width, height, 0.018, steps=4)]
    grip = Frame(frame.pt(0.038, 0.0), frame.n, frame.b)
    return [
        strip(s, "FlapSeam", [m.panel_gap], ring, FLAP_SEAM_WIDTH, offset=0.0014, closed=True),
        prism(grip, "FuelDoorRelease", [m.panel_gap], rounded_rect(*FLAP_THUMB_RECESS), -0.007, 0.002, 0, 0, inset=0.17),
    ]


def gt_wing(m: Mats) -> list[bpy.types.Object]:
    deck_z = lin(TOP, WING_U_FRONT)
    blade_z = deck_z + WING_LIFT
    blade_pts = [
        at(WING_X * span, WING_U_FRONT - WING_CHORD * (start + (1.0 - 2.0 * start) * u), blade_z + WING_THICK * (z * scale + lift))
        for span, start, scale, lift in ((-1.0, 0.22, 0.63, 0.26), (-0.88, 0.035, 0.95, 0.12), (0.0, 0.0, 1.0, 0.0), (0.88, 0.035, 0.95, 0.12), (1.0, 0.22, 0.63, 0.26))
        for u, z in WING_PROFILE
    ]
    blade = hull("WingBlade", blade_pts, m.carbon_spoiler, angle=math.radians(50))
    uv = blade.data.uv_layers.new(name="UVMap")
    for loop in blade.data.loops:
        point = blade.data.vertices[loop.vertex_index].co
        uv.data[loop.index].uv = (point.x / CARBON_TILE_METRES, point.y / CARBON_TILE_METRES)
    parts = [blade]
    half_s = WING_STRUT_THICK / 2.0
    for side in (-1.0, 1.0):
        sx = side * WING_STRUT_X
        strut_pts = [
            at(sx + x, WING_U_FRONT - u + shift, z)
            for shift, z, scale in ((0.018, deck_z - 0.05, 1.0), (-0.025, blade_z + 0.008, 0.72))
            for x, u in rounded_rect(2.0 * half_s * scale, WING_CHORD * 0.54 * scale, WING_STRUT_RADIUS)
        ]
        parts.append(hull("WingStrut", strut_pts, m.paint, angle=math.radians(42)))
    return parts


def trim_features() -> list[tuple[str, float]]:
    return [
        ("accentBelt", BELT_WIDTH),
        ("rubStrip", min(RUB_WIDTH, RUB_HEIGHT)),
        ("doorLine", DOOR_LINE_WIDTH),
        ("hoodLine", HOOD_LINE_WIDTH),
        ("doorHandle", HANDLE_GRIP[1]),
        ("doorLock", HANDLE_LOCK_DIAMETER),
        ("hoodLouvre", min(LOUVRE_THICKNESS, LOUVRE_DEPTH)),
        ("coolerFin", COOLER_FIN_HEIGHT),
        ("grilleRib", GRILLE_BLADE_THICKNESS),
        ("exhaustWall", EXHAUST_WALL),
        ("fuelFlapSeam", FLAP_SEAM_WIDTH),
        ("splitter", SPLITTER_THICK),
        ("sideSkirt", SKIRT_THICK),
        ("diffuserFin", DIFFUSER_FIN_THICK),
        ("wingBlade", WING_THICK),
        ("wingStrut", WING_STRUT_THICK),
    ]


def trim(s: Surface, body: bpy.types.Object, m: Mats, driver_parts: list[bpy.types.Object]) -> list[bpy.types.Object]:
    return (
        rubbing_strips(s, m, driver_parts)
        + passenger_door_line(s, m)
        + door_handles(s, body, m, driver_parts)
        + hood_lines(s, m)
        + hood_vents(s, body, m)
        + belt_mouldings(s, m, driver_parts)
        + front_splitter(m)
        + intercooler(m)
        + side_skirts(m)
        + rear_diffuser(m)
        + exhausts(m)
        + fuel_flap(s, m)
    )
