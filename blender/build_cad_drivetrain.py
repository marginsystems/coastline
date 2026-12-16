import json
import math
import sys
from pathlib import Path

from build123d import (
    Align,
    Box,
    Compound,
    Cylinder,
    Location,
    Plane,
    Pos,
    Rot,
    Vector,
    export_step,
    export_stl,
)
from bd_warehouse.gear import SpurGear


def tube_between(p1: tuple[float, float, float], p2: tuple[float, float, float], radius: float):
    dx, dy, dz = p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]
    length = math.sqrt(dx * dx + dy * dy + dz * dz)
    if length < 1e-3:
        return None
    plane = Plane(origin=Vector(*p1), z_dir=Vector(dx, dy, dz))
    return Location(plane) * Cylinder(
        radius=radius,
        height=length,
        align=(Align.CENTER, Align.CENTER, Align.MIN),
    )


def build_spaceframe():
    parts = []
    for s in (-1.0, 1.0):
        parts.append(Pos(s * 440, 0, 245) * Box(58, 3420, 76))
        parts.append(Pos(s * 640, 0, 260) * Box(44, 1680, 68))
        t_sill_f = tube_between((s * 640, -820, 260), (s * 440, -1180, 255), 26)
        t_sill_r = tube_between((s * 640, 820, 260), (s * 440, 1180, 255), 26)
        parts.append(Pos(s * 440, -1240, 445) * Cylinder(radius=54, height=330))
        parts.append(Pos(s * 440, 1240, 415) * Cylinder(radius=50, height=270))
        parts.append(Pos(s * 165, 250, 252) * Box(34, 1680, 56))
        t_front = tube_between((s * 440, -1240, 560), (s * 440, -1680, 315), 18)
        t_rear = tube_between((s * 440, 1240, 515), (s * 440, 1680, 315), 18)
        t_brace = tube_between((s * 440, -1240, 580), (s * 440, -760, 540), 15)
        for t in (t_sill_f, t_sill_r, t_front, t_rear, t_brace):
            if t:
                parts.append(t)
    parts.append(Pos(0, -1735, 305) * Box(1140, 68, 86))
    parts.append(Pos(0, 1735, 305) * Box(1120, 64, 84))
    parts.append(Pos(0, -1240, 228) * Box(920, 104, 52))
    parts.append(Pos(0, 1240, 228) * Box(900, 114, 52))
    parts.append(Pos(0, -340, 232) * Box(920, 76, 48))
    parts.append(Pos(0, 460, 232) * Box(920, 72, 48))
    t_tower_bar = tube_between((-440, -1240, 645), (440, -1240, 645), 14)
    t_fire_bar = tube_between((-440, -760, 540), (440, -760, 540), 15)
    t_rear_bar = tube_between((-440, 1240, 535), (440, 1240, 535), 14)
    for t in (t_tower_bar, t_fire_bar, t_rear_bar):
        if t:
            parts.append(t)
    for sy in (-120, 480):
        t1 = tube_between((-420, sy - 240, 235), (420, sy + 240, 235), 14)
        t2 = tube_between((420, sy - 240, 235), (-420, sy + 240, 235), 14)
        if t1:
            parts.append(t1)
        if t2:
            parts.append(t2)
    return Compound(children=parts)


def build_radiator():
    parts = [
        Pos(0, -1635, 395) * Box(640, 44, 270),
        Pos(0, -1635, 542) * Box(670, 62, 34),
        Pos(0, -1635, 248) * Box(670, 62, 34),
    ]
    for x in range(-280, 281, 56):
        parts.append(Pos(x, -1635, 395) * Box(10, 52, 260))
    for s in (-1.0, 1.0):
        parts.append(Pos(s * 335, -1635, 395) * Box(26, 62, 310))
    h1 = tube_between((-260, -1610, 515), (-140, -1380, 515), 22)
    h2 = tube_between((260, -1610, 275), (140, -1380, 310), 22)
    if h1:
        parts.append(h1)
    if h2:
        parts.append(h2)
    return Compound(children=parts)


