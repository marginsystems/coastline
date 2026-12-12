import math

import bmesh
import bpy
from mathutils import Matrix, Vector

from car_materials import Mats
from car_parts import bevel_edges, cylinder, hull, join
from car_shape import at
from car_surface import object_from, smooth_by_angle


def box_part(
    name: str,
    centre_u: tuple[float, float, float],
    size: tuple[float, float, float],
    mat: bpy.types.Material,
    rot_x: float = 0.0,
    bevel: float = 0.012,
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    sx, su, sz = size
    for v in bm.verts:
        v.co.x *= sx
        v.co.y *= su
        v.co.z *= sz
    if abs(rot_x) > 1e-5:
        bmesh.ops.rotate(bm, cent=(0.0, 0.0, 0.0), matrix=Matrix.Rotation(rot_x, 3, "X"), verts=bm.verts[:])
    cx, cu, cz = centre_u
    offset = Vector(at(cx, cu, cz))
    for v in bm.verts:
        v.co += offset
    obj = object_from(bm, name, [mat])
    if bevel > 0.0:
        bevel_edges(obj, bevel)
    smooth_by_angle(obj)
    return obj


def sport_seat(side: float, m: Mats) -> list[bpy.types.Object]:
    cx = side * 0.365
    parts: list[bpy.types.Object] = []
    parts.append(box_part("SeatBase", (cx, -0.16, 0.34), (0.44, 0.48, 0.11), m.leather, rot_x=0.10, bevel=0.025))
    for bolster in (-1.0, 1.0):
        parts.append(box_part("SeatThighBolster", (cx + bolster * 0.215, -0.17, 0.39), (0.085, 0.45, 0.11), m.leather, rot_x=0.10, bevel=0.022))
        parts.append(box_part("SeatSideBolster", (cx + bolster * 0.21, -0.45, 0.64), (0.088, 0.14, 0.48), m.leather, rot_x=-0.28, bevel=0.024))
    parts.append(box_part("SeatBack", (cx, -0.46, 0.64), (0.37, 0.11, 0.50), m.leather, rot_x=-0.28, bevel=0.026))
    parts.append(box_part("SeatShoulder", (cx, -0.53, 0.87), (0.39, 0.10, 0.14), m.leather, rot_x=-0.22, bevel=0.024))
    parts.append(box_part("SeatHeadrest", (cx, -0.57, 1.01), (0.22, 0.095, 0.17), m.leather, rot_x=-0.14, bevel=0.028))
    parts.append(box_part("SeatHeadPost", (cx, -0.55, 0.92), (0.12, 0.035, 0.08), m.accent, rot_x=-0.18, bevel=0.004))
    return parts


def steering_wheel(m: Mats) -> list[bpy.types.Object]:
    cx, cu, cz = 0.365, 0.22, 0.745
    tilt = math.radians(21.0)
    centre = Vector(at(cx, cu, cz))
    rot = Matrix.Rotation(tilt, 3, "X")
    parts: list[bpy.types.Object] = []

    bm = bmesh.new()
    major, minor = 0.162, 0.017
    segs_u, segs_v = 28, 10
    rings: list[list[bmesh.types.BMVert]] = []
    for i in range(segs_u):
        a = math.tau * i / segs_u
        ca, sa = math.cos(a), math.sin(a)
        ring: list[bmesh.types.BMVert] = []
        for j in range(segs_v):
            b = math.tau * j / segs_v
            r = major + minor * math.cos(b)
            local = Vector((r * ca, minor * math.sin(b), r * sa))
            ring.append(bm.verts.new(centre + rot @ local))
        rings.append(ring)
    for i in range(segs_u):
        ni = (i + 1) % segs_u
        for j in range(segs_v):
            nj = (j + 1) % segs_v
            f = bm.faces.new((rings[i][j], rings[ni][j], rings[ni][nj], rings[i][nj]))
            f.smooth = True
    parts.append(object_from(bm, "SteeringRim", [m.leather]))

    hub_pos = centre + rot @ Vector((0.0, -0.025, 0.0))
    parts.append(cylinder("SteeringHub", 0.052, 0.055, tuple(hub_pos), m.trim, rotation=(math.pi / 2 + tilt, 0.0, 0.0), vertices=18))
    col_pos = centre + rot @ Vector((0.0, -0.15, 0.0))
    parts.append(cylinder("SteeringColumn", 0.036, 0.24, tuple(col_pos), m.trim, rotation=(math.pi / 2 + tilt, 0.0, 0.0), vertices=14))

    for angle_deg in (195.0, -15.0, -90.0):
        ang = math.radians(angle_deg)
        c, s = math.cos(ang), math.sin(ang)
        pts = [
            centre + rot @ Vector((c * r - s * w, y, s * r + c * w))
            for r in (0.042, 0.154)
            for w in (-0.014, 0.014)
            for y in (-0.012, 0.006)
        ]
        parts.append(hull("SteeringSpoke", pts, m.accent, bevel=0.003))
    return parts


def cabin_interior(m: Mats) -> list[bpy.types.Object]:
    parts: list[bpy.types.Object] = []
    parts.append(box_part("CabinFloor", (0.0, -0.10, 0.225), (1.38, 1.52, 0.04), m.cargo_carpet, bevel=0.006))
    parts.append(box_part("CabinBulkhead", (0.0, -0.84, 0.48), (1.36, 0.08, 0.50), m.trim, bevel=0.012))
    parts.append(box_part("CenterTunnel", (0.0, -0.05, 0.34), (0.24, 1.46, 0.21), m.leather, bevel=0.022))
    parts.append(box_part("CenterArmrest", (0.0, -0.34, 0.475), (0.21, 0.44, 0.08), m.leather, bevel=0.020))
    parts.append(box_part("CenterConsoleTrim", (0.0, 0.24, 0.46), (0.18, 0.34, 0.03), m.accent, bevel=0.005))

    parts.append(cylinder("ShiftStalk", 0.011, 0.14, at(0.0, 0.16, 0.52), m.chrome, rotation=(-0.12, 0.0, 0.0), vertices=12))
    parts.append(cylinder("ShiftKnob", 0.024, 0.044, at(0.0, 0.15, 0.60), m.leather, rotation=(-0.12, 0.0, 0.0), vertices=14))

    parts.append(box_part("DashUpper", (0.0, 0.46, 0.755), (1.38, 0.36, 0.11), m.leather, rot_x=0.06, bevel=0.020))
    parts.append(box_part("DashLower", (0.0, 0.50, 0.57), (1.36, 0.26, 0.25), m.trim, bevel=0.015))
    parts.append(box_part("GaugeBinnacle", (0.365, 0.41, 0.815), (0.42, 0.22, 0.11), m.leather, bevel=0.018))
    parts.append(box_part("GaugeDialFace", (0.365, 0.31, 0.795), (0.35, 0.025, 0.09), m.panel_gap, rot_x=0.18, bevel=0.003))
    parts.append(box_part("CenterStack", (0.0, 0.41, 0.61), (0.25, 0.14, 0.24), m.trim, rot_x=0.20, bevel=0.012))
    parts.append(box_part("MirrorMount", (0.0, 0.08, 1.115), (0.20, 0.035, 0.055), m.trim, bevel=0.008))

    for side in (-1.0, 1.0):
        parts += sport_seat(side, m)
    parts += steering_wheel(m)
    return parts


def driver_door_card(m: Mats) -> list[bpy.types.Object]:
    parts: list[bpy.types.Object] = []
    parts.append(box_part("DoorInnerPanel", (0.778, 0.11, 0.530), (0.032, 1.10, 0.46), m.leather, bevel=0.011))
    parts.append(box_part("DoorUpperBolster", (0.766, 0.11, 0.745), (0.044, 1.10, 0.060), m.trim, bevel=0.013))
    parts.append(box_part("DoorArmrest", (0.738, 0.04, 0.555), (0.068, 0.62, 0.060), m.leather, bevel=0.016))
    parts.append(box_part("DoorPullTrim", (0.750, 0.24, 0.650), (0.030, 0.13, 0.046), m.trim, bevel=0.006))
    parts.append(box_part("DoorReleaseLever", (0.736, 0.24, 0.650), (0.014, 0.088, 0.020), m.accent, bevel=0.003))
    parts.append(box_part("DoorMapPocket", (0.750, 0.02, 0.365), (0.042, 0.52, 0.095), m.trim, bevel=0.009))
    parts.append(cylinder("DoorSpeakerRing", 0.076, 0.018, at(0.762, 0.46, 0.40), m.accent, rotation=(0.0, math.pi / 2, 0.0), vertices=20))
    parts.append(cylinder("DoorSpeakerMesh", 0.062, 0.022, at(0.761, 0.46, 0.40), m.trim, rotation=(0.0, math.pi / 2, 0.0), vertices=18))
    return parts
