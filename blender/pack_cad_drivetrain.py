import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

MATERIALS = {
    "CAD_FrameSteel": ((0.14, 0.15, 0.18, 1.0), 0.78, 0.42),
    "CAD_CastAluminum": ((0.56, 0.58, 0.61, 1.0), 0.88, 0.34),
    "CAD_ValveCoverRed": ((0.72, 0.09, 0.08, 1.0), 0.42, 0.24),
    "CAD_MachinedAlloy": ((0.78, 0.81, 0.85, 1.0), 0.94, 0.20),
    "CAD_ExhaustHot": ((0.52, 0.42, 0.34, 1.0), 0.86, 0.32),
    "CAD_CoiloverGold": ((0.88, 0.64, 0.10, 1.0), 0.82, 0.22),
    "CAD_RadiatorCopper": ((0.64, 0.36, 0.20, 1.0), 0.85, 0.34),
    "CAD_RubberDark": ((0.09, 0.095, 0.11, 1.0), 0.15, 0.72),
    "CAD_GearBronze": ((0.76, 0.56, 0.22, 1.0), 0.92, 0.22),
}


def make_material(name: str):
    color, metallic, roughness = MATERIALS[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = color
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
    return mat


def main() -> None:
    args = sys.argv[sys.argv.index("--") + 1 :]
    cad_dir = Path(args[0]).resolve()
    out_glb = Path(args[1]).resolve()
    render_dir = Path(args[2]).resolve() if len(args) > 2 else None

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    manifest = json.loads((cad_dir / "manifest.json").read_text())
    mats = {name: make_material(name) for name in MATERIALS}

    susp_groups = {}
    for item in manifest:
        name = item["name"]
        stl_path = cad_dir / item["stl"]
        bpy.ops.wm.stl_import(filepath=str(stl_path), global_scale=0.001)
        obj = bpy.context.active_object
        obj.name = name
        px, py, pz = item["pivot_mm"]
        obj.location = (px * 0.001, py * 0.001, pz * 0.001)
        obj.data.materials.clear()
        obj.data.materials.append(mats[item["material"]])
        for poly in obj.data.polygons:
            poly.use_smooth = False
        if name.startswith("CAD_Susp"):
            susp_groups[name[-2:]] = obj

    for item in manifest:
        name = item["name"]
        if name.startswith("CAD_Coil"):
            corner = name[-2:]
            coil = bpy.data.objects.get(name)
            susp = susp_groups.get(corner)
            if coil and susp:
                coil.parent = susp
                coil.matrix_parent_inverse.identity()
                coil.location = (0.0, 0.0, 0.0)

    total_tris = sum(len(o.data.polygons) for o in bpy.context.scene.objects if o.type == "MESH")
    print(f"Packed CAD Drivetrain: {len(bpy.context.scene.objects)} objects, {total_tris} polys")

    out_glb.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_glb),
        export_format="GLB",
        export_yup=True,
        export_materials="EXPORT",
        export_normals=True,
        export_texcoords=False,
    )

    if render_dir:
        render_dir.mkdir(parents=True, exist_ok=True)
        scene.render.engine = "BLENDER_EEVEE_NEXT"
        scene.render.resolution_x = 960
        scene.render.resolution_y = 540
        scene.render.image_settings.file_format = "JPEG"
        world = bpy.data.worlds.new("W")
        scene.world = world
        world.use_nodes = True
        bg = world.node_tree.nodes.get("Background")
        if bg:
            bg.inputs[0].default_value = (0.16, 0.18, 0.22, 1.0)
            bg.inputs[1].default_value = 1.6
        light_data = bpy.data.lights.new("Sun", type="SUN")
        light_data.energy = 3.8
        light = bpy.data.objects.new("Sun", light_data)
        scene.collection.objects.link(light)
        light.rotation_euler = (math.radians(48), 0, math.radians(-35))
        cam_data = bpy.data.cameras.new("Cam")
        cam = bpy.data.objects.new("Cam", cam_data)
        scene.collection.objects.link(cam)
        scene.camera = cam
        center = Vector((0.0, 0.0, 0.36))
        for tag, loc in [
            ("iso", (2.6, -2.9, 1.85)),
            ("engine", (0.95, -2.35, 1.15)),
            ("top", (0.0, 0.05, 4.4)),
        ]:
            cam.location = Vector(loc)
            target = Vector((0.0, -1.15, 0.42)) if tag == "engine" else center
            cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
            scene.render.filepath = str(render_dir / f"cad_{tag}.jpg")
            bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
