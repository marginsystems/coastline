import bmesh
import bpy
from mathutils import Vector

from car_body import cut_away
from car_glass import HATCH_BOTTOM, HATCH_FRAME, HATCH_HALF, HATCH_TOP, SCREEN_CUT_DEPTH, SCREEN_ROWS, panel, remove_aperture_faces, screen_edges
from car_lights import THIRD_BRAKE, red_lens
from car_materials import Mats
from car_parts import empty, join, slab
from car_surface import Frame, Surface, apply_modifiers, object_from, prism, revolve, rounded_rect, smooth_by_angle
from car_trim import gt_wing

HATCH_FRONT = 0.803
HATCH_REAR = 2.29
HATCH_FRONT_HALF = 0.588
HATCH_REAR_HALF = 0.702
HATCH_BOTTOM_Z = 0.817
HATCH_CUT_HEIGHT = 0.84
HATCH_CLEARANCE = 0.008
HATCH_SEAL_WIDTH = 0.022
HATCH_SEAL_RECESS = 0.006
HATCH_CORNER_INSET = 0.035
HATCH_CORNER_LENGTH = 0.046
HATCH_HEM_THICKNESS = 0.018
HATCH_PULL_DEPTH = (-0.007, 0.004)
HATCH_PULL_INSET = 0.12
HATCH_HINGE = (0.0, 0.835, 1.184)
HATCH_PULL = (0.125, 0.024, 0.008)
HATCH_PULL_ORIGIN = (0.0, 2.051, 1.6)
HATCH_STOP_HEIGHT = 0.87
CARGO_TIE_DOWN = (0.396, 1.875, 0.56)
CARGO_TIE_DOWN_NORMAL = (0.0, -1.0, 0.12)
CARGO_TIE_DOWN_PROFILE = [(0.023, -0.004), (0.023, 0.004), (0.015, 0.004), (0.015, -0.004), (0.023, -0.004)]
CARGO_TIE_DOWN_SEGMENTS = 12
CARGO_THRESHOLD_ORIGIN = (0.0, 2.077, 0.813)
CARGO_THRESHOLD_NORMAL = (0.0, 0.05, 1.0)
CARGO_SCUFF = (1.165, 0.045, 0.012)
CARGO_STRIKER = (0.068, 0.029, 0.008)
CARGO_LAMP_ORIGIN = (-0.556, 1.63, 0.827)
CARGO_LAMP_NORMAL = (1.0, 0.0, 0.15)
CARGO_LAMP = (0.073, 0.022, 0.006)
CARGO_SCUFF_DEPTH = (-0.017, 0.004)
CARGO_STRIKER_DEPTH = (0.004, 0.012)
CARGO_LAMP_DEPTH = (-0.014, 0.005)
CARGO_SCUFF_INSET = 0.13
CARGO_LAMP_INSET = 0.12
CARGO_LINER_FLOOR_Z = 0.535
CARGO_MAP_SCALE = 2.7
CARGO_TRACE = (
    (-0.48, 0.91, 1.097), (0.48, 0.91, 1.097), (0.596, 1.015, 1.074),
    (0.678, 1.96, 0.859), (0.613, 2.099, 0.819), (-0.613, 2.099, 0.819),
    (-0.678, 1.96, 0.859), (-0.596, 1.015, 1.074),
)
CARGO_FLOOR = (
    (-0.378, 0.986, CARGO_LINER_FLOOR_Z), (0.378, 0.986, CARGO_LINER_FLOOR_Z), (0.455, 1.072, CARGO_LINER_FLOOR_Z),
    (0.515, 1.856, CARGO_LINER_FLOOR_Z), (0.462, 2.002, CARGO_LINER_FLOOR_Z), (-0.462, 2.002, CARGO_LINER_FLOOR_Z),
    (-0.515, 1.856, CARGO_LINER_FLOOR_Z), (-0.455, 1.072, CARGO_LINER_FLOOR_Z),
)


