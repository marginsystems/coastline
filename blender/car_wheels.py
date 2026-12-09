import math

import bmesh
import bpy

import car_textures
from car_materials import Mats
from car_parts import join
from car_shape import WHEEL_RADIUS, Point, at, tyre_half, wheel_x
from car_surface import Frame, object_from, prism, revolve, rounded_rect, smooth_by_angle

RIM_RADIUS = 0.228
BEAD_RADIUS = 0.214
LIP_INNER = 0.21
LIP_SETBACK = 0.005
LIP_DEPTH = 0.032
BARREL_WALL = 0.014
SPOKE_COUNT = 8
SPOKE_WIDTH_INNER = 0.034
SPOKE_WIDTH_OUTER = 0.043
SPOKE_DEPTH = 0.03
SPOKE_FACE_SETBACK = 0.03
SPOKE_CONCAVE_DROP = 0.036
SPOKE_INNER_RADIUS = 0.091
SPOKE_OUTER_RADIUS = 0.208
SPOKE_EDGE_RADIUS = 0.006
SPOKE_SWEEP = 0.018
HUB_RADIUS = 0.099
CAP_RADIUS = 0.048
CAP_RISE = 0.014
CAP_BADGE_HEIGHT = 0.056
LUG_COUNT = 5
LUG_CIRCLE = 0.067
LUG_RADIUS = 0.009
LUG_RISE = 0.012
DISC_INNER = 0.072
DISC_OUTER = 0.184
DISC_THICKNESS = 0.018
DISC_DEPTH = 0.112
ROTOR_HAT_RADIUS = 0.107
ROTOR_HAT_DEPTH = 0.014
BACKING_DEPTH = 0.21
CALIPER_INNER = 0.122
CALIPER_OUTER = 0.194
CALIPER_WIDTH = 0.043
CALIPER_DEPTH = 0.145
CALIPER_START = 140.0
CALIPER_SWEEP = 62.0
VALVE_ANGLE = math.radians(301.0)
VALVE_DIAMETER = 0.018
VALVE_LENGTH = 0.034
VALVE_ROOT_RADIUS = 0.211
VALVE_CHANNEL = 0.16
TYRE_STEPS = 64
TYRE_GROOVE_RADIUS_REDUCTION = 0.003
TYRE_GROOVE_CENTRES = (-0.052, 0.0, 0.052)
TYRE_GROOVE_HALF_WIDTH = 0.01
SHOULDER_INSET = 0.024
BULGE = 0.006
SIDEWALL_POINTS = 7


def tyre_profile(half: float) -> list[Point]:
    r = WHEEL_RADIUS
    outer = [
        (half - SHOULDER_INSET, r),
        (half - 0.008, r - 0.007),
        (half + BULGE * 0.7, r - 0.028),
        (half + BULGE, r - 0.052),
        (half + BULGE * 0.4, RIM_RADIUS + 0.024),
        (half - 0.005, RIM_RADIUS + 0.002),
        (half - 0.008, BEAD_RADIUS),
    ]
    inner = [(-x, rr) for x, rr in reversed(outer)]
    channels = [
        (centre + offset * TYRE_GROOVE_HALF_WIDTH, r - depth * TYRE_GROOVE_RADIUS_REDUCTION)
        for centre in TYRE_GROOVE_CENTRES
        for offset, depth in ((-1.0, 0.0), (-0.6, 1.0), (0.6, 1.0), (1.0, 0.0))
    ]
    return inner + channels + outer


def tyre_uv(profile: list[Point]) -> list[Point]:
    def band(value: float, bounds: Point) -> float:
        return bounds[0] + value * (bounds[1] - bounds[0])

    coords: list[Point] = []
    last = len(profile) - 1
    inner_x = profile[SIDEWALL_POINTS - 1][0]
    outer_x = profile[-SIDEWALL_POINTS][0]
    for k, (a, b) in enumerate(zip(profile, profile[1:] + profile[:1])):
        if k < SIDEWALL_POINTS - 1 or last - SIDEWALL_POINTS < k < last:
            limits = car_textures.TYRE_INNER_BAND if k < SIDEWALL_POINTS - 1 else car_textures.TYRE_OUTER_BAND
            coords.append((band((a[1] - BEAD_RADIUS) / (WHEEL_RADIUS - BEAD_RADIUS), limits), band((b[1] - BEAD_RADIUS) / (WHEEL_RADIUS - BEAD_RADIUS), limits)))
        elif k < last:
            coords.append((band((a[0] - inner_x) / (outer_x - inner_x), car_textures.TYRE_TREAD_BAND), band((b[0] - inner_x) / (outer_x - inner_x), car_textures.TYRE_TREAD_BAND)))
        else:
            coords.append((car_textures.TYRE_INNER_BAND[0], car_textures.TYRE_INNER_BAND[0]))
    return coords


