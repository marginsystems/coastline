from dataclasses import dataclass
from pathlib import Path

import bpy


BRUSHED = (0.86, 0.88, 0.92)
PAINT_DEFAULT = (0.48, 0.53, 0.6)
CALIPER_RED = (0.42, 0.025, 0.018)
GUNMETAL_ALLOY = (0.34, 0.36, 0.4)
AMBER = (0.95, 0.32, 0.02)


def material(name: str, color: tuple[float, float, float], metallic: float, roughness: float, emission: float = 0.0, coat: float = 0.0, coat_roughness: float = 0.04) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if coat > 0.0:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = coat_roughness
    if emission > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*color, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission
    return mat


@dataclass
class Mats:
    paint: bpy.types.Material
    glass: bpy.types.Material
    trim: bpy.types.Material
    leather: bpy.types.Material
    panel_gap: bpy.types.Material
    tyre: bpy.types.Material
    rotor: bpy.types.Material
    rim: bpy.types.Material
    disc: bpy.types.Material
    caliper: bpy.types.Material
    headlight: bpy.types.Material
    taillight: bpy.types.Material
    brake_lens: bpy.types.Material
    rear_indicator: bpy.types.Material
    reverse_light: bpy.types.Material
    carbon_spoiler: bpy.types.Material
    cargo_carpet: bpy.types.Material
    cargo_lamp: bpy.types.Material
    chrome: bpy.types.Material
    emblem: bpy.types.Material
    decal: bpy.types.Material
    plate_front: bpy.types.Material
    plate_rear: bpy.types.Material
    plate_lamp: bpy.types.Material
    rear_reflector: bpy.types.Material
    accent: bpy.types.Material
    marker: bpy.types.Material


def image_node(mat: bpy.types.Material, path: Path) -> bpy.types.ShaderNodeTexImage:
    node = mat.node_tree.nodes.new("ShaderNodeTexImage")
    node.image = bpy.data.images.load(str(path), check_existing=True)
    node.image.alpha_mode = "STRAIGHT"
    node.extension = "EXTEND"
    return node


def textured(name: str, path: Path, metallic: float, roughness: float, alpha: bool = False) -> bpy.types.Material:
    mat = material(name, (1.0, 1.0, 1.0), metallic, roughness)
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    node = image_node(mat, path)
    mat.node_tree.links.new(node.outputs["Color"], bsdf.inputs["Base Color"])
    if alpha:
        mat.node_tree.links.new(node.outputs["Alpha"], bsdf.inputs["Alpha"])
        mat.surface_render_method = "BLENDED"
    return mat


