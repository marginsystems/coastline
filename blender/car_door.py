import bpy
from mathutils import Vector

from car_body import cut_away
from car_glass import DOOR_GLASS, SIDE_CUT_DEPTH, SIDE_FRAME, SIDE_GLASS_ROWS, panel, remove_aperture_faces, side_edges
from car_hatch import weather_seal
from car_interior import driver_door_card
from car_materials import Mats
from car_parts import empty, join, slab
from car_shape import at
from car_surface import Surface, apply_modifiers, smooth_by_angle

DOOR_OUTLINE = (
    (0.805, 0.274), (0.815, 0.735), (0.807, 0.815), (0.548, 0.899),
    (0.285, 1.022), (0.013, 1.154), (-0.254, 1.197), (-0.535, 1.199),
    (-0.561, 1.094), (-0.561, 0.296), (-0.534, 0.245), (-0.481, 0.225),
    (0.724, 0.225), (0.772, 0.241),
)
DOOR_HINGE = at(0.897, 0.812, 0.68)
DOOR_CUT_DEPTH = 2.58
DOOR_CLEARANCE = 0.006
DOOR_HEM = 0.022
DOOR_SEAL_WIDTH = 0.019
DOOR_SEAL_RECESS = 0.008


def cutter(material: bpy.types.Material, clearance: float) -> bpy.types.Object:
    centre = Vector((0.11, 0.63))
    points = []
    for u, z in DOOR_OUTLINE:
        original = Vector((u, z))
        widened = original + (original - centre).normalized() * clearance
        points.append(at(3.0, widened.x, widened.y))
    return slab("DoorCutter", material, points, (-DOOR_CUT_DEPTH, 0.0, 0.0))


def driver_door(
    surface: Surface, body: bpy.types.Object, m: Mats, trim: list[bpy.types.Object],
) -> tuple[bpy.types.Object, bpy.types.Material]:
    door_cut = bpy.data.materials.new("DriverDoorCut")
    body_cut = bpy.data.materials.new("DriverOpeningCut")
    moving = body.copy()
    moving.data = body.data.copy()
    bpy.context.collection.objects.link(moving)
    tool = cutter(door_cut, 0.0)
    split = moving.modifiers.new("Separate driver door", "BOOLEAN")
    split.operation = "INTERSECT"
    split.solver = "EXACT"
    split.object = tool
    split.material_mode = "TRANSFER"
    apply_modifiers(moving)
    bpy.data.objects.remove(tool, do_unlink=True)
    seal = weather_seal(moving, door_cut, m.trim, name="DriverDoorWeatherSeal", clearance=DOOR_CLEARANCE,
                        width=DOOR_SEAL_WIDTH, recess=DOOR_SEAL_RECESS)
    cut_away(body, cutter(body_cut, DOOR_CLEARANCE), body_cut)

    glass_cut = bpy.data.materials.new("DriverGlassCut")
    glass = panel(surface, moving, m, glass_cut, "DriverGlass", side_edges(DOOR_GLASS, 1.0),
                  (-1.0, 0.0, 0.0), SIDE_GLASS_ROWS, SIDE_CUT_DEPTH, SIDE_FRAME)
    remove_aperture_faces(moving, glass_cut)
    remove_aperture_faces(moving, door_cut)
    hem = moving.modifiers.new("Driver door skin", "SOLIDIFY")
    hem.thickness = DOOR_HEM
    moving.data.materials.append(m.trim)
    hem.material_offset = len(moving.data.materials) - 1
    hem.material_offset_rim = len(moving.data.materials) - 1
    apply_modifiers(moving)
    smooth_by_angle(moving)

    joined = join([moving, *glass, *trim, *driver_door_card(m)], "DriverDoor")
    pivot = empty("DriverDoorPivot", DOOR_HINGE)
    joined.parent = pivot
    joined.location -= Vector(DOOR_HINGE)
    return seal, body_cut