def lathe(bm: bmesh.types.BMesh, profile: list[Point], side: float, mat: int, steps: int = 48, start: float = 0.0, sweep: float = math.tau, closed: bool = False, uv: list[Point] | None = None) -> None:
    full = abs(sweep - math.tau) < 1e-6
    count = steps if full else steps + 1
    rings = [[bm.verts.new((side * x, r * math.cos(start + sweep * k / steps), r * math.sin(start + sweep * k / steps))) for x, r in profile] for k in range(count)]
    n = len(profile)
    layer = (bm.loops.layers.uv.get("UVMap") or bm.loops.layers.uv.new("UVMap")) if uv is not None else None
    for k in range(steps):
        a, b = rings[k], rings[(k + 1) % count]
        u0, u1 = k / steps, (k + 1) / steps
        if side > 0.0:
            u0, u1 = 1.0 - u0, 1.0 - u1
        for j in range(n if closed else n - 1):
            j2 = (j + 1) % n
            face = bm.faces.new((a[j], a[j2], b[j2], b[j]))
            face.material_index = mat
            face.smooth = True
            if uv is not None and layer is not None:
                v0, v1 = uv[j]
                for loop, coordinate in zip(face.loops, ((u0, v0), (u0, v1), (u1, v1), (u1, v0))):
                    loop[layer].uv = coordinate
    if closed and not full:
        bm.faces.new(rings[0]).material_index = mat
        bm.faces.new(list(reversed(rings[-1]))).material_index = mat


def spoke(bm: bmesh.types.BMesh, angle: float, side: float, inner_front: float, outer_front: float, mat: int) -> None:
    c, s = math.cos(angle), math.sin(angle)
    rings: list[list[bmesh.types.BMVert]] = []
    for advance, arch, sweep in ((0.0, 0.0, 0.0), (0.43, 0.53, 0.3), (1.0, 1.0, 1.0)):
        radius = SPOKE_INNER_RADIUS + advance * (SPOKE_OUTER_RADIUS - SPOKE_INNER_RADIUS)
        width = SPOKE_WIDTH_INNER + advance * (SPOKE_WIDTH_OUTER - SPOKE_WIDTH_INNER)
        centre = inner_front + arch * (outer_front - inner_front) - SPOKE_DEPTH / 2
        outline = rounded_rect(SPOKE_DEPTH, width, SPOKE_EDGE_RADIUS, steps=2)
        rings.append([
            bm.verts.new((side * (centre + x), radius * c - (t + sweep * SPOKE_SWEEP) * s, radius * s + (t + sweep * SPOKE_SWEEP) * c))
            for x, t in outline
        ])
    for inner, outer in zip(rings, rings[1:]):
        for i in range(len(inner)):
            j = (i + 1) % len(inner)
            bm.faces.new((inner[i], inner[j], outer[j], outer[i])).material_index = mat
    for end in (rings[0], rings[-1]):
        bm.faces.new(end).material_index = mat


def wheel_planes(half: float) -> dict[str, float]:
    lip = half - LIP_SETBACK
    outer_front = lip - SPOKE_FACE_SETBACK
    hub_front = outer_front - SPOKE_CONCAVE_DROP
    hub_back = hub_front - SPOKE_DEPTH
    return {
        "lip": lip,
        "outer_front": outer_front,
        "hub_front": hub_front,
        "hub_back": hub_back,
        "disc": half - DISC_DEPTH,
        "backing": half - BACKING_DEPTH,
        "caliper": half - CALIPER_DEPTH,
    }


def wheel_features() -> list[tuple[str, float]]:
    return [
        ("wheelSpoke", SPOKE_WIDTH_INNER),
        ("wheelSpokeDepth", SPOKE_DEPTH),
        ("wheelSpokeGap", 0.5 * (2.0 * math.pi * SPOKE_INNER_RADIUS / SPOKE_COUNT - SPOKE_WIDTH_INNER)),
        ("accentRimLip", RIM_RADIUS - LIP_INNER),
        ("wheelHubCap", CAP_RADIUS * 2.0),
        ("wheelLug", LUG_RADIUS * 2.0),
        ("brakeDisc", DISC_THICKNESS),
        ("brakeCaliper", CALIPER_OUTER - CALIPER_INNER),
        ("rimValve", VALVE_DIAMETER),
        ("tyreSidewall", RIM_RADIUS - BEAD_RADIUS),
        ("tyreGroove", TYRE_GROOVE_HALF_WIDTH * 1.2),
    ]


def rotor(bm: bmesh.types.BMesh, side: float, disc: float) -> None:
    face = disc + DISC_THICKNESS
    lo, hi = car_textures.ROTOR_BAND
    surface = [(disc, DISC_INNER), (disc, DISC_OUTER), (face, DISC_OUTER), (face, DISC_INNER)]
    lathe(bm, surface, side, 5, steps=TYRE_STEPS, closed=True, uv=[(lo, hi), (hi, hi), (hi, lo), (lo, lo)])
    hat = [(face, DISC_INNER), (face, ROTOR_HAT_RADIUS), (face + ROTOR_HAT_DEPTH, ROTOR_HAT_RADIUS - 0.01), (face + ROTOR_HAT_DEPTH, DISC_INNER)]
    lathe(bm, hat, side, 3, steps=32, closed=True)


