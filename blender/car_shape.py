import math

Curve = list[tuple[float, float]]
Point = tuple[float, float]
Vec3 = tuple[float, float, float]

NOSE = 2.22
TAIL = -2.18
COWL = 0.58
HEADER = -0.04
ROOF_END = -0.82
DECK = -1.78

TOP: Curve = [
    (TAIL, 0.905), (-2.14, 0.916), (-2.04, 0.918), (-1.9, 0.915), (DECK, 0.918),
    (-1.32, 1.075), (ROOF_END, 1.215), (-0.46, 1.246), (-0.2, 1.245), (HEADER, 1.224),
    (0.28, 1.045), (COWL, 0.855), (0.82, 0.828), (1.38, 0.768), (1.88, 0.688),
    (2.08, 0.635), (NOSE, 0.555),
]
EDGE: Curve = [
    (TAIL, 0.72), (DECK, 0.745), (-1.32, 0.665), (ROOF_END, 0.575), (HEADER, 0.57),
    (COWL, 0.72), (0.82, 0.755), (1.62, 0.75), (2.02, 0.705), (NOSE, 0.64),
]
CROWN_CURVE: Curve = [
    (TAIL, 0.022), (DECK, 0.026), (ROOF_END, 0.042), (HEADER, 0.042), (COWL, 0.032), (NOSE, 0.028),
]
SHOULDER: Curve = [
    (TAIL, 0.885), (-2.04, 0.892), (DECK, 0.896), (-1.22, 0.905), (-0.75, 0.878),
    (COWL, 0.842), (0.85, 0.822), (1.38, 0.762), (1.88, 0.68), (2.08, 0.625), (NOSE, 0.545),
]
TUMBLE: Curve = [
    (TAIL, 0.072), (DECK, 0.078), (-1.18, 0.095), (0.0, 0.088), (1.32, 0.082), (NOSE, 0.068),
]
WIDTH: Curve = [
    (TAIL, 0.832), (-2.06, 0.893), (-1.75, 0.935), (-1.22, 0.945), (-0.72, 0.912),
    (-0.15, 0.892), (0.65, 0.896), (1.32, 0.922), (1.78, 0.898), (2.06, 0.852), (NOSE, 0.775),
]
CREASE: Curve = [
    (TAIL, 0.715), (-1.22, 0.73), (-0.2, 0.695), (0.95, 0.678), (1.68, 0.645), (2.04, 0.57), (NOSE, 0.49),
]
ROCKER: Curve = [
    (TAIL, 0.255), (-1.96, 0.218), (-1.68, 0.195), (1.72, 0.195), (2.02, 0.21), (NOSE, 0.225),
]
FLOOR: Curve = [
    (TAIL, 0.205), (-1.96, 0.165), (-1.72, 0.132), (1.82, 0.132), (NOSE, 0.168),
]

STATIONS = [
    TAIL, -2.14, -2.08, -2.0, -1.9, DECK, -1.62, -1.46, -1.32, -1.16, -0.98,
    ROOF_END, -0.64, -0.46, -0.24, HEADER, 0.12, 0.28, 0.44, COWL, 0.78,
    0.96, 1.14, 1.32, 1.5, 1.68, 1.84, 1.98, 2.08, 2.16, NOSE,
]
TOP_RING = (0, 1, 2)
RING_CREASES: dict[float, tuple[tuple[int, ...], float]] = {
    DECK: (TOP_RING, 0.75),
    ROOF_END: (TOP_RING, 0.65),
    HEADER: (TOP_RING, 0.65),
    COWL: (TOP_RING, 0.8),
}
LENGTH_CREASES = {2: 0.42, 3: 0.38, 4: 0.34, 5: 0.55, 6: 0.85}
CAP_CREASE = 0.33
FRONT_LEAN = (-0.08, -0.075, -0.065, -0.045, 0.0, 0.025, -0.035, -0.055, -0.055)
REAR_LEAN = (0.065, 0.065, 0.055, 0.03, -0.025, -0.02, 0.055, 0.075, 0.075)
CAP_COLUMNS = 8

PAINT, GLASS, TRIM, HEAD, TAIL_LAMP = 0, 1, 2, 3, 4
SEGMENT_MATERIALS = (PAINT, PAINT, PAINT, PAINT, PAINT, TRIM, TRIM, TRIM)
FRONT_CAP = (PAINT, PAINT, PAINT, PAINT, PAINT, TRIM, TRIM, TRIM)
REAR_CAP = (PAINT, PAINT, PAINT, PAINT, PAINT, TRIM, TRIM, TRIM)

SILL_INSET = 0.057
FLOOR_INSET = 0.22

WHEEL_RADIUS = 0.325
FRONT_AXLE = 1.32
REAR_AXLE = -1.18
TYRE_HALF_FRONT = 0.112
TYRE_HALF_REAR = 0.128
FLARE_OUT = 0.024
WHEEL_PROUD = 0.002
ARCH_SIDES = 28
ARCH_CLEARANCE = 0.022
ARCH_RADIUS = (WHEEL_RADIUS + ARCH_CLEARANCE) / math.cos(math.pi / ARCH_SIDES)
ARCH_INNER_FRONT = 0.55
ARCH_INNER_REAR = 0.52


def lin(curve: Curve, u: float) -> float:
    if u <= curve[0][0]:
        return curve[0][1]
    for (u0, v0), (u1, v1) in zip(curve, curve[1:]):
        if u <= u1:
            return v0 + (v1 - v0) * (u - u0) / (u1 - u0)
    return curve[-1][1]


def crown(u: float) -> float:
    return lin(CROWN_CURVE, u)


def section(u: float) -> list[Point]:
    zc, zs, xe, ws, z0 = lin(TOP, u), lin(SHOULDER, u), lin(EDGE, u), lin(WIDTH, u), lin(FLOOR, u)
    c = crown(u)
    xs = ws - lin(TUMBLE, u)
    floor_edge = ws - FLOOR_INSET
    return [
        (0.0, zc),
        (0.5 * xe, zc - 0.28 * c),
        (xe, zc - c),
        (xs, zs),
        (ws, lin(CREASE, u)),
        (ws - SILL_INSET, lin(ROCKER, u)),
        (floor_edge, z0),
        (0.5 * floor_edge, z0 - 0.008),
        (0.0, z0 - 0.008),
    ]


def tyre_half(axle: float) -> float:
    return TYRE_HALF_FRONT if axle > 0.0 else TYRE_HALF_REAR


def wheel_x(axle: float) -> float:
    return lin(WIDTH, axle) + FLARE_OUT + WHEEL_PROUD - tyre_half(axle)


def at(x: float, u: float, z: float) -> Vec3:
    return (x, -u, z)
