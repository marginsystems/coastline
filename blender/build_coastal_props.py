import math
import os
import random
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

OUT_PATH = Path(__file__).resolve().parent.parent / "public" / "models" / "malibu-planters.glb"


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


def add_lathe_z(bm, profile, segments, color_fn, color_layer):
    rings = []
    for z_idx, (r, z) in enumerate(profile):
        ring = []
        for s in range(segments):
            ang = (s / segments) * math.tau
            x = math.cos(ang) * r
            y = math.sin(ang) * r
            v = bm.verts.new((x, y, z))
            ring.append((v, ang, z_idx))
        rings.append(ring)
    bm.verts.ensure_lookup_table()
    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(segments):
            sn = (s + 1) % segments
            v00, a0, _ = r0[s]
            v01, _, _ = r0[sn]
            v11, _, _ = r1[sn]
            v10, _, _ = r1[s]
            try:
                f = bm.faces.new((v00, v01, v11, v10))
                col = color_fn(i / max(1, len(rings) - 2), a0)
                for loop in f.loops:
                    loop[color_layer] = (*col, 1.0)
            except ValueError:
                pass
    top_center = bm.verts.new((0.0, 0.0, profile[-1][1]))
    top_ring = rings[-1]
    for s in range(segments):
        sn = (s + 1) % segments
        try:
            f = bm.faces.new((top_ring[s][0], top_ring[sn][0], top_center))
            for loop in f.loops:
                loop[color_layer] = (0.14, 0.10, 0.06, 1.0)
        except ValueError:
            pass


def add_branch_cluster_z(bm, origin, direction, length, leaf_count, rng, color_layer):
    up = Vector((0.0, 0.0, 1.0))
    d = direction.normalized()
    side = d.cross(up)
    if side.length < 0.05:
        side = Vector((1.0, 0.0, 0.0))
    side.normalize()
    ortho = side.cross(d).normalized()
    stem_r = 0.012
    tip = origin + d * length
    base_ring = []
    tip_ring = []
    for k in range(5):
        a = (k / 5) * math.tau
        off = (side * math.cos(a) + ortho * math.sin(a)) * stem_r
        base_ring.append(bm.verts.new(origin + off))
        tip_ring.append(bm.verts.new(tip + off * 0.45))
    for k in range(5):
        kn = (k + 1) % 5
        try:
            f = bm.faces.new((base_ring[k], base_ring[kn], tip_ring[kn], tip_ring[k]))
            for loop in f.loops:
                loop[color_layer] = (0.24, 0.19, 0.13, 1.0)
        except ValueError:
            pass
    for idx in range(leaf_count):
        t = 0.22 + 0.78 * (idx / max(1, leaf_count - 1))
        anchor = origin.lerp(tip, t)
        az = idx * 2.39996 + rng.uniform(-0.35, 0.35)
        leaf_dir = (side * math.cos(az) + ortho * math.sin(az) + d * rng.uniform(0.35, 0.85)).normalized()
        leaf_side = leaf_dir.cross(up)
        if leaf_side.length < 0.05:
            leaf_side = side
        leaf_side.normalize()
        lw = rng.uniform(0.036, 0.062)
        ll = rng.uniform(0.095, 0.155)
        arch = Vector((0.0, 0.0, rng.uniform(0.015, 0.04)))
        v0 = bm.verts.new(anchor)
        v1 = bm.verts.new(anchor + leaf_dir * (ll * 0.48) + leaf_side * lw + arch)
        v2 = bm.verts.new(anchor + leaf_dir * ll + arch * 0.35)
        v3 = bm.verts.new(anchor + leaf_dir * (ll * 0.48) - leaf_side * lw + arch)
        shade = rng.uniform(0.84, 1.14)
        base_col = (
            min(1.0, 0.24 * shade + 0.06 * t),
            min(1.0, 0.36 * shade + 0.08 * t),
            min(1.0, 0.20 * shade + 0.04 * t),
        )
        if idx % 7 == 0 and t > 0.65:
            base_col = (0.86, 0.78, 0.62)
        try:
            f = bm.faces.new((v0, v1, v2, v3))
            for loop in f.loops:
                loop[color_layer] = (*base_col, 1.0)
        except ValueError:
            pass


def build_terracotta_planter(out_path):
    clear_scene()
    rng = random.Random(4219)

    urn_bm = bmesh.new()
    urn_col = urn_bm.loops.layers.color.new("Color")
    profile = [
        (0.20, 0.00),
        (0.22, 0.05),
        (0.19, 0.10),
        (0.25, 0.24),
        (0.295, 0.40),
        (0.285, 0.52),
        (0.275, 0.56),
        (0.325, 0.60),
        (0.33, 0.65),
        (0.29, 0.67),
        (0.265, 0.62),
        (0.245, 0.56),
    ]

    def urn_color(t, ang):
        grain = math.sin(ang * 5.0 + t * 14.0) * 0.03
        base_dark = 0.68 + 0.32 * min(1.0, t * 2.4)
        rim_dust = 0.07 if t > 0.72 else 0.0
        r = min(1.0, (0.64 * base_dark + rim_dust + grain))
        g = min(1.0, (0.31 * base_dark + rim_dust * 0.9 + grain * 0.6))
        b = min(1.0, (0.19 * base_dark + rim_dust * 0.8 + grain * 0.4))
        return (max(0.05, r), max(0.04, g), max(0.03, b))

    add_lathe_z(urn_bm, profile, 16, urn_color, urn_col)
    bmesh.ops.recalc_face_normals(urn_bm, faces=urn_bm.faces)
    urn_mesh = bpy.data.meshes.new("TerracottaUrn")
    urn_bm.to_mesh(urn_mesh)
    urn_bm.free()
    urn_obj = bpy.data.objects.new("TerracottaUrn", urn_mesh)
    urn_obj.data.materials.append(make_material("TerracottaMat", roughness=0.84, metalness=0.0))
    bpy.context.collection.objects.link(urn_obj)

    fol_bm = bmesh.new()
    fol_col = fol_bm.loops.layers.color.new("Color")
    branches = 13
    for i in range(branches):
        ang = (i / branches) * math.tau + rng.uniform(-0.22, 0.22)
        radial = rng.uniform(0.03, 0.14)
        origin = Vector((math.cos(ang) * radial, math.sin(ang) * radial, 0.57))
        tilt = rng.uniform(0.28, 0.72) if i >= 3 else rng.uniform(0.06, 0.24)
        direction = Vector((math.cos(ang) * math.sin(tilt), math.sin(ang) * math.sin(tilt), math.cos(tilt)))
        length = rng.uniform(0.36, 0.58)
        add_branch_cluster_z(fol_bm, origin, direction, length, 10, rng, fol_col)

    fol_mesh = bpy.data.meshes.new("CoastalOliveFoliage")
    fol_bm.to_mesh(fol_mesh)
    fol_bm.free()
    fol_obj = bpy.data.objects.new("CoastalOliveFoliage", fol_mesh)
    fol_obj.data.materials.append(make_material("OliveFoliageMat", roughness=0.68, metalness=0.0))
    bpy.context.collection.objects.link(fol_obj)

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_vertex_color="ACTIVE",
    )
    tri_total = sum(len(o.data.polygons) for o in (urn_obj, fol_obj))
    print(f"Exported {out_path} ({os.path.getsize(out_path)} bytes, {tri_total} faces)")


if __name__ == "__main__":
    out = os.environ.get("PLANTER_OUT", str(OUT_PATH))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    build_terracotta_planter(out)
