import math
import random
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

OUT_PATH = Path(__file__).resolve().parent.parent / 'public' / 'models' / 'malibu-palm.glb'


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_bark_material():
    mat = bpy.data.materials.new('PalmBark')
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (0.31, 0.26, 0.21, 1.0)
    bsdf.inputs['Roughness'].default_value = 0.92
    vcol = nt.nodes.new('ShaderNodeVertexColor')
    vcol.layer_name = 'Color'
    nt.links.new(vcol.outputs['Color'], bsdf.inputs['Base Color'])
    return mat


def make_frond_material():
    mat = bpy.data.materials.new('PalmFrond')
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = 0.56
    vcol = nt.nodes.new('ShaderNodeVertexColor')
    vcol.layer_name = 'Color'
    nt.links.new(vcol.outputs['Color'], bsdf.inputs['Base Color'])
    return mat


def make_skirt_material():
    mat = bpy.data.materials.new('PalmSkirt')
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = 0.94
    vcol = nt.nodes.new('ShaderNodeVertexColor')
    vcol.layer_name = 'Color'
    nt.links.new(vcol.outputs['Color'], bsdf.inputs['Base Color'])
    return mat


def trunk_center(t):
    x = math.sin(t * math.pi * 0.92) * 0.42 + (t * t) * 0.18
    y = math.cos(t * math.pi * 0.7) * 0.14 - 0.14
    z = t * 12.2
    return Vector((x, y, z))


