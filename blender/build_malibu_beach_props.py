import math
import os
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

OUT_PATH = Path(__file__).resolve().parent.parent / "public" / "models" / "malibu-lifeguard-stand.glb"


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(name, roughness=0.78, metalness=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        vcol = mat.node_tree.nodes.new("ShaderNodeVertexColor")
        vcol.layer_name = "Color"
        mat.node_tree.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metalness
    return mat


def add_box(bm, col_layer, center, size, rot_xyz, color):
    mat = Matrix.Translation(center) @ Euler(rot_xyz, "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((*size, 1.0))
    res = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    verts = set(res["verts"])
    for f in bm.faces:
        if all(v in verts for v in f.verts):
            for lp in f.loops:
                lp[col_layer] = (*color, 1.0)


def add_cylinder(bm, col_layer, center, radius, height, segments, rot_xyz, color):
    mat = Matrix.Translation(center) @ Euler(rot_xyz, "XYZ").to_matrix().to_4x4()
    res = bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius,
        radius2=radius,
        depth=height,
        matrix=mat,
    )
    verts = set(res["verts"])
    for f in bm.faces:
        if all(v in verts for v in f.verts):
            for lp in f.loops:
                lp[col_layer] = (*color, 1.0)


def build_lifeguard_tower(out_path):
    clear_scene()
    wood_bm = bmesh.new()
    wood_col = wood_bm.loops.layers.color.new("Color")

    timber_dark = (0.33, 0.25, 0.17)
    timber_mid = (0.46, 0.36, 0.25)
    timber_light = (0.56, 0.46, 0.34)
    malibu_blue = (0.16, 0.45, 0.64)
    malibu_blue_dark = (0.12, 0.36, 0.54)
    trim_white = (0.91, 0.90, 0.85)
    roof_shingle = (0.36, 0.34, 0.31)
    rescue_red = (0.84, 0.18, 0.14)
    buoy_orange = (0.93, 0.42, 0.14)

    deck_z = 1.68
    for sx in (-1.05, 1.05):
        for sy in (-1.15, 1.05):
            add_box(wood_bm, wood_col, Vector((sx, sy, deck_z * 0.5)), (0.16, 0.16, deck_z), (0.0, 0.0, 0.0), timber_dark)
    add_box(wood_bm, wood_col, Vector((0.0, -1.15, 0.84)), (2.10, 0.09, 0.11), (0.0, 0.58, 0.0), timber_mid)
    add_box(wood_bm, wood_col, Vector((0.0, -1.15, 0.84)), (2.10, 0.09, 0.11), (0.0, -0.58, 0.0), timber_mid)
    for sx in (-1.05, 1.05):
        add_box(wood_bm, wood_col, Vector((sx, -0.05, 0.84)), (0.09, 2.18, 0.11), (0.56, 0.0, 0.0), timber_mid)
        add_box(wood_bm, wood_col, Vector((sx, -0.05, 0.84)), (0.09, 2.18, 0.11), (-0.56, 0.0, 0.0), timber_mid)
    for sx in (-1.05, 1.05):
        add_box(wood_bm, wood_col, Vector((sx, 0.0, deck_z - 0.09)), (0.14, 2.86, 0.18), (0.0, 0.0, 0.0), timber_dark)
    for sy in (-1.22, -0.40, 0.42, 1.24):
        add_box(wood_bm, wood_col, Vector((0.0, sy, deck_z + 0.02)), (2.56, 0.14, 0.10), (0.0, 0.0, 0.0), timber_mid)
    add_box(wood_bm, wood_col, Vector((0.0, 0.04, deck_z + 0.08)), (2.64, 2.94, 0.06), (0.0, 0.0, 0.0), timber_light)

    rail_h = 0.92
    rail_z = deck_z + 0.11
    for rx in (-1.26, -0.42, 0.42, 1.26):
        add_box(wood_bm, wood_col, Vector((rx, 1.45, rail_z + rail_h * 0.5)), (0.08, 0.08, rail_h), (0.0, 0.0, 0.0), trim_white)
    for ry in (-1.36, -0.45, 0.48, 1.45):
        add_box(wood_bm, wood_col, Vector((-1.26, ry, rail_z + rail_h * 0.5)), (0.08, 0.08, rail_h), (0.0, 0.0, 0.0), trim_white)
    for ry in (-1.36, -0.45, 0.64, 1.45):
        add_box(wood_bm, wood_col, Vector((1.26, ry, rail_z + rail_h * 0.5)), (0.08, 0.08, rail_h), (0.0, 0.0, 0.0), trim_white)
    add_box(wood_bm, wood_col, Vector((0.0, 1.45, rail_z + rail_h)), (2.60, 0.10, 0.07), (0.0, 0.0, 0.0), trim_white)
    add_box(wood_bm, wood_col, Vector((0.0, 1.45, rail_z + rail_h * 0.52)), (2.56, 0.06, 0.06), (0.0, 0.0, 0.0), trim_white)
    add_box(wood_bm, wood_col, Vector((-1.26, 0.04, rail_z + rail_h)), (0.10, 2.88, 0.07), (0.0, 0.0, 0.0), trim_white)
    add_box(wood_bm, wood_col, Vector((-1.26, 0.04, rail_z + rail_h * 0.52)), (0.06, 2.84, 0.06), (0.0, 0.0, 0.0), trim_white)
    add_box(wood_bm, wood_col, Vector((1.26, -0.36, rail_z + rail_h)), (0.10, 2.06, 0.07), (0.0, 0.0, 0.0), trim_white)
    add_box(wood_bm, wood_col, Vector((1.26, -0.36, rail_z + rail_h * 0.52)), (0.06, 2.02, 0.06), (0.0, 0.0, 0.0), trim_white)

    cabin_z = deck_z + 0.11
    cabin_y = -0.32
    add_box(wood_bm, wood_col, Vector((0.0, cabin_y, cabin_z + 0.52)), (2.06, 1.84, 1.04), (0.0, 0.0, 0.0), malibu_blue)
    add_box(wood_bm, wood_col, Vector((0.0, cabin_y, cabin_z + 1.94)), (2.10, 1.88, 0.34), (0.0, 0.0, 0.0), malibu_blue_dark)
    for cx in (-1.00, 1.00):
        for cy in (cabin_y - 0.89, cabin_y + 0.89):
            add_box(wood_bm, wood_col, Vector((cx, cy, cabin_z + 1.06)), (0.12, 0.12, 2.12), (0.0, 0.0, 0.0), trim_white)
    add_box(wood_bm, wood_col, Vector((0.0, cabin_y + 0.90, cabin_z + 1.04)), (2.12, 0.09, 0.08), (0.0, 0.0, 0.0), trim_white)
    add_box(wood_bm, wood_col, Vector((0.0, cabin_y + 0.90, cabin_z + 1.78)), (2.12, 0.09, 0.08), (0.0, 0.0, 0.0), trim_white)
    add_box(wood_bm, wood_col, Vector((0.0, cabin_y - 0.90, cabin_z + 1.04)), (2.12, 0.09, 0.08), (0.0, 0.0, 0.0), trim_white)
    for mx in (-0.34, 0.34):
        add_box(wood_bm, wood_col, Vector((mx, cabin_y + 0.90, cabin_z + 1.41)), (0.06, 0.08, 0.76), (0.0, 0.0, 0.0), trim_white)
    for sx in (-1.01, 1.01):
        add_box(wood_bm, wood_col, Vector((sx, cabin_y, cabin_z + 1.04)), (0.09, 1.88, 0.08), (0.0, 0.0, 0.0), trim_white)
        add_box(wood_bm, wood_col, Vector((sx, cabin_y, cabin_z + 1.78)), (0.09, 1.88, 0.08), (0.0, 0.0, 0.0), trim_white)
        add_box(wood_bm, wood_col, Vector((sx, cabin_y, cabin_z + 1.41)), (0.08, 0.06, 0.76), (0.0, 0.0, 0.0), trim_white)

    roof_z = cabin_z + 2.22
    add_box(wood_bm, wood_col, Vector((0.0, cabin_y + 0.24, roof_z)), (2.78, 3.06, 0.14), (-0.16, 0.0, 0.0), roof_shingle)
    add_box(wood_bm, wood_col, Vector((0.0, cabin_y + 0.24, roof_z - 0.08)), (2.72, 2.98, 0.08), (-0.16, 0.0, 0.0), trim_white)

    deck_top = deck_z + 0.11
    steps = 7
    stair_angle = math.atan2(deck_top - 0.256, 2.64 - 1.38)
    for ly in (0.76, 1.32):
        add_box(wood_bm, wood_col, Vector((2.01, ly, 0.925)), (2.22, 0.08, 0.14), (0.0, stair_angle, 0.0), timber_dark)
        add_box(wood_bm, wood_col, Vector((2.66, ly, 0.125)), (0.14, 0.09, 0.25), (0.0, 0.0, 0.0), timber_dark)
    add_box(wood_bm, wood_col, Vector((2.66, 1.04, 0.045)), (0.30, 0.72, 0.09), (0.0, 0.0, 0.0), timber_dark)
    for i in range(steps):
        frac = (i + 1) / steps
        run = i / (steps - 1)
        sx = 2.64 - run * (2.64 - 1.38)
        sz = frac * deck_top - 0.0275
        add_box(wood_bm, wood_col, Vector((sx, 1.04, sz)), (0.24, 0.62, 0.055), (0.0, 0.0, 0.0), timber_light)

    add_cylinder(wood_bm, wood_col, Vector((-0.78, 1.54, rail_z + 0.58)), 0.085, 0.72, 10, (0.0, 0.25, 0.0), rescue_red)
    ring_center = Vector((0.76, 1.54, rail_z + 0.56))
    ring_segs = 10
    for k in range(ring_segs):
        ang = (k / ring_segs) * math.tau
        rx = ring_center.x + math.cos(ang) * 0.22
        rz = ring_center.z + math.sin(ang) * 0.22
        col = trim_white if k % 3 == 0 else buoy_orange
        add_box(wood_bm, wood_col, Vector((rx, ring_center.y, rz)), (0.11, 0.08, 0.11), (0.0, ang, 0.0), col)

    min_z = min(v.co.z for v in wood_bm.verts)
    if min_z < 0.0:
        bmesh.ops.translate(wood_bm, verts=wood_bm.verts, vec=Vector((0.0, 0.0, -min_z)))
    bmesh.ops.recalc_face_normals(wood_bm, faces=wood_bm.faces)
    wood_mesh = bpy.data.meshes.new("MalibuLifeguardTower")
    wood_bm.to_mesh(wood_mesh)
    wood_bm.free()
    wood_obj = bpy.data.objects.new("MalibuLifeguardTower", wood_mesh)
    wood_obj.data.materials.append(make_material("LifeguardTimberMat", roughness=0.78, metalness=0.0))
    bpy.context.collection.objects.link(wood_obj)

    glass_bm = bmesh.new()
    glass_col = glass_bm.loops.layers.color.new("Color")
    glass_tint = (0.14, 0.24, 0.32)
    z_shift = -min_z if min_z < 0.0 else 0.0
    add_box(glass_bm, glass_col, Vector((0.0, cabin_y, cabin_z + 1.41 + z_shift)), (1.96, 1.76, 0.74), (0.0, 0.0, 0.0), glass_tint)
    bmesh.ops.recalc_face_normals(glass_bm, faces=glass_bm.faces)
    glass_mesh = bpy.data.meshes.new("LifeguardGlass")
    glass_bm.to_mesh(glass_mesh)
    glass_bm.free()
    glass_obj = bpy.data.objects.new("LifeguardGlass", glass_mesh)
    glass_obj.data.materials.append(make_material("LifeguardGlassMat", roughness=0.14, metalness=0.25))
    bpy.context.collection.objects.link(glass_obj)

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_vertex_color="ACTIVE",
    )
    faces = sum(len(o.data.polygons) for o in (wood_obj, glass_obj))
    print(f"Exported {out_path} ({os.path.getsize(out_path)} bytes, {faces} faces)")


if __name__ == "__main__":
    out = os.environ.get("TOWER_OUT", str(OUT_PATH))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    build_lifeguard_tower(out)