def rear_cut(margin: float, material: bpy.types.Material) -> bpy.types.Object:
    front, rear = HATCH_FRONT - margin, HATCH_REAR
    narrow, wide = HATCH_FRONT_HALF + margin, HATCH_REAR_HALF + margin
    points = [
        (-narrow + HATCH_CORNER_INSET, front), (narrow - HATCH_CORNER_INSET, front), (narrow, front + HATCH_CORNER_LENGTH),
        (wide, rear), (-wide, rear), (-narrow, front + HATCH_CORNER_LENGTH),
    ]
    return slab("HatchCutter", material, [(x, y, HATCH_BOTTOM_Z - margin) for x, y in points], (0.0, 0.0, HATCH_CUT_HEIGHT))


def weather_seal(
    panel: bpy.types.Object, cut: bpy.types.Material, material: bpy.types.Material, *,
    name: str, clearance: float, width: float, recess: float,
) -> bpy.types.Object:
    lid_mesh = bmesh.new()
    lid_mesh.from_mesh(panel.data)
    lid_mesh.normal_update()
    cut_index = panel.data.materials.find(cut.name)
    edges: list[tuple[bmesh.types.BMEdge, Vector]] = []
    directions: dict[bmesh.types.BMVert, Vector] = {}
    normals: dict[bmesh.types.BMVert, Vector] = {}
    for edge in lid_mesh.edges:
        outer = [face for face in edge.link_faces if face.material_index != cut_index]
        if len(outer) != 1 or len(edge.link_faces) != 2:
            continue
        face = outer[0]
        left, right = (vert.co for vert in edge.verts)
        tangent = (right - left).normalized()
        across = (left + right) * 0.5 - face.calc_center_median()
        across = (across - tangent * across.dot(tangent)).normalized()
        edges.append((edge, face.normal.copy()))
        for vert in edge.verts:
            directions[vert] = directions.get(vert, Vector()) + across
            normals[vert] = normals.get(vert, Vector()) + face.normal
    if not edges:
        raise RuntimeError(f"The cut produced no sealing edge for {name}")
    bm = bmesh.new()
    rows: dict[bmesh.types.BMVert, tuple[bmesh.types.BMVert, bmesh.types.BMVert]] = {}
    for vert, across in directions.items():
        outward = across.normalized()
        centre = vert.co + outward * (clearance / 2.0) - normals[vert].normalized() * recess
        spread = outward * (width / 2.0)
        rows[vert] = bm.verts.new(centre - spread), bm.verts.new(centre + spread)
    for edge, normal in edges:
        inner_a, outer_a = rows[edge.verts[0]]
        inner_b, outer_b = rows[edge.verts[1]]
        face = bm.faces.new((inner_a, inner_b, outer_b, outer_a))
        face.normal_update()
        if face.normal.dot(normal) < 0.0:
            face.normal_flip()
    lid_mesh.free()
    return object_from(bm, name, [material], recalc=False)


def cargo_liner(m: Mats) -> list[bpy.types.Object]:
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    sill = [bm.verts.new(p) for p in CARGO_TRACE]
    bottom = [bm.verts.new(p) for p in CARGO_FLOOR]
    floor = bm.faces.new(bottom)
    for loop in floor.loops:
        loop[uv].uv = (loop.vert.co.x * CARGO_MAP_SCALE, loop.vert.co.y * CARGO_MAP_SCALE)
    for i in range(len(sill)):
        j = (i + 1) % len(sill)
        bm.faces.new((bottom[j], bottom[i], sill[i], sill[j])).material_index = 1
    liner = object_from(bm, "CargoLiner", [m.cargo_carpet, m.trim], recalc=False)
    threshold = Frame(CARGO_THRESHOLD_ORIGIN, CARGO_THRESHOLD_NORMAL, (0.0, -1.0, 0.0))
    scuff = prism(threshold, "CargoScuffPlate", [m.trim], rounded_rect(*CARGO_SCUFF), *CARGO_SCUFF_DEPTH, 0, 0, inset=CARGO_SCUFF_INSET)
    catch = prism(threshold, "CargoStriker", [m.disc], rounded_rect(*CARGO_STRIKER), *CARGO_STRIKER_DEPTH, 0, 0)
    side_lamp = Frame(CARGO_LAMP_ORIGIN, CARGO_LAMP_NORMAL, (0.0, 0.0, 1.0))
    lamp = prism(side_lamp, "CargoLamp", [m.trim, m.cargo_lamp], rounded_rect(*CARGO_LAMP), *CARGO_LAMP_DEPTH, 0, 1, inset=CARGO_LAMP_INSET)
    parts = [liner, scuff, catch, lamp]
    x, y, z = CARGO_TIE_DOWN
    for side in (-1, 1):
        loop = Frame((side * x, y, z), CARGO_TIE_DOWN_NORMAL, (0.0, 0.0, 1.0))
        parts.append(revolve(loop, "CargoTieDown", [m.disc], CARGO_TIE_DOWN_PROFILE, CARGO_TIE_DOWN_SEGMENTS, 0))
    return parts