def build_trunk(mat):
    bm = bmesh.new()
    rings = 34
    sides = 12
    ring_verts = []
    for i in range(rings + 1):
        t = i / rings
        c = trunk_center(t)
        base_r = 0.36 * ((1.0 - t) ** 1.35) + 0.145
        if t < 0.08:
            base_r += (0.08 - t) * 1.4
        scar = 1.0 + 0.065 * math.sin(t * rings * math.pi * 2.0)
        r = base_r * scar
        row = []
        for s in range(sides):
            a = s / sides * math.pi * 2.0
            n = 1.0 + 0.03 * math.sin(a * 3.0 + t * 19.0)
            v = bm.verts.new((c.x + math.cos(a) * r * n, c.y + math.sin(a) * r * n, c.z))
            row.append((v, t, a))
        ring_verts.append(row)

    for i in range(rings):
        for s in range(sides):
            s2 = (s + 1) % sides
            v0 = ring_verts[i][s][0]
            v1 = ring_verts[i][s2][0]
            v2 = ring_verts[i + 1][s2][0]
            v3 = ring_verts[i + 1][s][0]
            bm.faces.new((v0, v1, v2, v3))

    color_layer = bm.loops.layers.color.new('Color')
    for f in bm.faces:
        for loop in f.loops:
            z = loop.vert.co.z
            t = max(0.0, min(1.0, z / 12.2))
            ring_groove = 0.5 + 0.5 * math.sin(t * 145.0)
            ao = 0.62 + 0.38 * (1.0 - math.exp(-t * 5.0))
            crown_ao = 1.0 - 0.36 * max(0.0, (t - 0.85) / 0.15)
            shade = ao * crown_ao * (0.86 + 0.18 * ring_groove)
            r = (0.31 + 0.05 * t) * shade
            g = (0.26 + 0.04 * t) * shade
            b = (0.21 + 0.03 * t) * shade
            loop[color_layer] = (r, g, b, 1.0)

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
    rng = random.Random(101)
    shingles = 22
    for i in range(shingles):
        a = (i / shingles) * math.pi * 2.0 + rng.uniform(-0.08, 0.08)
        tier = (i % 3) * 0.34
        z0 = top.z - tier
        drop = rng.uniform(0.95, 1.45)
        w = rng.uniform(0.24, 0.34)
        out = 0.24 + tier * 0.08
        ca, sa = math.cos(a), math.sin(a)
        tx, ty = -sa, ca
        p0 = Vector((top.x + ca * 0.16 - tx * w * 0.35, top.y + sa * 0.16 - ty * w * 0.35, z0))
        p1 = Vector((top.x + ca * 0.16 + tx * w * 0.35, top.y + sa * 0.16 + ty * w * 0.35, z0))
        p2 = Vector((top.x + ca * (out + 0.22) + tx * w * 0.55, top.y + sa * (out + 0.22) + ty * w * 0.55, z0 - drop * 0.65))
        p3 = Vector((top.x + ca * (out + 0.22) - tx * w * 0.55, top.y + sa * (out + 0.22) - ty * w * 0.55, z0 - drop * 0.65))
        tip = Vector((top.x + ca * (out + 0.08), top.y + sa * (out + 0.08), z0 - drop))
        v0, v1, v2, v3, vt = [bm.verts.new(p) for p in (p0, p1, p2, p3, tip)]
        bm.faces.new((v0, v1, v2, v3))
        bm.faces.new((v3, v2, vt))

    color_layer = bm.loops.layers.color.new('Color')
    for f in bm.faces:
        tint = 0.85 + (hash(f.index) % 25) * 0.01
        for loop in f.loops:
            dz = max(0.0, min(1.0, (top.z - loop.vert.co.z) / 1.8))
            s = (0.72 + 0.28 * dz) * tint
            loop[color_layer] = (0.44 * s, 0.34 * s, 0.21 * s, 1.0)

    mesh = bpy.data.meshes.new('PalmSkirt')
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new('PalmSkirt', mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def build_fronds(mat):
    bm = bmesh.new()
    crown = trunk_center(1.0)
    rng = random.Random(77)
    tiers = [
        (5, 0.72, 1.85, 0.35, 0.25),
        (8, 0.36, 2.55, 0.62, 0.05),
        (9, 0.02, 2.75, 0.88, -0.18),
    ]
    for tier_idx, (count, lift_pitch, length, droop, z_off) in enumerate(tiers):
        for i in range(count):
            az = (i / count) * math.pi * 2.0 + tier_idx * 0.42 + rng.uniform(-0.14, 0.14)
            ca, sa = math.cos(az), math.sin(az)
            fwd = Vector((ca, sa, 0.0))
            side = Vector((-sa, ca, 0.0))
            up = Vector((0.0, 0.0, 1.0))
            origin = crown + Vector((0.0, 0.0, z_off))
            petiole_len = length * 0.56
            p_end = origin + fwd * (petiole_len * math.cos(lift_pitch)) + up * (petiole_len * math.sin(lift_pitch))
            p_mid = origin.lerp(p_end, 0.5) + up * 0.14

            pw = 0.045
            v_s0 = bm.verts.new(origin - side * pw)
            v_s1 = bm.verts.new(origin + side * pw)
            v_m0 = bm.verts.new(p_mid - side * (pw * 0.7))
            v_m1 = bm.verts.new(p_mid + side * (pw * 0.7))
            v_e0 = bm.verts.new(p_end - side * (pw * 0.5))
            v_e1 = bm.verts.new(p_end + side * (pw * 0.5))
            bm.faces.new((v_s0, v_s1, v_m1, v_m0))
            bm.faces.new((v_m0, v_m1, v_e1, v_e0))

            leaflets = 13
            fan_radius = length * 0.58
            for li in range(leaflets):
                u = (li / (leaflets - 1)) * 2.0 - 1.0
                spread_angle = u * 1.18
                ldir = (fwd * math.cos(spread_angle) + side * math.sin(spread_angle)).normalized()
                lside = Vector((-ldir.y, ldir.x, 0.0))
                llen = fan_radius * (1.0 - 0.34 * (u * u)) * rng.uniform(0.92, 1.08)
                lwidth = 0.095 * (1.0 - 0.2 * abs(u))
                pitch_here = lift_pitch - 0.25 * (u * u)
                p0 = p_end
                p1 = p0 + ldir * (llen * 0.48) + up * (llen * 0.48 * math.sin(pitch_here) + 0.06)
                p2 = p0 + ldir * llen + up * (llen * math.sin(pitch_here) - droop * (0.45 + 0.55 * abs(u)))

                va = bm.verts.new(p0 - lside * (lwidth * 0.45))
                vb = bm.verts.new(p0 + lside * (lwidth * 0.45))
                vc_l = bm.verts.new(p1 - lside * lwidth + up * 0.025)
                vc_m = bm.verts.new(p1 + up * 0.055)
                vc_r = bm.verts.new(p1 + lside * lwidth + up * 0.025)
                vt = bm.verts.new(p2)
                bm.faces.new((va, vc_m, vc_l))
                bm.faces.new((va, vb, vc_m))
                bm.faces.new((vb, vc_r, vc_m))
                bm.faces.new((vc_l, vc_m, vt))
                bm.faces.new((vc_m, vc_r, vt))

    color_layer = bm.loops.layers.color.new('Color')
    for f in bm.faces:
        sun_bias = 0.84 + 0.28 * max(0.0, f.normal.z)
        for loop in f.loops:
            dist = (loop.vert.co - crown).length
            radial = max(0.0, min(1.0, dist / 2.8))
            inner_ao = 0.56 + 0.44 * radial
            dry_tip = max(0.0, (radial - 0.72) / 0.28)
            r = (0.14 + 0.16 * radial + 0.15 * dry_tip) * inner_ao * sun_bias
            g = (0.28 + 0.18 * radial + 0.04 * dry_tip) * inner_ao * sun_bias
            b = (0.08 + 0.05 * radial) * inner_ao * sun_bias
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
    bark = make_bark_material()
    skirt = make_skirt_material()
    frond = make_frond_material()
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
