import math
import random
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

OUT_PATH = Path(__file__).resolve().parent.parent / 'public' / 'models' / 'malibu-palm.glb'


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(name, base_color, roughness):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*base_color, 1.0)
    bsdf.inputs['Roughness'].default_value = roughness
    vcol = nt.nodes.new('ShaderNodeVertexColor')
    vcol.layer_name = 'Color'
    nt.links.new(vcol.outputs['Color'], bsdf.inputs['Base Color'])
    return mat


def trunk_center(t):
    x = math.sin(t * math.pi * 0.94) * 0.48 + (t * t) * 0.22
    y = math.cos(t * math.pi * 0.72) * 0.16 - 0.16
    z = t * 12.6
    return Vector((x, y, z))


def build_trunk(mat):
    bm = bmesh.new()
    rings = 44
    sides = 18
    ring_verts = []
    for i in range(rings + 1):
        t = i / rings
        c = trunk_center(t)
        base_r = 0.34 * ((1.0 - t) ** 1.28) + 0.165
        if t < 0.09:
            flare = (0.09 - t) / 0.09
            base_r += 0.13 * (flare * flare)
        ring_wave = 1.0 + 0.048 * math.sin(t * 29.0 * math.pi + 0.5)
        row = []
        for s in range(sides):
            a = s / sides * math.pi * 2.0
            diamond = 1.0 + 0.032 * math.sin(a * 6.0 + t * 88.0) * math.sin(a * 6.0 - t * 88.0)
            root_flute = 1.0 + (0.07 * max(0.0, 1.0 - t / 0.12)) * math.sin(a * 5.0)
            r = base_r * ring_wave * diamond * root_flute
            v = bm.verts.new((c.x + math.cos(a) * r, c.y + math.sin(a) * r, c.z))
            row.append((v, t, s / sides))
        ring_verts.append(row)

    uv_layer = bm.loops.layers.uv.new('UVMap')
    color_layer = bm.loops.layers.color.new('Color')

    for i in range(rings):
        for s in range(sides):
            s2 = (s + 1) % sides
            v0, t0, u0 = ring_verts[i][s]
            v1, _, u1 = ring_verts[i][s2]
            v2, t1, _ = ring_verts[i + 1][s2]
            v3, _, _ = ring_verts[i + 1][s]
            u1_wrap = 1.0 if s2 == 0 else u1
            f = bm.faces.new((v0, v1, v2, v3))
            uvs = [(u0, t0 * 12.6), (u1_wrap, t0 * 12.6), (u1_wrap, t1 * 12.6), (u0, t1 * 12.6)]
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv

    for f in bm.faces:
        for loop in f.loops:
            u, z = loop[uv_layer].uv
            t = max(0.0, min(1.0, z / 12.6))
            ring_groove = 0.5 + 0.5 * math.sin(t * 175.0)
            cross_scar = 0.5 + 0.5 * math.sin(u * math.pi * 12.0 + t * 92.0) * math.sin(u * math.pi * 12.0 - t * 92.0)
            root_ao = 0.60 + 0.40 * (1.0 - math.exp(-t * 5.2))
            crown_ao = 1.0 - 0.42 * max(0.0, (t - 0.84) / 0.16)
            weather_grey = math.sin(t * math.pi) * 0.45
            shade = root_ao * crown_ao * (0.82 + 0.16 * ring_groove + 0.10 * cross_scar)
            r = (0.33 + 0.09 * weather_grey) * shade
            g = (0.29 + 0.09 * weather_grey) * shade
            b = (0.24 + 0.09 * weather_grey) * shade
            loop[color_layer] = (min(1.0, r), min(1.0, g), min(1.0, b), 1.0)

    mesh = bpy.data.meshes.new('PalmTrunk')
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    mesh.materials.append(mat)
    obj = bpy.data.objects.new('PalmTrunk', mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def build_skirt(mat):
    bm = bmesh.new()
    top = trunk_center(0.955)
    rng = random.Random(107)
    uv_layer = bm.loops.layers.uv.new('UVMap')
    color_layer = bm.loops.layers.color.new('Color')

    shingles = 36
    for i in range(shingles):
        tier_idx = i % 3
        a = (i / shingles) * math.pi * 2.0 + tier_idx * 0.19 + rng.uniform(-0.07, 0.07)
        tier = tier_idx * 0.36
        z0 = top.z - tier + rng.uniform(-0.05, 0.05)
        drop = rng.uniform(1.05, 1.65)
        w = rng.uniform(0.24, 0.36)
        out = 0.22 + tier * 0.06
        ca, sa = math.cos(a), math.sin(a)
        tx, ty = -sa, ca
        base_r = 0.16

        p0_l = Vector((top.x + ca * base_r - tx * w * 0.34, top.y + sa * base_r - ty * w * 0.34, z0))
        p0_m = Vector((top.x + ca * (base_r + 0.04), top.y + sa * (base_r + 0.04), z0))
        p0_r = Vector((top.x + ca * base_r + tx * w * 0.34, top.y + sa * base_r + ty * w * 0.34, z0))

        mid_out = out + 0.28
        p1_l = Vector((top.x + ca * mid_out - tx * w * 0.62, top.y + sa * mid_out - ty * w * 0.62, z0 - drop * 0.48))
        p1_m = Vector((top.x + ca * (mid_out + 0.06), top.y + sa * (mid_out + 0.06), z0 - drop * 0.46))
        p1_r = Vector((top.x + ca * mid_out + tx * w * 0.62, top.y + sa * mid_out + ty * w * 0.62, z0 - drop * 0.48))

        tip_out = out + 0.14
        p2_l = Vector((top.x + ca * tip_out - tx * w * 0.26, top.y + sa * tip_out - ty * w * 0.26, z0 - drop * 0.92))
        p2_m = Vector((top.x + ca * (tip_out + 0.03), top.y + sa * (tip_out + 0.03), z0 - drop * 1.04))
        p2_r = Vector((top.x + ca * tip_out + tx * w * 0.26, top.y + sa * tip_out + ty * w * 0.26, z0 - drop * 0.90))

        v = [bm.verts.new(p) for p in (p0_l, p0_m, p0_r, p1_l, p1_m, p1_r, p2_l, p2_m, p2_r)]
        quads = [
            ((v[0], v[1], v[4], v[3]), ((0.0, 0.0), (0.5, 0.0), (0.5, 0.5), (0.0, 0.5))),
            ((v[1], v[2], v[5], v[4]), ((0.5, 0.0), (1.0, 0.0), (1.0, 0.5), (0.5, 0.5))),
            ((v[3], v[4], v[7], v[6]), ((0.0, 0.5), (0.5, 0.5), (0.5, 1.0), (0.0, 1.0))),
            ((v[4], v[5], v[8], v[7]), ((0.5, 0.5), (1.0, 0.5), (1.0, 1.0), (0.5, 1.0))),
        ]
        tint = rng.uniform(0.80, 1.12)
        for verts, uvs in quads:
            f = bm.faces.new(verts)
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
                dz = max(0.0, min(1.0, (top.z - loop.vert.co.z) / 2.2))
                rib = 0.88 + 0.18 * (1.0 - abs(uv[0] - 0.5) * 2.0)
                s = (0.58 + 0.42 * dz) * tint * rib
                loop[color_layer] = (min(1.0, 0.44 * s), min(1.0, 0.34 * s), min(1.0, 0.21 * s), 1.0)

    mesh = bpy.data.meshes.new('PalmSkirt')
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    mesh.materials.append(mat)
    obj = bpy.data.objects.new('PalmSkirt', mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def build_fronds(mat):
    bm = bmesh.new()
    crown = trunk_center(1.0)
    rng = random.Random(83)
    uv_layer = bm.loops.layers.uv.new('UVMap')
    color_layer = bm.loops.layers.color.new('Color')

    tiers = [
        (5, 0.92, 2.05, 0.28, 0.30, 0.0),
        (9, 0.48, 2.80, 0.62, 0.14, 0.12),
        (11, 0.12, 3.12, 0.96, -0.06, 0.24),
        (9, -0.18, 2.88, 1.18, -0.26, 0.48),
    ]

    for tier_idx, (count, lift_pitch, length, droop, z_off, age_bronze) in enumerate(tiers):
        for i in range(count):
            az = (i / count) * math.pi * 2.0 + tier_idx * 0.47 + rng.uniform(-0.14, 0.14)
            ca, sa = math.cos(az), math.sin(az)
            fwd = Vector((ca, sa, 0.0))
            side = Vector((-sa, ca, 0.0))
            up = Vector((0.0, 0.0, 1.0))
            origin = crown + Vector((0.0, 0.0, z_off))
            frond_len = length * rng.uniform(0.92, 1.08)
            petiole_len = frond_len * 0.50
            pitch_j = lift_pitch + rng.uniform(-0.08, 0.08)

            p_q1 = origin + fwd * (petiole_len * 0.45 * math.cos(pitch_j)) + up * (petiole_len * 0.45 * math.sin(pitch_j) + 0.10)
            p_end = origin + fwd * (petiole_len * math.cos(pitch_j)) + up * (petiole_len * math.sin(pitch_j) - droop * 0.10)

            pw = 0.052
            vs0 = bm.verts.new(origin - side * pw)
            vs1 = bm.verts.new(origin + side * pw)
            vm0 = bm.verts.new(p_q1 - side * (pw * 0.72))
            vm1 = bm.verts.new(p_q1 + side * (pw * 0.72))
            ve0 = bm.verts.new(p_end - side * (pw * 0.48))
            ve1 = bm.verts.new(p_end + side * (pw * 0.48))
            for q in ((vs0, vs1, vm1, vm0), (vm0, vm1, ve1, ve0)):
                f = bm.faces.new(q)
                for loop in f.loops:
                    loop[uv_layer].uv = (0.5, 0.08)
                    loop[color_layer] = (0.22, 0.28, 0.12, 1.0)

            leaflets = 15
            fan_radius = frond_len * 0.62
            frond_var = rng.uniform(0.90, 1.12)
            for li in range(leaflets):
                u = (li / (leaflets - 1)) * 2.0 - 1.0
                spread_angle = u * 1.32
                ldir = (fwd * math.cos(spread_angle) + side * math.sin(spread_angle)).normalized()
                lside = Vector((-ldir.y, ldir.x, 0.0))
                llen = fan_radius * (1.0 - 0.30 * (u * u)) * rng.uniform(0.91, 1.09)
                lwidth = 0.088 * (1.0 - 0.24 * abs(u))
                pitch_here = pitch_j - 0.24 * (u * u) - 0.06
                curl = rng.uniform(-0.07, 0.07)

                p0 = p_end
                p1 = p0 + ldir * (llen * 0.36) + up * (llen * 0.36 * math.sin(pitch_here) + 0.09)
                p2 = p0 + ldir * (llen * 0.72) + up * (llen * 0.72 * math.sin(pitch_here) - droop * (0.26 + 0.32 * abs(u))) + lside * (curl * 0.5)
                p3 = p0 + ldir * (llen * 0.96) + up * (llen * math.sin(pitch_here) - droop * (0.68 + 0.65 * abs(u))) + lside * curl

                va = bm.verts.new(p0 - lside * (lwidth * 0.38))
                vb = bm.verts.new(p0 + lside * (lwidth * 0.38))
                v1l = bm.verts.new(p1 - lside * lwidth + up * 0.02)
                v1m = bm.verts.new(p1 + up * 0.068)
                v1r = bm.verts.new(p1 + lside * lwidth + up * 0.02)
                v2l = bm.verts.new(p2 - lside * (lwidth * 0.74) - up * 0.01)
                v2m = bm.verts.new(p2 + up * 0.036)
                v2r = bm.verts.new(p2 + lside * (lwidth * 0.74) - up * 0.01)
                vt = bm.verts.new(p3)

                tris_and_uvs = [
                    ((va, v1m, v1l), ((0.2, 0.0), (0.5, 0.36), (0.0, 0.36))),
                    ((va, vb, v1m), ((0.2, 0.0), (0.8, 0.0), (0.5, 0.36))),
                    ((vb, v1r, v1m), ((0.8, 0.0), (1.0, 0.36), (0.5, 0.36))),
                    ((v1l, v1m, v2m, v2l), ((0.0, 0.36), (0.5, 0.36), (0.5, 0.72), (0.0, 0.72))),
                    ((v1m, v1r, v2r, v2m), ((0.5, 0.36), (1.0, 0.36), (1.0, 0.72), (0.5, 0.72))),
                    ((v2l, v2m, vt), ((0.0, 0.72), (0.5, 0.72), (0.5, 1.0))),
                    ((v2m, v2r, vt), ((0.5, 0.72), (1.0, 0.72), (0.5, 1.0))),
                ]
                for verts, uvs in tris_and_uvs:
                    f = bm.faces.new(verts)
                    for loop, uv in zip(f.loops, uvs):
                        loop[uv_layer].uv = uv
                        radial = uv[1]
                        pleat = 0.88 + 0.20 * (1.0 - abs(uv[0] - 0.5) * 2.0)
                        inner_ao = 0.48 + 0.52 * radial
                        dry_tip = max(0.0, (radial - 0.68) / 0.32)
                        young_lift = 1.0 - min(1.0, tier_idx / 3.0)
                        bronze = age_bronze * (0.45 + 0.55 * radial) + dry_tip * 0.38
                        r = (0.14 + 0.14 * young_lift + 0.14 * radial + 0.24 * bronze) * inner_ao * pleat * frond_var
                        g = (0.28 + 0.15 * young_lift + 0.16 * radial + 0.05 * bronze) * inner_ao * pleat * frond_var
                        b = (0.07 + 0.04 * radial + 0.03 * bronze) * inner_ao * pleat * frond_var
                        loop[color_layer] = (min(1.0, r), min(1.0, g), min(1.0, b), 1.0)

    mesh = bpy.data.meshes.new('PalmCrown')
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    mesh.materials.append(mat)
    obj = bpy.data.objects.new('PalmCrown', mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def main():
    clear_scene()
    bark = make_material('PalmBark', (0.33, 0.29, 0.24), 0.92)
    skirt = make_material('PalmSkirt', (0.44, 0.34, 0.21), 0.94)
    frond = make_material('PalmFrond', (0.24, 0.38, 0.12), 0.38)
    build_trunk(bark)
    build_skirt(skirt)
    build_fronds(frond)
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_PATH),
        export_format='GLB',
        export_yup=True,
        export_vertex_color='ACTIVE',
        export_materials='EXPORT',
    )
    print(f'Exported Malibu California Fan Palm -> {OUT_PATH}', flush=True)


if __name__ == '__main__':
    main()