def hatch_pull(surface: Surface, m: Mats) -> bpy.types.Object:
    point = surface.cast(HATCH_PULL_ORIGIN, (0.0, 0.0, -1.0))
    if point is None:
        raise RuntimeError("The hatch pull missed the deck")
    frame = Frame(point[0], point[1], (0.0, -1.0, 0.0))
    return prism(frame, "HatchPull", [m.panel_gap, m.trim], rounded_rect(*HATCH_PULL), *HATCH_PULL_DEPTH, 0, 1, inset=HATCH_PULL_INSET)


def hatch(surface: Surface, body: bpy.types.Object, m: Mats) -> tuple[list[bpy.types.Object], bpy.types.Material]:
    lid_cut = bpy.data.materials.new("HatchLidCut")
    body_cut = bpy.data.materials.new("HatchApertureCut")
    lid = body.copy()
    lid.data = body.data.copy()
    bpy.context.collection.objects.link(lid)
    cutter = rear_cut(0.0, lid_cut)
    split = lid.modifiers.new("Separate hatch", "BOOLEAN")
    split.operation = "INTERSECT"
    split.solver = "EXACT"
    split.object = cutter
    split.material_mode = "TRANSFER"
    apply_modifiers(lid)
    bpy.data.objects.remove(cutter, do_unlink=True)
    seal = weather_seal(lid, lid_cut, m.trim, name="HatchWeatherSeal", clearance=HATCH_CLEARANCE,
                        width=HATCH_SEAL_WIDTH, recess=HATCH_SEAL_RECESS)
    cut_away(body, rear_cut(HATCH_CLEARANCE, body_cut), body_cut)

    glazing_cut = bpy.data.materials.new("HatchGlazingCut")
    glass_edges = screen_edges(HATCH_BOTTOM, HATCH_TOP, HATCH_HALF[1], HATCH_HALF[0])
    glass = panel(surface, lid, m, glazing_cut, "HatchGlass", glass_edges, (0.0, 0.0, -1.0), SCREEN_ROWS, SCREEN_CUT_DEPTH, (HATCH_FRAME, HATCH_FRAME))
    remove_aperture_faces(lid, glazing_cut)
    remove_aperture_faces(lid, lid_cut)
    solid = lid.modifiers.new("Hemmed hatch skin", "SOLIDIFY")
    solid.thickness = HATCH_HEM_THICKNESS
    lid.data.materials.append(m.trim)
    solid.material_offset = len(lid.data.materials) - 1
    solid.material_offset_rim = len(lid.data.materials) - 1
    apply_modifiers(lid)
    smooth_by_angle(lid)

    parts = [lid, *glass, hatch_pull(surface, m), *gt_wing(m)]
    parts += red_lens(surface, m, "ThirdBrake", 0.0, HATCH_STOP_HEIGHT, *THIRD_BRAKE, stop=True)
    moving = join(parts, "RearHatch")
    pivot = empty("HatchPivot", HATCH_HINGE)
    moving.parent = pivot
    moving.location -= Vector(HATCH_HINGE)
    return [seal, *cargo_liner(m)], body_cut


def hatch_features() -> list[tuple[str, float]]:
    return [("hatchOpeningSeal", HATCH_SEAL_WIDTH), ("hatchPull", HATCH_PULL[1])]
