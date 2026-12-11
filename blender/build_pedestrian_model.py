import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

OUT_PATH = Path(__file__).resolve().parent.parent / 'public' / 'models' / 'malibu-pedestrian.glb'

HIP_X = 0.098
SHOULDER_X = 0.212
SHOULDER_Y = 0.455
UPPER_ARM = 0.296
NECK_Y = 0.565
FEMUR = 0.427
SHIN = 0.418
ANKLE_Y = -FEMUR - SHIN

BONE_BODY = 0
BONE_HEAD = 1
BONE_L_THIGH = 2
BONE_L_SHIN = 3
BONE_L_FOOT = 4
BONE_R_THIGH = 5
BONE_R_SHIN = 6
BONE_R_FOOT = 7
BONE_L_ARM = 8
BONE_L_FOREARM = 9
BONE_R_ARM = 10
BONE_R_FOREARM = 11

SURF_TOP = 0
SURF_BOTTOM = 1
SURF_ARM = 2
SURF_SHOE = 3
SURF_RUBBER = 4
SURF_SKIN = 5
SURF_FACE = 6
SURF_BRIM = 7
SURF_HAIR = 8


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / max(1e-6, e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def around(center, y, first, second, blend):
    return (first, second, 1.0 - smoothstep(center - blend, center + blend, y))


def build_with_colors():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    v_bone = []
    v_cloth = []

    def add_loft_tracked(profile, sides, detail_fn, ox=0.0, oy=0.0, mirror=1.0):
        rows = []
        for r_idx, ring in enumerate(profile):
            y, sx, sz, wx, wz = ring[:5]
            sq = ring[5] if len(ring) > 5 else 0.0
            row = []
            for c in range(sides):
                theta = (c / sides) * math.pi * 2.0
                st, ct = math.sin(theta), math.cos(theta)
                sp = math.copysign(abs(st) ** (1.0 - sq), st) if sq > 0.0 else st
                cp = math.copysign(abs(ct) ** (1.0 - sq), ct) if sq > 0.0 else ct
                v = bm.verts.new((ox + sx * mirror + sp * wx, y + oy, sz + cp * wz))
                bone, region, shade = detail_fn(y, theta, r_idx)
                v_bone.append((bone[0], bone[1], bone[2]))
                v_cloth.append((region, shade))
                row.append(v)
            rows.append(row)
        for r in range(len(rows) - 1):
            for c in range(sides):
                c2 = (c + 1) % sides
                bm.faces.new((rows[r][c], rows[r][c2], rows[r + 1][c2], rows[r + 1][c]))
        for idx, flip in ((0, False), (len(profile) - 1, True)):
            end = profile[idx]
            cv = bm.verts.new((ox + end[1] * mirror, end[0] + oy, end[2]))
            bone, region, shade = detail_fn(end[0], 0.0, idx)
            v_bone.append((bone[0], bone[1], bone[2]))
            v_cloth.append((region, shade))
            for c in range(sides):
                c2 = (c + 1) % sides
                if flip:
                    bm.faces.new((cv, rows[idx][c], rows[idx][c2]))
                else:
                    bm.faces.new((cv, rows[idx][c2], rows[idx][c]))

    pelvis = [
        (-0.155, 0.0, -0.008, 0.125, 0.088, 0.15),
        (-0.095, 0.0, -0.012, 0.175, 0.118, 0.18),
        (-0.010, 0.0, -0.014, 0.184, 0.124, 0.18),
        (0.085, 0.0, -0.008, 0.168, 0.114, 0.15),
        (0.135, 0.0, -0.004, 0.162, 0.110, 0.15),
    ]
    add_loft_tracked(pelvis, 16, lambda y, th, r: ((BONE_BODY, BONE_BODY, 0.0), SURF_BOTTOM, 0.90 + 0.08 * smoothstep(-0.14, 0.08, y)))

    torso = [
        (0.052, 0.0, -0.006, 0.182, 0.126, 0.22),
        (0.085, 0.0, -0.008, 0.186, 0.130, 0.22),
        (0.165, 0.0, -0.010, 0.178, 0.132, 0.20),
        (0.260, 0.0, -0.008, 0.194, 0.138, 0.22),
        (0.365, 0.0, -0.002, 0.214, 0.138, 0.24),
        (0.445, 0.0, -0.005, 0.228, 0.126, 0.25),
        (0.488, 0.0, -0.006, 0.205, 0.110, 0.20),
        (0.525, 0.0, -0.003, 0.122, 0.088, 0.10),
        (0.552, 0.0, -0.002, 0.086, 0.074, 0.05),
    ]
    add_loft_tracked(torso, 18, lambda y, th, r: (
        (BONE_BODY, BONE_BODY, 0.0),
        SURF_TOP,
        (0.97 + math.cos(th * 3.0 + r * 1.1) * 0.038 + math.sin(th * 5.0 - r * 0.8) * 0.018)
        * (0.82 + 0.18 * smoothstep(0.05, 0.11, y))
        * (1.0 - 0.12 * smoothstep(0.48, 0.55, y))
        * (1.0 - 0.11 * (abs(math.sin(th)) ** 4) * smoothstep(0.28, 0.44, y) * (1.0 - smoothstep(0.44, 0.51, y))),
    ))

    collar = [
        (0.520, 0.0, -0.010, 0.095, 0.082, 0.05),
        (0.556, 0.0, -0.008, 0.094, 0.084, 0.05),
        (0.585, 0.0, -0.012, 0.088, 0.080, 0.05),
    ]
    add_loft_tracked(collar, 14, lambda y, th, r: ((BONE_BODY, BONE_HEAD, smoothstep(0.52, 0.59, y) * 0.35), SURF_TOP, 0.84 + 0.08 * math.cos(th)))

    neck = [
        (0.515, 0.0, -0.010, 0.068, 0.060),
        (0.560, 0.0, -0.004, 0.058, 0.055),
        (0.608, 0.0, 0.002, 0.056, 0.054),
        (0.635, 0.0, 0.006, 0.054, 0.052),
    ]
    add_loft_tracked(neck, 12, lambda y, th, r: ((BONE_BODY, BONE_HEAD, smoothstep(0.52, 0.61, y)), SURF_SKIN, 0.88 + 0.10 * smoothstep(0.52, 0.62, y)))

    head = [
        (0.618, 0.0, 0.022, 0.052, 0.068, 0.08),
        (0.642, 0.0, 0.028, 0.066, 0.086, 0.12),
        (0.678, 0.0, 0.022, 0.074, 0.095, 0.10),
        (0.716, 0.0, 0.016, 0.079, 0.100, 0.08),
        (0.752, 0.0, 0.012, 0.082, 0.102, 0.06),
        (0.788, 0.0, 0.004, 0.080, 0.098, 0.05),
        (0.818, 0.0, -0.004, 0.068, 0.084, 0.04),
        (0.840, 0.0, -0.008, 0.044, 0.056, 0.02),
    ]
    add_loft_tracked(head, 18, lambda y, th, r: ((BONE_HEAD, BONE_HEAD, 0.0), SURF_FACE, 0.85 + 0.15 * smoothstep(0.62, 0.68, y)))

    hair_cap = [
        (0.742, 0.0, -0.016, 0.085, 0.099, 0.06),
        (0.778, 0.0, -0.008, 0.089, 0.107, 0.08),
        (0.814, 0.0, -0.004, 0.081, 0.097, 0.06),
        (0.844, 0.0, -0.008, 0.057, 0.069, 0.04),
        (0.858, 0.0, -0.010, 0.028, 0.036, 0.02),
    ]
    add_loft_tracked(hair_cap, 16, lambda y, th, r: ((BONE_HEAD, BONE_HEAD, 0.0), SURF_HAIR, 0.90 + 0.10 * smoothstep(0.74, 0.85, y)))

    brim = [
        (0.768, 0.0, 0.092, 0.074, 0.078, 0.18),
        (0.778, 0.0, 0.090, 0.078, 0.079, 0.18),
        (0.788, 0.0, 0.080, 0.074, 0.074, 0.15),
    ]
    add_loft_tracked(brim, 12, lambda y, th, r: ((BONE_HEAD, BONE_HEAD, 0.0), SURF_BRIM, 0.95))

    trouser = [
        (-0.822, 0.0, -0.006, 0.058, 0.062, 0.10),
        (-0.785, 0.0, -0.006, 0.064, 0.068, 0.10),
        (-0.690, 0.0, -0.010, 0.068, 0.072, 0.10),
        (-0.585, 0.0, -0.006, 0.076, 0.078, 0.10),
        (-0.485, 0.0, 0.006, 0.074, 0.078, 0.10),
        (-0.427, 0.0, 0.012, 0.076, 0.082, 0.12),
        (-0.355, 0.0, 0.008, 0.082, 0.088, 0.12),
        (-0.245, 0.0, -0.004, 0.092, 0.098, 0.12),
        (-0.145, 0.0, -0.010, 0.102, 0.108, 0.14),
        (-0.045, 0.0, -0.012, 0.106, 0.114, 0.14),
        (0.030, 0.0, -0.012, 0.098, 0.112, 0.12),
    ]
    arm = [
        (-0.125, 0.030, 0.004, 0.042, 0.042, 0.08),
        (-0.095, 0.032, 0.002, 0.046, 0.048, 0.08),
        (-0.020, 0.034, -0.003, 0.054, 0.054, 0.10),
        (0.065, 0.034, -0.002, 0.060, 0.062, 0.10),
        (0.140, 0.030, -0.006, 0.060, 0.060, 0.10),
        (0.175, 0.028, -0.010, 0.062, 0.062, 0.10),
        (0.220, 0.026, -0.010, 0.066, 0.068, 0.10),
        (0.295, 0.022, -0.008, 0.074, 0.074, 0.12),
        (0.375, 0.010, -0.008, 0.080, 0.078, 0.14),
        (0.440, -0.005, -0.006, 0.078, 0.078, 0.14),
        (0.478, -0.028, -0.006, 0.058, 0.072, 0.10),
        (0.496, -0.036, -0.006, 0.036, 0.050, 0.08),
    ]
    hand = [
        (-0.268, 0.034, 0.014, 0.018, 0.024, 0.12),
        (-0.238, 0.036, 0.011, 0.030, 0.036, 0.15),
        (-0.198, 0.035, 0.007, 0.036, 0.046, 0.18),
        (-0.152, 0.030, 0.006, 0.038, 0.046, 0.16),
        (-0.110, 0.030, 0.004, 0.032, 0.034, 0.12),
    ]
    shoe = [
        (-0.068, 0.0, 0.062, 0.058, 0.142, 0.22),
        (-0.042, 0.0, 0.064, 0.062, 0.146, 0.22),
        (-0.024, 0.0, 0.060, 0.059, 0.140, 0.20),
        (0.002, 0.0, 0.046, 0.056, 0.122, 0.18),
        (0.028, 0.0, 0.008, 0.054, 0.082, 0.14),
        (0.058, 0.0, -0.008, 0.050, 0.058, 0.10),
        (0.074, 0.0, -0.006, 0.042, 0.050, 0.08),
    ]

    for side in (-1, 1):
        thigh = BONE_L_THIGH if side < 0 else BONE_R_THIGH
        shin = BONE_L_SHIN if side < 0 else BONE_R_SHIN
        foot = BONE_L_FOOT if side < 0 else BONE_R_FOOT
        uarm = BONE_L_ARM if side < 0 else BONE_R_ARM
        farm = BONE_L_FOREARM if side < 0 else BONE_R_FOREARM

        add_loft_tracked(trouser, 12, lambda y, th, r, tb=thigh, sb=shin: (
            around(-0.02, y, BONE_BODY, tb, 0.13) if y > -0.12 else around(-FEMUR, y, tb, sb, 0.105),
            SURF_BOTTOM,
            (0.96 + math.sin(th * 2.0 + r * 1.15) * 0.035) * (0.86 + 0.14 * smoothstep(-0.82, -0.74, y)),
        ), ox=side * HIP_X)

        add_loft_tracked(arm, 12, lambda y, th, r, ua=uarm, fa=farm: (
            around(0.45, y, BONE_BODY, ua, 0.075) if y > 0.38 else around(SHOULDER_Y - UPPER_ARM, y, ua, fa, 0.082),
            SURF_ARM,
            0.96 + math.cos(th * 3.0 + r * 0.7) * 0.032,
        ), ox=side * SHOULDER_X, mirror=float(side))

        add_loft_tracked(hand, 10, lambda y, th, r, fa=farm: ((fa, fa, 0.0), SURF_SKIN, 0.94), ox=side * SHOULDER_X, mirror=float(side))
        add_loft_tracked(shoe, 12, lambda y, th, r, ft=foot: ((ft, ft, 0.0), SURF_RUBBER if y <= -0.035 else SURF_SHOE, 0.94 + 0.06 * smoothstep(-0.06, 0.04, y)), ox=side * HIP_X, oy=ANKLE_Y)

    bm.verts.ensure_lookup_table()
    bm.verts.index_update()
    bone_uv = bm.loops.layers.uv.new('UVMap')
    cloth_uv = bm.loops.layers.uv.new('UVMap2')
    col_layer = bm.loops.layers.color.new('Color')
    for f in bm.faces:
        for loop in f.loops:
            vi = loop.vert.index
            b0, b1, bw = v_bone[vi]
            reg, sh = v_cloth[vi]
            loop[bone_uv].uv = (b0 / 16.0, b1 / 16.0)
            loop[cloth_uv].uv = (bw, reg / 16.0)
            s = max(0.0, min(1.0, sh / 1.15))
            loop[col_layer] = (s, s, s, 1.0)

    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        v.co = Vector((x, -z, y))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new('MalibuPedestrian')
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True

    mat = bpy.data.materials.new('PedestrianMat')
    mat.use_nodes = True
    mesh.materials.append(mat)
    obj = bpy.data.objects.new('MalibuPedestrian', mesh)
    bpy.context.scene.collection.objects.link(obj)
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_PATH),
        export_format='GLB',
        export_yup=True,
        export_texcoords=True,
        export_vertex_color='ACTIVE',
        export_materials='EXPORT',
    )
    print(f'Exported Malibu Pedestrian ({len(mesh.polygons)} polys) -> {OUT_PATH}', flush=True)


if __name__ == '__main__':
    build_with_colors()