def build_engine_block():
    parts = [
        Pos(0, -1140, 340) * Box(260, 510, 180),
        Pos(0, -1140, 225) * Box(220, 470, 70),
        Pos(0, -830, 315) * Rot(90, 0, 0) * Cylinder(radius=128, height=110),
        Pos(0, -540, 345) * Box(210, 470, 185),
        Pos(0, -280, 330) * Rot(90, 0, 0) * Cylinder(radius=68, height=120),
    ]
    for ry in (-720, -640, -560, -480, -400):
        parts.append(Pos(0, ry, 345) * Box(232, 18, 204))
    for s in (-1.0, 1.0):
        parts.append(Pos(s * 155, -1140, 455) * Rot(0, s * 42, 0) * Box(150, 490, 130))
        parts.append(Pos(s * 240, -1240, 445) * Rot(0, 90, 0) * Cylinder(radius=56, height=74))
        parts.append(Pos(s * 250, -1170, 445) * Rot(0, 90, 0) * Cylinder(radius=46, height=58))
    belt_l = tube_between((0, -1434, 355), (-175, -1434, 485), 11)
    belt_r = tube_between((0, -1434, 355), (175, -1434, 485), 11)
    belt_t = tube_between((-175, -1434, 485), (175, -1434, 485), 11)
    for b in (belt_l, belt_r, belt_t):
        if b:
            parts.append(b)
    return Compound(children=parts)


def build_valve_covers():
    parts = []
    for s in (-1.0, 1.0):
        parts.append(Pos(s * 205, -1140, 518) * Rot(0, s * 42, 0) * Box(138, 470, 56))
        for iy in (-1310, -1195, -1080, -965):
            parts.append(Pos(s * 224, iy, 540) * Rot(0, s * 42, 0) * Cylinder(radius=18, height=28))
    return Compound(children=parts)


def build_intake_manifold():
    parts = [
        Pos(0, -1145, 588) * Box(190, 440, 58),
        Pos(0, -1375, 582) * Rot(90, 0, 0) * Cylinder(radius=44, height=62),
    ]
    for s in (-1.0, 1.0):
        parts.append(Pos(s * 82, -1145, 594) * Rot(90, 0, 0) * Cylinder(radius=38, height=430))
        for iy in (-1305, -1195, -1085, -975):
            runner = tube_between((s * 76, iy, 582), (s * 162, iy, 502), 18)
            if runner:
                parts.append(runner)
    return Compound(children=parts)


def build_diff_housing():
    parts = [
        Pos(0, 1240, 325) * Box(240, 230, 210),
        Pos(0, 1110, 325) * Rot(90, 0, 0) * Cylinder(radius=54, height=95),
        Pos(0, 1240, 325) * Rot(0, 90, 0) * Cylinder(radius=58, height=290),
    ]
    for fx in (-85, -51, -17, 17, 51, 85):
        parts.append(Pos(fx, 1365, 325) * Box(12, 34, 180))
    return Compound(children=parts)


def build_exhaust():
    parts = []
    for s in (-1.0, 1.0):
        for iy in (-1300, -1190, -1080, -970):
            hdr = tube_between((s * 225, iy, 410), (s * 300, iy + 90, 275), 21)
            if hdr:
                parts.append(hdr)
        segs = [
            ((s * 300, -1210, 275), (s * 300, -860, 260), 28),
            ((s * 300, -860, 260), (s * 265, -400, 215), 28),
            ((s * 265, -400, 215), (s * 265, 920, 215), 28),
            ((s * 265, 920, 215), (s * 390, 1460, 240), 28),
            ((s * 390, 1460, 240), (s * 405, 1840, 245), 30),
        ]
        for p1, p2, r in segs:
            t = tube_between(p1, p2, r)
            if t:
                parts.append(t)
        parts.append(Pos(s * 265, 120, 218) * Rot(90, 0, 0) * Cylinder(radius=52, height=260))
        parts.append(Pos(s * 398, 1620, 250) * Rot(90, 0, 0) * Cylinder(radius=72, height=340))
    return Compound(children=parts)


def build_crank_pulley():
    gear = SpurGear(module=3.2, tooth_count=26, pressure_angle=20.0, thickness=22.0)
    parts = [
        Rot(90, 0, 0) * gear,
        Pos(0, -16, 0) * Rot(90, 0, 0) * Cylinder(radius=62, height=24),
        Pos(0, -30, 0) * Rot(90, 0, 0) * Cylinder(radius=24, height=18),
    ]
    for i in range(6):
        ang = math.radians(i * 60)
        parts.append(Pos(math.cos(ang) * 42, -26, math.sin(ang) * 42) * Rot(90, 0, 0) * Cylinder(radius=7.5, height=22))
    return Compound(children=parts)


def build_alt_pulley():
    gear = SpurGear(module=2.8, tooth_count=18, pressure_angle=20.0, thickness=18.0)
    parts = [
        Rot(90, 0, 0) * gear,
        Pos(0, -14, 0) * Rot(90, 0, 0) * Cylinder(radius=38, height=18),
        Pos(0, -24, 0) * Rot(90, 0, 0) * Cylinder(radius=14, height=14),
    ]
    for i in range(4):
        ang = math.radians(i * 90)
        parts.append(Pos(math.cos(ang) * 24, -22, math.sin(ang) * 24) * Rot(90, 0, 0) * Cylinder(radius=6, height=16))
    return Compound(children=parts)