def red_lamp(name: str, files: dict[str, Path], intensity: float) -> bpy.types.Material:
    mat = mapped_surface(name, files["tail_lens"], files["tail_normal"], 0.0, 0.36, 0.72)
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    mask = image_node(mat, files["tail_glow"])
    mat.node_tree.links.new(mask.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = intensity
    bsdf.inputs["Coat Weight"].default_value = 0.23
    bsdf.inputs["Coat Roughness"].default_value = 0.32
    return mat


def headlight_lens(path: Path) -> bpy.types.Material:
    mat = textured("Headlight", path, 0.12, 0.23)
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    texture = next(n for n in mat.node_tree.nodes if n.type == "TEX_IMAGE")
    bsdf.inputs["Emission Strength"].default_value = 2.1
    mat.node_tree.links.new(texture.outputs["Color"], bsdf.inputs["Emission Color"])
    return mat


def mapped_surface(name: str, colour_path: Path, normal_path: Path, metallic: float, roughness: float, detail_strength: float) -> bpy.types.Material:
    mat = textured(name, colour_path, metallic, roughness)
    surface_relief(mat, normal_path, detail_strength)
    return mat


def surface_relief(mat: bpy.types.Material, normal_path: Path, detail_strength: float) -> bpy.types.Material:
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    image = image_node(mat, normal_path)
    image.image.colorspace_settings.name = "Non-Color"
    normal = nodes.new("ShaderNodeNormalMap")
    normal.inputs["Strength"].default_value = detail_strength
    links.new(image.outputs["Color"], normal.inputs["Color"])
    links.new(normal.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def clear_coat(mat: bpy.types.Material, weight: float, roughness: float) -> bpy.types.Material:
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Coat Weight"].default_value = weight
    bsdf.inputs["Coat Roughness"].default_value = roughness
    return mat


def rear_insert(name: str, files: dict[str, Path], image: str, lit: bool = False) -> bpy.types.Material:
    mat = clear_coat(mapped_surface(name, files[image], files[f"{image}_normal"], 0.0, 0.32, 0.92), 0.30, 0.29)
    if lit:
        bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        glow = image_node(mat, files["rear_reverse_glow"])
        mat.node_tree.links.new(glow.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = 0.02
    return mat


def spoiler_carbon(files: dict[str, Path]) -> bpy.types.Material:
    mat = clear_coat(mapped_surface("CarbonSpoiler", files["carbon"], files["carbon_normal"], 0.20, 0.36, 0.75), 0.78, 0.24)
    for node in mat.node_tree.nodes:
        if node.type == "TEX_IMAGE":
            node.extension = "REPEAT"
    return mat


def make_materials(files: dict[str, Path]) -> Mats:
    return Mats(
        paint=material("Paint", PAINT_DEFAULT, 0.45, 0.24, coat=1.0, coat_roughness=0.04),
        glass=material("Glass", (0.008, 0.013, 0.018), 0.0, 0.04, coat=1.0, coat_roughness=0.03),
        trim=material("Trim", (0.018, 0.019, 0.022), 0.08, 0.48),
        leather=material("Leather", (0.036, 0.035, 0.038), 0.02, 0.62, coat=0.12, coat_roughness=0.42),
        panel_gap=material("PanelGap", (0.13, 0.145, 0.17), 0.12, 0.38),
        tyre=mapped_surface("Tyre", files["tyre_rubber"], files["tyre_normal"], 0.02, 0.84, 0.8),
        rotor=mapped_surface("BrakeRotor", files["rotor_steel"], files["rotor_normal"], 0.78, 0.38, 0.65),
        rim=material("Rim", GUNMETAL_ALLOY, 0.92, 0.24),
        disc=material("Disc", (0.28, 0.27, 0.26), 0.85, 0.44),
        caliper=material("Caliper", CALIPER_RED, 0.25, 0.34),
        headlight=headlight_lens(files["head_lens"]),
        taillight=red_lamp("Taillight", files, 0.68),
        brake_lens=red_lamp("BrakeLens", files, 0.02),
        rear_indicator=rear_insert("RearIndicator", files, "rear_amber"),
        reverse_light=rear_insert("ReverseLight", files, "rear_reverse", lit=True),
        carbon_spoiler=spoiler_carbon(files),
        cargo_carpet=textured("CargoCarpet", files["cargo_carpet"], 0.0, 0.94),
        cargo_lamp=material("CargoLampLens", (0.65, 0.56, 0.42), 0.0, 0.43),
        chrome=material("Chrome", (0.86, 0.88, 0.92), 1.0, 0.22),
        emblem=textured("Emblem", files["emblem"], 0.35, 0.22),
        decal=textured("Decal", files["decals"], 0.0, 0.36, alpha=True),
        plate_front=mapped_surface("PlateFront", files["plate_front"], files["plate_normal"], 0.03, 0.41, 0.51),
        plate_rear=mapped_surface("PlateRear", files["plate_rear"], files["plate_normal"], 0.03, 0.41, 0.51),
        plate_lamp=material("PlateLamp", (0.73, 0.69, 0.58), 0.04, 0.38, emission=0.42),
        rear_reflector=material("RearReflector", (0.19, 0.012, 0.008), 0.04, 0.33, coat=0.38, coat_roughness=0.23),
        accent=material("Accent", BRUSHED, 0.96, 0.22),
        marker=material("Marker", AMBER, 0.0, 0.24),
    )
