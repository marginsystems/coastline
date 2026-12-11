import math
import random
from pathlib import Path

import bpy
import numpy as np
from mathutils import Euler, Vector

OUT_PATH = Path(__file__).resolve().parent.parent / 'public' / 'textures' / 'shop-interiors-cycles.jpg'
TILE = 512
COLS = 4
ROWS = 2
SAMPLES = 36


def setup_cycles(scene):
    scene.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.refresh_devices()
    used_gpu = False
    for backend in ('METAL', 'CUDA', 'OPTIX'):
        try:
            prefs.compute_device_type = backend
            prefs.refresh_devices()
            devs = [d for d in prefs.devices if d.type == backend]
            if devs:
                for d in prefs.devices:
                    d.use = (d.type == backend)
                scene.cycles.device = 'GPU'
                used_gpu = True
                break
        except Exception:
            continue
    if not used_gpu:
        scene.cycles.device = 'CPU'
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 4
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Punchy'
    scene.view_settings.exposure = 0.25


def make_mat(name, color, roughness=0.65, metallic=0.0, emission=None, emission_strength=0.0, coat=0.0, transmission=0.0, noise_scale=0.0, noise_amt=0.08):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links
    bsdf = nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*color, 1.0)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    if 'Coat Weight' in bsdf.inputs:
        bsdf.inputs['Coat Weight'].default_value = coat
    if 'Transmission Weight' in bsdf.inputs:
        bsdf.inputs['Transmission Weight'].default_value = transmission
    if emission is not None and emission_strength > 0:
        bsdf.inputs['Emission Color'].default_value = (*emission, 1.0)
        bsdf.inputs['Emission Strength'].default_value = emission_strength
    if noise_scale > 0:
        coord = nodes.new('ShaderNodeTexCoord')
        noise = nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = noise_scale
        noise.inputs['Detail'].default_value = 6.0
        mix = nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        mix.inputs['Factor'].default_value = noise_amt
        mix.inputs[6].default_value = (*color, 1.0)
        dark = tuple(max(0.0, c * 0.68) for c in color)
        mix.inputs[7].default_value = (*dark, 1.0)
        bump = nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = 0.08
        links.new(coord.outputs['Object'], noise.inputs['Vector'])
        links.new(noise.outputs['Fac'], mix.inputs['Factor'])
        links.new(mix.outputs[2], bsdf.inputs['Base Color'])
        links.new(noise.outputs['Fac'], bump.inputs['Height'])
        links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    return mat


def make_tile_mat(name, c1, c2, scale_x=10.0, scale_y=16.0, roughness=0.32):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes, links = nt.nodes, nt.links
    bsdf = nodes.get('Principled BSDF')
    coord = nodes.new('ShaderNodeTexCoord')
    brick = nodes.new('ShaderNodeTexBrick')
    brick.offset = 0.5
    brick.inputs['Scale'].default_value = scale_x
    brick.inputs['Mortar Size'].default_value = 0.025
    brick.inputs['Mortar Smooth'].default_value = 0.1
    brick.inputs['Brick Width'].default_value = 0.5
    brick.inputs['Row Height'].default_value = 0.25
    brick.inputs['Color1'].default_value = (*c1, 1.0)
    brick.inputs['Color2'].default_value = (*c2, 1.0)
    brick.inputs['Mortar'].default_value = (0.18, 0.17, 0.16, 1.0)
    bump = nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.14
    links.new(coord.outputs['Object'], brick.inputs['Vector'])
    links.new(brick.outputs['Color'], bsdf.inputs['Base Color'])
    links.new(brick.outputs['Fac'], bump.inputs['Height'])
    links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    bsdf.inputs['Roughness'].default_value = roughness
    return mat