def build_cooling_fan():
    parts = [Rot(90, 0, 0) * Cylinder(radius=42, height=32)]
    for i in range(7):
        ang = i * (360.0 / 7.0)
        blade = Rot(0, ang, 0) * Pos(92, 0, 0) * Rot(28, 0, 0) * Box(112, 8, 36)
        parts.append(blade)
    ring_outer = Rot(90, 0, 0) * Cylinder(radius=152, height=22)
    ring_inner = Rot(90, 0, 0) * Cylinder(radius=142, height=30)
    parts.append(ring_outer - ring_inner)
    return Compound(children=parts)


def build_flywheel_gear():
    gear = SpurGear(module=4.2, tooth_count=38, pressure_angle=20.0, thickness=24.0)
    parts = [
        Rot(90, 0, 0) * gear,
        Pos(0, 0, 0) * Rot(90, 0, 0) * Cylinder(radius=118, height=18),
    ]
    for i in range(8):
        ang = math.radians(i * 45)
        parts.append(Pos(math.cos(ang) * 86, 0, math.sin(ang) * 86) * Rot(90, 0, 0) * Cylinder(radius=11, height=30))
    return Compound(children=parts)


def build_driveshaft():
    parts = [
        Rot(90, 0, 0) * Cylinder(radius=34, height=1320),
        Pos(0, -640, 0) * Box(78, 56, 30),
        Pos(0, -640, 0) * Box(30, 56, 78),
        Pos(0, 640, 0) * Box(78, 56, 30),
        Pos(0, 640, 0) * Box(30, 56, 78),
    ]
    for i in range(8):
        y = -520 + i * 148
        ang = i * 45
        parts.append(Pos(0, y, 0) * Rot(0, ang, 0) * Box(82, 26, 22))
    return Compound(children=parts)


def build_rear_axle(side: float):
    length = 530.0
    parts = [
        Pos(side * length * 0.5, 0, 0) * Rot(0, 90, 0) * Cylinder(radius=21, height=length),
        Pos(side * 48, 0, 0) * Rot(0, 90, 0) * Cylinder(radius=46, height=64),
        Pos(side * (length - 48), 0, 0) * Rot(0, 90, 0) * Cylinder(radius=44, height=64),
    ]
    for rib in (96, 128, 160, length - 160, length - 128, length - 96):
        parts.append(Pos(side * rib, 0, 0) * Rot(0, 90, 0) * Cylinder(radius=33, height=16))
    for i in range(4):
        ang = i * 90
        parts.append(Pos(side * length * 0.5, 0, 0) * Rot(ang, 0, 0) * Box(32, 54, 14))
    return Compound(children=parts)


def build_suspension_corner(side: float):
    arm_len = 310.0
    parts = []
    lower_f = tube_between((0, -135, -35), (side * arm_len, 0, -45), 14)
    lower_r = tube_between((0, 135, -35), (side * arm_len, 0, -45), 14)
    upper_f = tube_between((side * 25, -105, 115), (side * (arm_len - 25), 0, 105), 12)
    upper_r = tube_between((side * 25, 105, 115), (side * (arm_len - 25), 0, 105), 12)
    knuckle = tube_between((side * arm_len, 0, -55), (side * (arm_len - 25), 0, 115), 24)
    for t in (lower_f, lower_r, upper_f, upper_r, knuckle):
        if t:
            parts.append(t)
    parts.append(Pos(side * (arm_len + 18), 0, 15) * Rot(0, 90, 0) * Cylinder(radius=142, height=22))
    return Compound(children=parts)


def build_coilover(side: float):
    p_bot = (side * 210.0, 0.0, -25.0)
    p_top = (side * 45.0, 0.0, 245.0)
    dx, dy, dz = p_top[0] - p_bot[0], p_top[1] - p_bot[1], p_top[2] - p_bot[2]
    axis_plane = Plane(origin=Vector(*p_bot), z_dir=Vector(dx, dy, dz))
    parts = []
    rod = tube_between(p_bot, p_top, 14)
    body = tube_between(
        (p_bot[0] + dx * 0.14, 0.0, p_bot[2] + dz * 0.14),
        (p_bot[0] + dx * 0.65, 0.0, p_bot[2] + dz * 0.65),
        27,
    )
    if rod:
        parts.append(rod)
    if body:
        parts.append(body)
    total_len = math.sqrt(dx * dx + dy * dy + dz * dz)
    for i in range(6):
        h = total_len * (0.24 + i * 0.105)
        ring = Location(axis_plane) * Pos(0, 0, h) * Cylinder(radius=42, height=15)
        parts.append(ring)
    return Compound(children=parts)