def rim_valve(side: float, lip: float, m: Mats) -> list[bpy.types.Object]:
    c, s = math.cos(VALVE_ANGLE), math.sin(VALVE_ANGLE)
    frame = Frame((side * (lip - LIP_DEPTH), c * VALVE_ROOT_RADIUS, s * VALVE_ROOT_RADIUS), (side * VALVE_CHANNEL, -c, -s), (side, 0.0, 0.0))
    radius = VALVE_DIAMETER / 2
    boot = [(radius * 1.28, -0.004), (radius * 1.28, 0.006), (radius * 0.72, 0.012), (radius * 0.72, VALVE_LENGTH - 0.009)]
    cap = [(radius, VALVE_LENGTH - 0.013), (radius, VALVE_LENGTH - 0.003), (radius * 0.87, VALVE_LENGTH), (0.0, VALVE_LENGTH)]
    return [revolve(frame, "ValveStem", [m.trim], boot, 12, 0), revolve(frame, "ValveCap", [m.disc], cap, 12, 0)]


def build_wheel(name: str, side: float, axle: float, m: Mats) -> None:
    half = tyre_half(axle)
    planes = wheel_planes(half)
    static = bmesh.new()
    lathe(static, [(planes["caliper"], CALIPER_INNER), (planes["caliper"], CALIPER_OUTER), (planes["caliper"] + CALIPER_WIDTH, CALIPER_OUTER), (planes["caliper"] + CALIPER_WIDTH, CALIPER_INNER)], side, 0, steps=12, start=math.radians(CALIPER_START), sweep=math.radians(CALIPER_SWEEP), closed=True)
    pivot = object_from(static, name, [m.caliper])
    pivot.location = at(side * wheel_x(axle), axle, WHEEL_RADIUS)
    smooth_by_angle(pivot)

    bm = bmesh.new()
    tyre = tyre_profile(half)
    lathe(bm, tyre, side, 0, steps=TYRE_STEPS, start=-math.pi / 2, closed=True, uv=tyre_uv(tyre))
    lip = planes["lip"]
    outer_front = planes["outer_front"]
    hub_front, hub_back = planes["hub_front"], planes["hub_back"]
    lathe(bm, [(lip - LIP_DEPTH, LIP_INNER), (lip, LIP_INNER), (lip, RIM_RADIUS), (lip - LIP_DEPTH, RIM_RADIUS)], side, 4, steps=TYRE_STEPS, closed=True)
    lathe(bm, [(-half + 0.03, LIP_INNER - BARREL_WALL), (lip - LIP_DEPTH, LIP_INNER - BARREL_WALL), (lip - LIP_DEPTH, LIP_INNER), (-half + 0.03, LIP_INNER)], side, 1, steps=TYRE_STEPS, closed=True)
    lathe(bm, [(hub_back, 0.004), (hub_back, HUB_RADIUS), (hub_front, HUB_RADIUS), (hub_front + CAP_RISE, CAP_RADIUS), (hub_front + CAP_RISE, 0.004)], side, 1, steps=32, closed=True)
    rotor(bm, side, planes["disc"])
    lathe(bm, [(planes["backing"], 0.004), (planes["backing"], LIP_INNER), (planes["backing"] + 0.01, LIP_INNER), (planes["backing"] + 0.01, 0.004)], side, 2, steps=TYRE_STEPS, closed=True)
    for k in range(SPOKE_COUNT):
        spoke(bm, k * math.tau / SPOKE_COUNT, side, hub_front, outer_front, 1)
    spin = object_from(bm, f"{name}_Spin", [m.tyre, m.rim, m.trim, m.disc, m.accent, m.rotor])
    smooth_by_angle(spin)

    cap = Frame((side * (hub_front + CAP_RISE), 0.0, 0.0), (side, 0.0, 0.0), (0.0, 0.0, 1.0))
    k = CAP_BADGE_HEIGHT / 2.0 / car_textures.EMBLEM_EXTENT
    outline = [(a * k, b * k) for a, b in car_textures.emblem_outline(4)]
    badge = prism(cap, "CapBadge", [m.chrome, m.emblem], outline, -0.003, 0.0045, 0, 1, inset=0.05, uv_scale=k)
    lug_profile = [(LUG_RADIUS, 0.0), (LUG_RADIUS, LUG_RISE * 0.72), (LUG_RADIUS * 0.78, LUG_RISE), (0.0, LUG_RISE)]
    lugs = []
    for k in range(LUG_COUNT):
        angle = k * math.tau / LUG_COUNT
        frame = Frame((side * hub_front, LUG_CIRCLE * math.cos(angle), LUG_CIRCLE * math.sin(angle)), (side, 0.0, 0.0), (0.0, 0.0, 1.0))
        lugs.append(revolve(frame, "Lug", [m.disc], lug_profile, 6, 0))
    spin = join([spin, badge, *lugs, *rim_valve(side, lip, m)], f"{name}_Spin")
    spin.parent = pivot