def add_box(col, name, loc, size, mat, rot=(0, 0, 0), bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    obj.data.materials.append(mat)
    if bevel > 0:
        mod = obj.modifiers.new('Bevel', 'BEVEL')
        mod.width = bevel
        mod.segments = 2
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj


def add_cyl(col, name, loc, radius, depth, mat, rot=(0, 0, 0), verts=20):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj


def add_sphere(col, name, loc, radius, mat, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=radius, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    obj.data.materials.append(mat)
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj


def add_light(col, name, ltype, loc, energy, color, size=1.0, rot=(0, 0, 0)):
    ld = bpy.data.lights.new(name, type=ltype)
    ld.energy = energy
    ld.color = color
    if ltype == 'AREA':
        ld.size = size
    elif ltype == 'POINT':
        ld.shadow_soft_size = size
    obj = bpy.data.objects.new(name, ld)
    obj.location = loc
    obj.rotation_euler = rot
    col.objects.link(obj)
    return obj


def add_room_shell(col, wall_mat, floor_mat, ceil_mat, back_mat=None, width=4.4, depth=4.2, height=3.1):
    add_box(col, 'Floor', (0, depth / 2, -0.05), (width, depth, 0.1), floor_mat)
    add_box(col, 'Ceiling', (0, depth / 2, height + 0.05), (width, depth, 0.1), ceil_mat)
    add_box(col, 'BackWall', (0, depth + 0.05, height / 2), (width, 0.1, height), back_mat or wall_mat)
    add_box(col, 'LeftWall', (-width / 2 - 0.05, depth / 2, height / 2), (0.1, depth, height), wall_mat)
    add_box(col, 'RightWall', (width / 2 + 0.05, depth / 2, height / 2), (0.1, depth, height), wall_mat)


def add_pendant(col, x, y, z, shade_mat, bulb_mat, energy=55, color=(1.0, 0.78, 0.48)):
    cord_h = max(0.2, 3.1 - z - 0.18)
    add_cyl(col, 'Cord', (x, y, z + 0.18 + cord_h / 2), 0.012, cord_h, shade_mat, verts=8)
    bpy.ops.mesh.primitive_cone_add(vertices=20, radius1=0.17, radius2=0.05, depth=0.18, location=(x, y, z + 0.09))
    shade = bpy.context.active_object
    shade.data.materials.append(shade_mat)
    for c in list(shade.users_collection):
        c.objects.unlink(shade)
    col.objects.link(shade)
    add_sphere(col, 'Bulb', (x, y, z - 0.01), 0.048, bulb_mat)
    add_light(col, 'Lamp', 'POINT', (x, y, z - 0.14), energy, color, size=0.14)


def build_cafe(col):
    wall = make_mat('CafeWall', (0.78, 0.71, 0.61), 0.85, noise_scale=7.0, noise_amt=0.12)
    tile = make_tile_mat('CafeTile', (0.86, 0.84, 0.79), (0.80, 0.78, 0.72), scale_x=4.0, roughness=0.25)
    floor = make_mat('CafeFloor', (0.28, 0.19, 0.12), 0.45, noise_scale=12.0, noise_amt=0.18)
    ceil = make_mat('CafeCeil', (0.22, 0.17, 0.13), 0.8)
    walnut = make_mat('Walnut', (0.19, 0.11, 0.06), 0.48, noise_scale=9.0, noise_amt=0.16)
    marble = make_mat('Marble', (0.88, 0.86, 0.82), 0.18, coat=0.4, noise_scale=5.0, noise_amt=0.12)
    chrome = make_mat('Chrome', (0.86, 0.87, 0.89), 0.14, metallic=0.95)
    copper = make_mat('Copper', (0.76, 0.41, 0.22), 0.26, metallic=0.88)
    brass = make_mat('Brass', (0.78, 0.62, 0.28), 0.25, metallic=0.85)
    chalk = make_mat('Chalkboard', (0.04, 0.045, 0.042), 0.92)
    chalk_ink = make_mat('ChalkInk', (0.88, 0.85, 0.76), 0.9, emission=(0.9, 0.86, 0.75), emission_strength=0.15)
    glass = make_mat('CaseGlass', (0.9, 0.96, 0.95), 0.06, transmission=0.88)
    bulb = make_mat('WarmBulb', (1.0, 0.88, 0.65), 0.1, emission=(1.0, 0.82, 0.5), emission_strength=14.0)
    pastry = make_mat('Pastry', (0.68, 0.39, 0.14), 0.52)
    muffin = make_mat('Muffin', (0.34, 0.17, 0.09), 0.65)
    ceramic = make_mat('Ceramic', (0.93, 0.91, 0.86), 0.2, coat=0.5)
    espresso_red = make_mat('EspressoRed', (0.48, 0.07, 0.06), 0.22, coat=0.6)
    leaf = make_mat('PlantLeaf', (0.14, 0.34, 0.12), 0.42)
    pot = make_mat('TerraPot', (0.58, 0.28, 0.16), 0.78)
    kraft = make_mat('KraftBag', (0.52, 0.37, 0.21), 0.84)
    bag_teal = make_mat('BagTeal', (0.14, 0.36, 0.38), 0.72)

    add_room_shell(col, wall, floor, ceil, back_mat=tile)
    for bx in (-1.4, -0.45, 0.45, 1.4):
        add_box(col, 'Beam', (bx, 2.1, 2.98), (0.16, 4.2, 0.18), walnut)

    add_box(col, 'CounterBody', (0.15, 2.35, 0.50), (3.1, 0.78, 1.0), walnut, bevel=0.015)
    for sx in range(-6, 8):
        add_box(col, 'Slat', (0.15 + sx * 0.22, 1.955, 0.5), (0.03, 0.03, 0.92), ceil)
    add_box(col, 'CounterTop', (0.15, 2.35, 1.03), (3.2, 0.86, 0.06), marble, bevel=0.01)
    add_cyl(col, 'FootRail', (0.15, 1.84, 0.14), 0.022, 3.0, brass, rot=(0, math.pi / 2, 0))

    add_box(col, 'EspBase', (-0.65, 2.35, 1.14), (0.78, 0.48, 0.16), chrome, bevel=0.015)
    add_box(col, 'EspBody', (-0.65, 2.42, 1.38), (0.76, 0.36, 0.36), espresso_red, bevel=0.02)
    add_box(col, 'EspTop', (-0.65, 2.40, 1.57), (0.78, 0.40, 0.05), chrome)
    for gx in (-0.84, -0.46):
        add_cyl(col, 'GroupHead', (gx, 2.18, 1.34), 0.055, 0.1, chrome)
        add_cyl(col, 'Portafilter', (gx, 2.08, 1.27), 0.014, 0.16, walnut, rot=(math.pi / 2, 0, 0))
        add_cyl(col, 'Cup', (gx, 2.18, 1.21), 0.04, 0.07, ceramic)
    for cx in range(5):
        add_cyl(col, 'TopCup', (-0.9 + cx * 0.12, 2.42, 1.63), 0.042, 0.075, ceramic)

    add_box(col, 'Grinder', (-1.18, 2.38, 1.24), (0.18, 0.22, 0.36), chrome)
    add_cyl(col, 'Hopper', (-1.18, 2.38, 1.54), 0.10, 0.24, glass)

    add_box(col, 'PastryBase', (0.65, 2.32, 1.09), (1.05, 0.52, 0.08), walnut)
    add_box(col, 'PastryGlass', (0.65, 2.32, 1.32), (1.02, 0.48, 0.40), glass)
    add_box(col, 'PastryShelf', (0.65, 2.34, 1.28), (0.96, 0.38, 0.02), marble)
    for px in range(5):
        add_sphere(col, 'Croissant', (0.28 + px * 0.18, 2.28, 1.17), 0.065, pastry, (1.25, 0.75, 0.58))
        add_sphere(col, 'Muffin', (0.28 + px * 0.18, 2.34, 1.34), 0.058, muffin if px % 2 == 0 else pastry, (1.0, 1.0, 0.85))
    add_light(col, 'CaseGlow', 'AREA', (0.65, 2.32, 1.48), 16, (1.0, 0.86, 0.62), size=0.8)

    add_box(col, 'BackCounter', (0.0, 3.85, 0.50), (3.8, 0.65, 1.0), walnut)
    add_box(col, 'BackTop', (0.0, 3.85, 1.02), (3.85, 0.7, 0.05), marble)
    add_box(col, 'MenuFrame', (-0.25, 4.12, 2.15), (1.75, 0.06, 0.92), walnut)
    add_box(col, 'MenuBoard', (-0.25, 4.09, 2.15), (1.62, 0.03, 0.80), chalk)
    for row in range(5):
        w = 1.25 - (row % 2) * 0.25
        add_box(col, 'MenuLine', (-0.25, 4.07, 2.42 - row * 0.14), (w, 0.01, 0.035), chalk_ink)

    for sy in (1.42, 1.95, 2.48):
        add_box(col, 'Shelf', (1.25, 3.95, sy), (1.35, 0.32, 0.045), walnut)
        for bi in range(6):
            bx = 0.68 + bi * 0.22
            if sy < 1.6:
                add_box(col, 'BeanBag', (bx, 3.92, sy + 0.14), (0.12, 0.08, 0.24), kraft if bi % 2 == 0 else bag_teal)
            else:
                add_cyl(col, 'Jar', (bx, 3.92, sy + 0.11), 0.055, 0.18, ceramic if bi % 3 == 0 else brass)

    add_cyl(col, 'BistroBase', (-1.45, 1.25, 0.37), 0.03, 0.74, chalk)
    add_cyl(col, 'BistroTop', (-1.45, 1.25, 0.75), 0.38, 0.04, marble)
    add_cyl(col, 'TableCup', (-1.38, 1.22, 0.81), 0.04, 0.075, ceramic)

    add_cyl(col, 'PlanterPot', (1.72, 1.35, 0.24), 0.22, 0.48, pot)
    for li in range(8):
        a = li * math.pi / 4
        add_sphere(col, 'Foliage', (1.72 + math.cos(a) * 0.16, 1.35 + math.sin(a) * 0.14, 0.76 + (li % 3) * 0.16), 0.18, leaf, (1.1, 0.9, 0.65))

    for px in (-1.05, 0.10, 1.20):
        add_pendant(col, px, 2.28, 2.22, copper, bulb, energy=115, color=(1.0, 0.74, 0.40))
    add_light(col, 'WindowFill', 'AREA', (0.0, 0.2, 1.8), 42, (0.92, 0.94, 1.0), size=2.6, rot=(math.pi / 2, 0, 0))
    add_light(col, 'WarmBack', 'AREA', (0.0, 3.4, 2.85), 85, (1.0, 0.78, 0.48), size=2.2)


def build_boutique(col):
    wall = make_mat('BoutiqueWall', (0.90, 0.87, 0.82), 0.84, noise_scale=6.0, noise_amt=0.07)
    floor = make_mat('OakFloor', (0.58, 0.44, 0.29), 0.38, noise_scale=14.0, noise_amt=0.14)
    ceil = make_mat('CeilWhite', (0.92, 0.90, 0.87), 0.88)
    brass = make_mat('Brass', (0.82, 0.67, 0.34), 0.2, metallic=0.9)
    black = make_mat('MatteBlack', (0.08, 0.08, 0.09), 0.42, metallic=0.6)
    oak = make_mat('DisplayOak', (0.54, 0.39, 0.24), 0.46)
    bulb = make_mat('TrackBulb', (1.0, 0.94, 0.82), 0.1, emission=(1.0, 0.92, 0.76), emission_strength=16.0)
    fabrics = [
        make_mat('LinenCream', (0.86, 0.82, 0.74), 0.88),
        make_mat('CoastalSage', (0.34, 0.46, 0.38), 0.88),
        make_mat('DenimBlue', (0.18, 0.29, 0.44), 0.86),
        make_mat('Terracotta', (0.64, 0.31, 0.20), 0.88),
        make_mat('CharcoalCoat', (0.14, 0.15, 0.17), 0.85),
        make_mat('SandTan', (0.68, 0.58, 0.44), 0.88),
    ]
    art_blue = make_mat('ArtOcean', (0.16, 0.38, 0.52), 0.5)
    art_sand = make_mat('ArtSand', (0.82, 0.72, 0.56), 0.55)
    mirror = make_mat('Mirror', (0.9, 0.93, 0.94), 0.04, metallic=0.98)

    add_room_shell(col, wall, floor, ceil)
    for rx in (-1.25, 1.25):
        add_cyl(col, 'RackBar', (rx, 2.55, 1.65), 0.018, 1.65, brass, rot=(0, math.pi / 2, 0))
        for side in (-0.8, 0.8):
            add_cyl(col, 'RackLeg', (rx + side, 2.55, 0.825), 0.018, 1.65, brass)
        for i in range(9):
            gx = rx - 0.68 + i * 0.17
            h = 0.78 + (i % 3) * 0.14
            add_box(col, 'Garment', (gx, 2.55, 1.62 - h / 2), (0.09, 0.46, h), fabrics[(i + (1 if rx > 0 else 0)) % len(fabrics)], bevel=0.02)

    add_box(col, 'TableTop', (0.0, 1.65, 0.82), (1.35, 0.72, 0.06), oak, bevel=0.01)
    for lx in (-0.6, 0.6):
        for ly in (-0.3, 0.3):
            add_box(col, 'Leg', (lx, 1.65 + ly, 0.40), (0.05, 0.05, 0.80), black)
    for stack in range(3):
        sx = -0.4 + stack * 0.4
        for layer in range(4):
            add_box(col, 'Folded', (sx, 1.65, 0.88 + layer * 0.055), (0.28, 0.34, 0.048), fabrics[(stack * 2 + layer) % len(fabrics)], bevel=0.01)

    add_box(col, 'ArtFrame', (0.0, 4.12, 1.95), (1.5, 0.06, 1.1), oak)
    add_box(col, 'ArtTop', (0.0, 4.08, 2.15), (1.36, 0.03, 0.52), art_blue)
    add_box(col, 'ArtBot', (0.0, 4.08, 1.72), (1.36, 0.03, 0.38), art_sand)
    add_box(col, 'MirrorFrame', (-1.85, 3.7, 1.08), (0.75, 0.06, 1.95), brass, rot=(0, 0, 0.32))
    add_box(col, 'MirrorGlass', (-1.82, 3.67, 1.08), (0.66, 0.03, 1.84), mirror, rot=(0, 0, 0.32))

    add_box(col, 'TrackRail', (0.0, 2.2, 2.95), (3.4, 0.06, 0.05), black)
    for tx in (-1.3, -0.45, 0.45, 1.3):
        add_cyl(col, 'SpotCan', (tx, 2.2, 2.86), 0.05, 0.14, black, rot=(0.4, 0, 0))
        add_sphere(col, 'SpotBulb', (tx, 2.24, 2.79), 0.035, bulb)
        add_light(col, 'Spot', 'POINT', (tx, 2.35, 2.62), 68, (1.0, 0.91, 0.76), size=0.18)
    add_light(col, 'FrontDay', 'AREA', (0.0, 0.25, 1.75), 140, (0.98, 0.96, 0.94), size=2.8, rot=(math.pi / 2, 0, 0))


def build_hardware(col):
    wall = make_mat('HWWall', (0.76, 0.73, 0.67), 0.88, noise_scale=8.0, noise_amt=0.1)
    peg = make_mat('Pegboard', (0.62, 0.50, 0.34), 0.82, noise_scale=35.0, noise_amt=0.22)
    floor = make_mat('ShopConcrete', (0.44, 0.44, 0.43), 0.68, noise_scale=12.0, noise_amt=0.16)
    steel = make_mat('RackSteel', (0.28, 0.31, 0.34), 0.38, metallic=0.8)
    red = make_mat('RedTool', (0.72, 0.11, 0.09), 0.32, coat=0.4)
    yellow = make_mat('YellowTool', (0.86, 0.64, 0.09), 0.35)
    blue = make_mat('BlueCan', (0.14, 0.36, 0.68), 0.32)
    green = make_mat('GreenCan', (0.18, 0.48, 0.26), 0.34)
    silver = make_mat('TinCan', (0.82, 0.84, 0.86), 0.22, metallic=0.88)
    wood = make_mat('WoodHandle', (0.52, 0.35, 0.18), 0.65)
    tube = make_mat('ShopTube', (0.96, 0.97, 1.0), 0.1, emission=(0.98, 0.96, 0.90), emission_strength=12.0)

    add_room_shell(col, wall, floor, wall)
    add_box(col, 'PegBack', (-0.8, 4.05, 1.65), (2.2, 0.06, 1.9), peg)
    for row in range(3):
        for i in range(6):
            tx = -1.65 + i * 0.34
            tz = 1.05 + row * 0.52
            add_box(col, 'Handle', (tx, 3.98, tz), (0.04, 0.04, 0.30), wood if (i + row) % 2 == 0 else red)
            add_box(col, 'Head', (tx, 3.97, tz + 0.14), (0.16, 0.05, 0.06), steel)

    cans = [red, yellow, blue, green, silver]
    for shelf_y in (0.45, 0.95, 1.45, 1.95, 2.45):
        add_box(col, 'RackShelf', (1.25, 3.55, shelf_y), (1.7, 0.55, 0.04), steel)
        for ci in range(7):
            add_cyl(col, 'PaintCan', (0.55 + ci * 0.23, 3.48, shelf_y + 0.13), 0.085, 0.22, cans[(ci + int(shelf_y * 3)) % len(cans)])
    add_box(col, 'FrontCounter', (-0.35, 1.9, 0.48), (2.4, 0.72, 0.96), wood)
    add_box(col, 'Toolbox', (-0.85, 1.85, 1.12), (0.62, 0.28, 0.30), red, bevel=0.015)
    for bi in range(3):
        add_cyl(col, 'Bucket', (0.35 + bi * 0.34, 1.88, 1.14), 0.14, 0.34, [red, yellow, blue][bi])

    for lx in (-1.0, 1.0):
        add_box(col, 'LightStrip', (lx, 2.3, 2.95), (1.4, 0.18, 0.06), tube)
        add_light(col, 'ShopLamp', 'AREA', (lx, 2.3, 2.82), 115, (1.0, 0.95, 0.88), size=1.4)
    add_light(col, 'FrontDay', 'AREA', (0.0, 0.2, 1.8), 110, (0.96, 0.96, 0.98), size=2.6, rot=(math.pi / 2, 0, 0))


def build_laundromat(col):
    tile = make_tile_mat('LaundTile', (0.88, 0.92, 0.94), (0.82, 0.89, 0.92), scale_x=4.5, roughness=0.22)
    floor = make_tile_mat('LaundFloor', (0.84, 0.86, 0.87), (0.36, 0.48, 0.56), scale_x=2.5, roughness=0.35)
    ceil = make_mat('LaundCeil', (0.92, 0.93, 0.94), 0.85)
    steel = make_mat('WasherSteel', (0.80, 0.83, 0.86), 0.22, metallic=0.86)
    white = make_mat('WasherWhite', (0.92, 0.93, 0.94), 0.28, coat=0.3)
    porthole = make_mat('Porthole', (0.07, 0.13, 0.18), 0.08, coat=0.9)
    rim = make_mat('ChromeRim', (0.88, 0.90, 0.92), 0.14, metallic=0.95)
    aqua = make_mat('AquaStripe', (0.14, 0.48, 0.68), 0.35)
    led = make_mat('LedGreen', (0.2, 0.95, 0.55), 0.1, emission=(0.2, 1.0, 0.6), emission_strength=6.0)
    basket_b = make_mat('BasketBlue', (0.20, 0.46, 0.78), 0.52)
    basket_o = make_mat('BasketOrange', (0.84, 0.42, 0.18), 0.52)
    towel = make_mat('Towel', (0.92, 0.88, 0.78), 0.9)
    tube = make_mat('Tube', (0.94, 0.98, 1.0), 0.1, emission=(0.94, 0.98, 1.0), emission_strength=13.0)

    add_room_shell(col, tile, floor, ceil)
    add_box(col, 'AquaBand', (0.0, 4.10, 2.55), (4.2, 0.04, 0.24), aqua)
    for i in range(4):
        mx = -1.42 + i * 0.95
        add_box(col, 'Washer', (mx, 3.55, 0.55), (0.86, 0.82, 1.1), white if i % 2 == 0 else steel, bevel=0.02)
        add_cyl(col, 'Rim1', (mx, 3.12, 0.52), 0.30, 0.06, rim, rot=(math.pi / 2, 0, 0))
        add_cyl(col, 'Glass1', (mx, 3.10, 0.52), 0.23, 0.05, porthole, rot=(math.pi / 2, 0, 0))
        add_box(col, 'Dryer', (mx, 3.55, 1.68), (0.86, 0.82, 1.08), steel, bevel=0.02)
        add_cyl(col, 'Rim2', (mx, 3.12, 1.66), 0.28, 0.06, rim, rot=(math.pi / 2, 0, 0))
        add_cyl(col, 'Glass2', (mx, 3.10, 1.66), 0.21, 0.05, porthole, rot=(math.pi / 2, 0, 0))
        add_box(col, 'Led', (mx + 0.25, 3.12, 1.02), (0.12, 0.03, 0.05), led)

    add_box(col, 'FoldTable', (0.0, 1.75, 0.82), (2.2, 0.75, 0.06), white)
    for lx in (-0.95, 0.95):
        add_box(col, 'FLeg', (lx, 1.75, 0.41), (0.06, 0.65, 0.82), steel)
    add_cyl(col, 'Basket1', (-0.55, 1.75, 1.02), 0.24, 0.32, basket_b)
    add_box(col, 'TowelStack', (0.45, 1.75, 0.96), (0.42, 0.32, 0.22), towel, bevel=0.02)
    add_cyl(col, 'Basket2', (0.95, 1.75, 1.0), 0.22, 0.28, basket_o)

    for lx in (-1.0, 1.0):
        add_box(col, 'LightPanel', (lx, 2.2, 2.98), (1.5, 0.3, 0.04), tube)
        add_light(col, 'LaundLight', 'AREA', (lx, 2.2, 2.86), 125, (0.94, 0.97, 1.0), size=1.5)
    add_light(col, 'FrontDay', 'AREA', (0.0, 0.2, 1.8), 110, (0.96, 0.98, 1.0), size=2.6, rot=(math.pi / 2, 0, 0))


def build_bakery(col):
    wall = make_tile_mat('BakeryWall', (0.92, 0.84, 0.72), (0.88, 0.78, 0.64), scale_x=4.0, roughness=0.35)
    floor = make_mat('BakeryFloor', (0.45, 0.31, 0.20), 0.55, noise_scale=10.0, noise_amt=0.14)
    wood = make_mat('WarmOak', (0.50, 0.32, 0.16), 0.55, noise_scale=8.0, noise_amt=0.14)
    crust = make_mat('Crust', (0.64, 0.36, 0.12), 0.62, noise_scale=18.0, noise_amt=0.18)
    rye = make_mat('Rye', (0.38, 0.20, 0.09), 0.68)
    cream = make_mat('Icing', (0.96, 0.91, 0.84), 0.28)
    berry = make_mat('Berry', (0.72, 0.14, 0.24), 0.25)
    copper = make_mat('Copper', (0.78, 0.44, 0.22), 0.24, metallic=0.88)
    glass = make_mat('Glass', (0.94, 0.97, 0.96), 0.06, transmission=0.88)
    bulb = make_mat('WarmBulb', (1.0, 0.86, 0.58), 0.1, emission=(1.0, 0.80, 0.45), emission_strength=14.0)

    add_room_shell(col, wall, floor, wood)
    for row in range(4):
        sz = 0.75 + row * 0.52
        add_box(col, 'BreadShelf', (0.0, 3.85, sz), (3.4, 0.48, 0.05), wood)
        for i in range(7):
            bx = -1.35 + i * 0.45
            add_sphere(col, 'Loaf', (bx, 3.80, sz + 0.11), 0.14, crust if (i + row) % 2 == 0 else rye, (1.25, 0.85, 0.62))

    add_box(col, 'CaseBase', (0.0, 2.05, 0.45), (3.1, 0.82, 0.90), wood, bevel=0.015)
    add_box(col, 'CaseGlass', (0.0, 2.05, 1.15), (3.0, 0.72, 0.52), glass)
    for i in range(6):
        cx = -1.15 + i * 0.46
        add_cyl(col, 'Cake', (cx, 2.05, 1.01), 0.14, 0.16, cream if i % 2 == 0 else crust)
        add_cyl(col, 'Top', (cx, 2.05, 1.10), 0.145, 0.03, berry if i % 2 == 0 else cream)
    for px in (-1.1, 0.0, 1.1):
        add_pendant(col, px, 2.05, 2.25, copper, bulb, energy=78)
    add_light(col, 'FrontDay', 'AREA', (0.0, 0.2, 1.8), 110, (1.0, 0.95, 0.88), size=2.6, rot=(math.pi / 2, 0, 0))


def build_surf_bikes(col):
    cedar = make_mat('CedarWall', (0.64, 0.44, 0.25), 0.58, noise_scale=10.0, noise_amt=0.16)
    floor = make_mat('SurfFloor', (0.48, 0.45, 0.40), 0.52, noise_scale=10.0, noise_amt=0.12)
    ceil = make_mat('Ceil', (0.86, 0.85, 0.82), 0.85)
    boards = [
        make_mat('BoardTeal', (0.12, 0.58, 0.66), 0.12, coat=0.9),
        make_mat('BoardCream', (0.94, 0.90, 0.78), 0.12, coat=0.9),
        make_mat('BoardCoral', (0.88, 0.34, 0.22), 0.12, coat=0.9),
        make_mat('BoardGold', (0.90, 0.68, 0.18), 0.12, coat=0.9),
        make_mat('BoardNavy', (0.12, 0.24, 0.46), 0.12, coat=0.9),
    ]
    black = make_mat('Neoprene', (0.07, 0.08, 0.09), 0.68)
    bulb = make_mat('WarmBulb', (1.0, 0.94, 0.82), 0.1, emission=(1.0, 0.92, 0.78), emission_strength=14.0)

    add_room_shell(col, cedar, floor, ceil)
    for i in range(7):
        bx = -1.55 + i * 0.52
        add_sphere(col, 'Surfboard', (bx, 3.65, 1.38), 0.5, boards[i % len(boards)], (0.42, 0.07, 2.25))
    add_box(col, 'BoardRack', (0.0, 3.45, 0.85), (3.6, 0.08, 0.08), cedar)
    for wx in (-1.45, -1.05, -0.65):
        add_cyl(col, 'SuitTorso', (wx, 2.35, 1.48), 0.11, 0.52, black)
        add_cyl(col, 'SuitLegL', (wx - 0.055, 2.35, 0.98), 0.048, 0.56, black)
        add_cyl(col, 'SuitLegR', (wx + 0.055, 2.35, 0.98), 0.048, 0.56, black)
    add_box(col, 'Desk', (0.95, 2.1, 0.50), (1.5, 0.68, 1.0), cedar, bevel=0.015)
    for px in (-1.1, 0.0, 1.1):
        add_pendant(col, px, 2.1, 2.38, black, bulb, energy=105, color=(1.0, 0.86, 0.62))
    add_light(col, 'FrontDay', 'AREA', (0.0, 0.2, 1.8), 55, (0.96, 0.98, 1.0), size=2.6, rot=(math.pi / 2, 0, 0))


def build_books(col):
    wall = make_mat('BookWall', (0.48, 0.36, 0.24), 0.78)
    floor = make_mat('BookFloor', (0.28, 0.18, 0.11), 0.48)
    mahog = make_mat('Mahogany', (0.20, 0.10, 0.06), 0.45)
    brass = make_mat('Brass', (0.82, 0.64, 0.26), 0.22, metallic=0.88)
    green_shade = make_mat('GreenGlass', (0.08, 0.46, 0.24), 0.18, emission=(0.12, 0.48, 0.26), emission_strength=1.4)
    bulb = make_mat('WarmBulb', (1.0, 0.86, 0.56), 0.1, emission=(1.0, 0.84, 0.50), emission_strength=14.0)
    spines = [
        make_mat('BRed', (0.58, 0.14, 0.12), 0.72),
        make_mat('BBlue', (0.14, 0.26, 0.46), 0.72),
        make_mat('BGreen', (0.16, 0.38, 0.24), 0.72),
        make_mat('BGold', (0.78, 0.60, 0.22), 0.72),
        make_mat('BCream', (0.86, 0.82, 0.72), 0.74),
        make_mat('BPlum', (0.38, 0.16, 0.32), 0.72),
    ]
    rng = random.Random(42)
    add_room_shell(col, wall, floor, mahog)
    for row in range(6):
        sz = 0.32 + row * 0.44
        add_box(col, 'BookShelf', (0.0, 3.85, sz), (4.0, 0.42, 0.045), mahog)
        x = -1.85
        while x < 1.82:
            w = rng.uniform(0.055, 0.11)
            h = rng.uniform(0.24, 0.36)
            add_box(col, 'Book', (x + w / 2, 3.82, sz + 0.02 + h / 2), (w - 0.006, 0.24, h), rng.choice(spines))
            x += w
    add_box(col, 'ReadTable', (0.0, 1.85, 0.78), (1.85, 0.85, 0.06), mahog)
    for lx in (-0.78, 0.78):
        add_box(col, 'TLeg', (lx, 1.85, 0.39), (0.07, 0.68, 0.78), mahog)
    add_box(col, 'BankerShade', (-0.45, 1.85, 1.12), (0.28, 0.16, 0.12), green_shade)
    add_cyl(col, 'BankerStem', (-0.45, 1.85, 0.94), 0.02, 0.30, brass)
    add_light(col, 'DeskLamp', 'POINT', (-0.45, 1.85, 1.02), 45, (1.0, 0.82, 0.50), size=0.14)
    for px in (-1.0, 0.9):
        add_pendant(col, px, 2.2, 2.38, brass, bulb, energy=72)
    add_light(col, 'FrontDay', 'AREA', (0.0, 0.2, 1.8), 95, (1.0, 0.95, 0.88), size=2.6, rot=(math.pi / 2, 0, 0))


def build_market(col):
    wall = make_mat('MarketWall', (0.86, 0.82, 0.73), 0.84, noise_scale=6.0, noise_amt=0.1)
    floor = make_mat('MarketFloor', (0.48, 0.45, 0.41), 0.55)
    crate = make_mat('CrateWood', (0.60, 0.42, 0.22), 0.76)
    green_sign = make_mat('MarketGreen', (0.14, 0.38, 0.20), 0.65)
    fruits = [
        make_mat('Orange', (0.92, 0.44, 0.06), 0.45),
        make_mat('AppleRed', (0.76, 0.10, 0.10), 0.28),
        make_mat('LimeGreen', (0.34, 0.64, 0.14), 0.42),
        make_mat('Lemon', (0.94, 0.78, 0.12), 0.40),
        make_mat('BerryFlower', (0.86, 0.34, 0.52), 0.55),
    ]
    bulb = make_mat('WarmBulb', (1.0, 0.90, 0.65), 0.1, emission=(1.0, 0.86, 0.56), emission_strength=14.0)
    copper = make_mat('Shade', (0.18, 0.34, 0.22), 0.45)

    add_room_shell(col, wall, floor, wall)
    add_box(col, 'MarketHeader', (0.0, 4.05, 2.45), (3.8, 0.08, 0.48), green_sign)
    for tier in range(3):
        ty = 1.65 + tier * 0.68
        tz = 0.58 + tier * 0.36
        add_box(col, 'Stand', (0.0, ty, tz / 2), (3.5, 0.62, tz), crate)
        for cx in range(5):
            px = -1.36 + cx * 0.68
            fmat = fruits[(cx + tier * 2) % len(fruits)]
            for fi in range(6):
                add_sphere(col, 'Fruit', (px - 0.18 + (fi % 3) * 0.18, ty - 0.12 + (fi // 3) * 0.22, tz + 0.09), 0.085, fmat)
    for px in (-1.2, 0.0, 1.2):
        add_pendant(col, px, 2.2, 2.38, copper, bulb, energy=85)
    add_light(col, 'FrontDay', 'AREA', (0.0, 0.2, 1.8), 125, (1.0, 0.97, 0.92), size=2.6, rot=(math.pi / 2, 0, 0))


ROOMS = [
    ('cafe', build_cafe),
    ('boutique', build_boutique),
    ('hardware', build_hardware),
    ('laundromat', build_laundromat),
    ('bakery', build_bakery),
    ('surf', build_surf_bikes),
    ('books', build_books),
    ('market', build_market),
]


def main():
    atlas = np.zeros((ROWS * TILE, COLS * TILE, 4), dtype=np.float32)
    tmp_dir = Path('/tmp/coastline_shop_bakes')
    tmp_dir.mkdir(parents=True, exist_ok=True)
    for idx, (name, builder) in enumerate(ROOMS):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        scene = bpy.context.scene
        setup_cycles(scene)
        scene.world = bpy.data.worlds.new('World')
        scene.world.use_nodes = True
        scene.world.node_tree.nodes.get('Background').inputs['Strength'].default_value = 0.08
        col = bpy.data.collections.new(name)
        scene.collection.children.link(col)
        builder(col)
        cam_data = bpy.data.cameras.new('Cam')
        cam_data.lens = 24.0
        cam_data.sensor_width = 36.0
        cam = bpy.data.objects.new('Cam', cam_data)
        cam.location = (0.0, -0.35, 1.48)
        cam.rotation_euler = Euler((math.radians(90.0), 0.0, 0.0), 'XYZ')
        col.objects.link(cam)
        scene.camera = cam
        scene.render.resolution_x = TILE
        scene.render.resolution_y = TILE
        scene.render.resolution_percentage = 100
        scene.render.image_settings.file_format = 'PNG'
        scene.render.image_settings.color_mode = 'RGBA'
        tile_path = tmp_dir / f'{name}.png'
        scene.render.filepath = str(tile_path)
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(str(tile_path))
        pixels = np.empty(TILE * TILE * 4, dtype=np.float32)
        img.pixels.foreach_get(pixels)
        pixels = pixels.reshape((TILE, TILE, 4))
        c = idx % COLS
        r = ROWS - 1 - (idx // COLS)
        atlas[r * TILE:(r + 1) * TILE, c * TILE:(c + 1) * TILE, :] = pixels
        print(f'Rendered Cycles interior tile {idx + 1}/{len(ROOMS)}: {name}', flush=True)

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    bpy.context.scene.view_settings.view_transform = 'Standard'
    bpy.context.scene.view_settings.look = 'None'
    bpy.context.scene.view_settings.exposure = 0.0
    out_img = bpy.data.images.new('ShopInteriorsAtlas', width=COLS * TILE, height=ROWS * TILE, alpha=False)
    out_img.colorspace_settings.name = 'sRGB'
    out_img.pixels.foreach_set(atlas.ravel())
    bpy.context.scene.render.image_settings.file_format = 'JPEG'
    bpy.context.scene.render.image_settings.quality = 92
    out_img.save_render(str(OUT_PATH))
    print(f'Saved Cycles shop interiors atlas -> {OUT_PATH}', flush=True)


if __name__ == '__main__':
    main()
