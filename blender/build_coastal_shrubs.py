import math
import random
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

OUT_PATH = Path(__file__).resolve().parent.parent / 'public' / 'models' / 'malibu-shrubs.glb'


def add_colored_quad_strip(bm, col_layer, rings, base_col, tip_col):
    rows = []
    n = len(rings)
    for idx, ring in enumerate(rings):
        t = idx / max(1, n - 1)
        row = [bm.verts.new(p) for p in ring]
        rows.append((row, t))
    for i in range(n - 1):
        r0, t0 = rows[i]
        r1, t1 = rows[i + 1]
        m = len(r0)
        for j in range(m - 1):
            try:
                f = bm.faces.new((r0[j], r0[j + 1], r1[j + 1], r1[j]))
                for lp in f.loops:
                    tt = t1 if lp.vert in r1 else t0
                    c = (
                        base_col[0] + (tip_col[0] - base_col[0]) * tt,
                        base_col[1] + (tip_col[1] - base_col[1]) * tt,
                        base_col[2] + (tip_col[2] - base_col[2]) * tt,
                        1.0,
                    )
                    lp[col_layer] = c
            except ValueError:
                pass


def add_agave(bm, col_layer, origin, scale, rng):
    tiers = [
        (7, 0.34, 0.62, 0.14),
        (9, 0.68, 0.92, 0.18),
        (10, 1.05, 1.10, 0.16),
    ]
    base_col = (0.11, 0.22, 0.19)
    tip_col = (0.28, 0.44, 0.39)
    for count, tilt, length, width in tiers:
        phase = rng.uniform(0, math.tau)
        for i in range(count):
            az = phase + (i / count) * math.tau + rng.uniform(-0.14, 0.14)
            lt = tilt + rng.uniform(-0.10, 0.10)
            ll = length * scale * rng.uniform(0.86, 1.14)
            ww = width * scale
            ca, sa = math.cos(az), math.sin(az)
            rings = []
            for s in range(5):
                u = s / 4.0
                r = u * ll
                arch = lt + u * 0.42
                horiz = r * math.sin(arch)
                vert = r * math.cos(arch) * 0.85 - (u * u) * 0.16 * ll
                half_w = ww * math.sin(max(0.08, (1.0 - u) * math.pi * 0.85)) * 0.55
                cup = 0.032 * scale * (1.0 - u)
                cx = origin.x + ca * horiz
                cy = origin.y + sa * horiz
                cz = origin.z + max(0.02, vert)
                tx, ty = -sa, ca
                p_left = Vector((cx - tx * half_w, cy - ty * half_w, cz + cup))
                p_mid = Vector((cx, cy, cz - cup * 0.6))
                p_right = Vector((cx + tx * half_w, cy + ty * half_w, cz + cup))
                rings.append((p_left, p_mid, p_right))
            add_colored_quad_strip(bm, col_layer, rings, base_col, tip_col)


def add_foliage_cluster(bm, col_layer, center, radius, count, colors, rng, squash_z=0.72):
    for _ in range(count):
        ang = rng.uniform(0, math.tau)
        elev = rng.uniform(-0.15, 1.15)
        dist = radius * (rng.random() ** 0.55)
        px = center.x + math.cos(ang) * math.cos(elev) * dist
        py = center.y + math.sin(ang) * math.cos(elev) * dist
        pz = max(0.08, center.z + math.sin(elev) * dist * squash_z)
        sz = radius * rng.uniform(0.26, 0.48)
        rot = Euler((rng.uniform(-0.9, 0.9), rng.uniform(-0.9, 0.9), rng.uniform(0, math.tau))).to_matrix().to_4x4()
        mat = Matrix.Translation(Vector((px, py, pz))) @ rot @ Matrix.Diagonal((sz, sz * rng.uniform(0.75, 1.15), sz * rng.uniform(0.55, 0.9), 1.0))
        ret = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0, matrix=mat)
        col = rng.choice(colors)
        shade = rng.uniform(0.84, 1.14) * (0.76 + 0.34 * min(1.0, pz / max(0.3, center.z + radius * 0.8)))
        rgba = (min(1.0, col[0] * shade), min(1.0, col[1] * shade), min(1.0, col[2] * shade), 1.0)
        verts = set(ret['verts'])
        for v in verts:
            for f in v.link_faces:
                for lp in f.loops:
                    if lp.vert in verts:
                        lp[col_layer] = rgba


def build_coastal_shrubs():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    col_layer = bm.loops.layers.color.new('Color')
    rng = random.Random(2026)

    sage_greens = [
        (0.11, 0.21, 0.09),
        (0.15, 0.26, 0.11),
        (0.18, 0.29, 0.14),
        (0.13, 0.24, 0.13),
    ]
    bloom_colors = [
        (0.76, 0.12, 0.34),
        (0.84, 0.18, 0.38),
        (0.68, 0.10, 0.30),
        (0.86, 0.34, 0.22),
    ]

    add_agave(bm, col_layer, Vector((-0.58, 0.18, 0.0)), 0.78, rng)
    add_agave(bm, col_layer, Vector((0.68, -0.34, 0.0)), 0.56, rng)

    add_foliage_cluster(bm, col_layer, Vector((0.18, 0.12, 0.52)), 0.72, 22, sage_greens, rng, 0.68)
    add_foliage_cluster(bm, col_layer, Vector((-0.24, -0.42, 0.34)), 0.50, 14, sage_greens, rng, 0.65)
    add_foliage_cluster(bm, col_layer, Vector((0.28, 0.22, 0.72)), 0.58, 12, bloom_colors, rng, 0.52)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new('MalibuCoastalShrub')
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True

    mat = bpy.data.materials.new('CoastalShrubMat')
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    vcol = mat.node_tree.nodes.new('ShaderNodeVertexColor')
    vcol.layer_name = 'Color'
    if bsdf:
        mat.node_tree.links.new(vcol.outputs['Color'], bsdf.inputs['Base Color'])
        bsdf.inputs['Roughness'].default_value = 0.72
    mesh.materials.append(mat)

    obj = bpy.data.objects.new('MalibuCoastalShrub', mesh)
    bpy.context.scene.collection.objects.link(obj)
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_PATH),
        export_format='GLB',
        export_yup=True,
        export_vertex_color='ACTIVE',
        export_materials='EXPORT',
    )
    print(f'Exported Malibu Coastal Shrub ({len(mesh.polygons)} polys) -> {OUT_PATH}', flush=True)


if __name__ == '__main__':
    build_coastal_shrubs()
