import math
import os
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

OUT_PATH = Path(__file__).resolve().parent.parent / "public" / "models" / "malibu-surf-rack.glb"


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(name, roughness=0.72, metalness=0.0):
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


def add_fin_prism(bm, col_layer, rot, profile_yz, half_thick, fin_col):
    left = [bm.verts.new(rot @ Vector((-half_thick, y, z))) for y, z in profile_yz]
    right = [bm.verts.new(rot @ Vector((half_thick, y, z))) for y, z in profile_yz]
    faces = [left, list(reversed(right))]
    n = len(profile_yz)
    for i in range(n):
        j = (i + 1) % n
        faces.append([left[i], left[j], right[j], right[i]])
    for verts in faces:
        try:
            f = bm.faces.new(verts)
            for lp in f.loops:
                lp[col_layer] = (*fin_col, 1.0)
        except ValueError:
            pass


def add_surfboard(bm, col_layer, offset, length, width, thickness, lean_x, base_col, stripe_col, fin_col):
    sections = 14
    ring_pts = 10
    rings = []
    rot = Matrix.Translation(offset) @ Euler((lean_x, 0.0, 0.0), "XYZ").to_matrix().to_4x4()
    for i in range(sections):
        t = i / (sections - 1)
        z = t * length
        if t < 0.14:
            u = t / 0.14
            w_fac = 0.42 + 0.58 * math.sin(u * math.pi * 0.5)
        elif t > 0.72:
            u = (t - 0.72) / 0.28
            w_fac = max(0.06, math.cos(u * math.pi * 0.5))
        else:
            w_fac = 0.94 + 0.06 * math.sin(((t - 0.14) / 0.58) * math.pi)
        half_w = width * 0.5 * w_fac
        half_th = thickness * 0.5 * (0.45 + 0.55 * math.sin(t * math.pi))
        rocker_y = 0.048 * ((t - 0.46) ** 2) * 3.0
        ring = []
        for k in range(ring_pts):
            ang = (k / ring_pts) * math.tau
            px = math.cos(ang) * half_w
            py = math.sin(ang) * half_th + rocker_y
            v = bm.verts.new(rot @ Vector((px, py, z)))
            ring.append((v, abs(math.cos(ang)), t))
        rings.append(ring)
    for i in range(sections - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for k in range(ring_pts):
            kn = (k + 1) % ring_pts
            v00, x0, t0 = r0[k]
            v01, _, _ = r0[kn]
            v11, _, _ = r1[kn]
            v10, _, _ = r1[k]
            try:
                f = bm.faces.new((v00, v01, v11, v10))
                is_stripe = x0 < 0.28 or (0.62 < t0 < 0.70)
                shade = 0.90 + 0.14 * t0
                src = stripe_col if is_stripe else base_col
                col = (min(1.0, src[0] * shade), min(1.0, src[1] * shade), min(1.0, src[2] * shade))
                for lp in f.loops:
                    lp[col_layer] = (*col, 1.0)
            except ValueError:
                pass
    tail_c = bm.verts.new(rot @ Vector((0.0, 0.030, 0.0)))
    nose_c = bm.verts.new(rot @ Vector((0.0, 0.042, length)))
    for k in range(ring_pts):
        kn = (k + 1) % ring_pts
        try:
            f0 = bm.faces.new((rings[0][kn][0], rings[0][k][0], tail_c))
            for lp in f0.loops:
                lp[col_layer] = (*base_col, 1.0)
            f1 = bm.faces.new((rings[-1][k][0], rings[-1][kn][0], nose_c))
            for lp in f1.loops:
                lp[col_layer] = (*base_col, 1.0)
        except ValueError:
            pass
    fin_y0 = -thickness * 0.36
    add_fin_prism(
        bm,
        col_layer,
        rot,
        [
            (fin_y0, 0.14),
            (fin_y0 - 0.14, 0.12),
            (fin_y0 - 0.11, 0.24),
            (fin_y0, 0.29),
        ],
        0.006,
        fin_col,
    )


def build_surf_rack(out_path):
    clear_scene()
    rack_bm = bmesh.new()
    rack_col = rack_bm.loops.layers.color.new("Color")
    cedar_dark = (0.34, 0.23, 0.15)
    cedar_mid = (0.46, 0.32, 0.20)
    cedar_light = (0.54, 0.39, 0.25)

    for sx in (-0.90, 0.90):
        add_box(rack_bm, rack_col, Vector((sx, 0.0, 0.035)), (0.075, 0.66, 0.07), (0.0, 0.0, 0.0), cedar_dark)
        add_box(rack_bm, rack_col, Vector((sx, -0.18, 0.56)), (0.075, 0.075, 1.06), (0.08, 0.0, 0.0), cedar_mid)
        add_box(rack_bm, rack_col, Vector((sx, 0.16, 0.46)), (0.065, 0.065, 0.88), (-0.18, 0.0, 0.0), cedar_mid)
    add_box(rack_bm, rack_col, Vector((0.0, -0.14, 0.96)), (1.88, 0.075, 0.085), (0.0, 0.0, 0.0), cedar_light)
    add_box(rack_bm, rack_col, Vector((0.0, -0.21, 0.42)), (1.86, 0.065, 0.075), (0.0, 0.0, 0.0), cedar_mid)
    add_box(rack_bm, rack_col, Vector((0.0, 0.05, 0.04)), (1.84, 0.38, 0.05), (0.0, 0.0, 0.0), cedar_dark)
    add_box(rack_bm, rack_col, Vector((0.0, 0.22, 0.085)), (1.84, 0.04, 0.045), (0.0, 0.0, 0.0), cedar_light)
    for dx in (-0.285, 0.285):
        add_box(rack_bm, rack_col, Vector((dx, 0.05, 0.96)), (0.036, 0.34, 0.038), (0.0, 0.0, 0.0), cedar_light)

    bmesh.ops.recalc_face_normals(rack_bm, faces=rack_bm.faces)
    rack_mesh = bpy.data.meshes.new("CedarSurfRack")
    rack_bm.to_mesh(rack_mesh)
    rack_bm.free()
    rack_obj = bpy.data.objects.new("CedarSurfRack", rack_mesh)
    rack_obj.data.materials.append(make_material("WeatheredCedarMat", roughness=0.86, metalness=0.0))
    bpy.context.collection.objects.link(rack_obj)

    boards_bm = bmesh.new()
    boards_col = boards_bm.loops.layers.color.new("Color")
    add_surfboard(
        boards_bm,
        boards_col,
        offset=Vector((-0.57, 0.09, 0.065)),
        length=2.04,
        width=0.48,
        thickness=0.070,
        lean_x=0.175,
        base_col=(0.14, 0.52, 0.58),
        stripe_col=(0.94, 0.90, 0.80),
        fin_col=(0.14, 0.16, 0.18),
    )
    add_surfboard(
        boards_bm,
        boards_col,
        offset=Vector((0.0, 0.09, 0.065)),
        length=1.90,
        width=0.48,
        thickness=0.068,
        lean_x=0.175,
        base_col=(0.86, 0.38, 0.22),
        stripe_col=(0.12, 0.24, 0.36),
        fin_col=(0.18, 0.16, 0.14),
    )
    add_surfboard(
        boards_bm,
        boards_col,
        offset=Vector((0.57, 0.09, 0.065)),
        length=1.80,
        width=0.46,
        thickness=0.066,
        lean_x=0.175,
        base_col=(0.92, 0.88, 0.76),
        stripe_col=(0.82, 0.60, 0.18),
        fin_col=(0.18, 0.36, 0.32),
    )
    bmesh.ops.recalc_face_normals(boards_bm, faces=boards_bm.faces)
    boards_mesh = bpy.data.meshes.new("MalibuSurfboards")
    boards_bm.to_mesh(boards_mesh)
    boards_bm.free()
    boards_obj = bpy.data.objects.new("MalibuSurfboards", boards_mesh)
    boards_obj.data.materials.append(make_material("SurfboardGlossMat", roughness=0.28, metalness=0.02))
    bpy.context.collection.objects.link(boards_obj)

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_vertex_color="ACTIVE",
    )
    faces = sum(len(o.data.polygons) for o in (rack_obj, boards_obj))
    print(f"Exported {out_path} ({os.path.getsize(out_path)} bytes, {faces} faces)")


if __name__ == "__main__":
    out = os.environ.get("SURF_OUT", str(OUT_PATH))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    build_surf_rack(out)