def main() -> None:
    out_dir = Path(sys.argv[1]).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    entries = [
        ("CAD_Spaceframe", "CAD_FrameSteel", (0.0, 0.0, 0.0), build_spaceframe()),
        ("CAD_Radiator", "CAD_RadiatorCopper", (0.0, 0.0, 0.0), build_radiator()),
        ("CAD_EngineBlock", "CAD_CastAluminum", (0.0, 0.0, 0.0), build_engine_block()),
        ("CAD_ValveCovers", "CAD_ValveCoverRed", (0.0, 0.0, 0.0), build_valve_covers()),
        ("CAD_IntakeManifold", "CAD_MachinedAlloy", (0.0, 0.0, 0.0), build_intake_manifold()),
        ("CAD_DiffHousing", "CAD_CastAluminum", (0.0, 0.0, 0.0), build_diff_housing()),
        ("CAD_ExhaustHot", "CAD_ExhaustHot", (0.0, 0.0, 0.0), build_exhaust()),
        ("CAD_CrankPulley", "CAD_GearBronze", (0.0, -1420.0, 355.0), build_crank_pulley()),
        ("CAD_AltPulleyL", "CAD_MachinedAlloy", (-175.0, -1420.0, 485.0), build_alt_pulley()),
        ("CAD_AltPulleyR", "CAD_MachinedAlloy", (175.0, -1420.0, 485.0), build_alt_pulley()),
        ("CAD_CoolingFan", "CAD_ValveCoverRed", (0.0, -1555.0, 405.0), build_cooling_fan()),
        ("CAD_FlywheelGear", "CAD_GearBronze", (0.0, -830.0, 355.0), build_flywheel_gear()),
        ("CAD_Driveshaft", "CAD_MachinedAlloy", (0.0, 440.0, 325.0), build_driveshaft()),
        ("CAD_RearAxleL", "CAD_RubberDark", (-145.0, 1240.0, 325.0), build_rear_axle(-1.0)),
        ("CAD_RearAxleR", "CAD_RubberDark", (145.0, 1240.0, 325.0), build_rear_axle(1.0)),
        ("CAD_SuspFL", "CAD_MachinedAlloy", (-410.0, -1240.0, 315.0), build_suspension_corner(-1.0)),
        ("CAD_SuspFR", "CAD_MachinedAlloy", (410.0, -1240.0, 315.0), build_suspension_corner(1.0)),
        ("CAD_SuspRL", "CAD_MachinedAlloy", (-410.0, 1240.0, 315.0), build_suspension_corner(-1.0)),
        ("CAD_SuspRR", "CAD_MachinedAlloy", (410.0, 1240.0, 315.0), build_suspension_corner(1.0)),
        ("CAD_CoilFL", "CAD_CoiloverGold", (-410.0, -1240.0, 315.0), build_coilover(-1.0)),
        ("CAD_CoilFR", "CAD_CoiloverGold", (410.0, -1240.0, 315.0), build_coilover(1.0)),
        ("CAD_CoilRL", "CAD_CoiloverGold", (-410.0, 1240.0, 315.0), build_coilover(-1.0)),
        ("CAD_CoilRR", "CAD_CoiloverGold", (410.0, 1240.0, 315.0), build_coilover(1.0)),
    ]

    manifest = []
    placed_for_step = []
    for name, mat, pivot, shape in entries:
        stl_path = out_dir / f"{name}.stl"
        tol = 1.6 if "Gear" in name or "Pulley" in name or "Fan" in name else 3.2
        ang = 0.30 if "Gear" in name or "Pulley" in name or "Fan" in name else 0.50
        export_stl(shape, str(stl_path), tolerance=tol, angular_tolerance=ang)
        manifest.append({"name": name, "material": mat, "pivot_mm": list(pivot), "stl": stl_path.name})
        placed_for_step.append(Pos(*pivot) * shape)
        print(f"Exported CAD B-Rep part: {name} ({mat}) @ pivot={pivot}")

    step_path = out_dir / "cad_drivetrain.step"
    export_step(Compound(children=placed_for_step), str(step_path))
    print(f"Exported full OpenCASCADE STEP assembly: {step_path}")

    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
