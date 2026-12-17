import math
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))

from add_vehicle_doors import apply_vehicle_door


def make_pbr_mat(name: str, color, metallic: float, roughness: float, clearcoat: float = 0.0, alpha: float = 1.0, emissive=None, emissive_strength: float = 0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = clearcoat
            bsdf.inputs["Coat Roughness"].default_value = 0.035
        if alpha < 1.0:
            bsdf.inputs["Alpha"].default_value = alpha
            mat.blend_method = "BLEND"
        if emissive is not None and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emissive, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emissive_strength
    return mat


def downscale_images(max_dim: int = 1024):
    for img in list(bpy.data.images):
        if img.size[0] == 0 or img.size[1] == 0:
            continue
        w, h = img.size[0], img.size[1]
        if max(w, h) > max_dim:
            scale = max_dim / max(w, h)
            nw = max(64, int(round(w * scale)))
            nh = max(64, int(round(h * scale)))
            img.scale(nw, nh)
            img.pack()


def world_bbox(objs):
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            mn.x, mn.y, mn.z = min(mn.x, w.x), min(mn.y, w.y), min(mn.z, w.z)
            mx.x, mx.y, mx.z = max(mx.x, w.x), max(mx.y, w.y), max(mx.z, w.z)
    return mn, mx


def apply_all_transforms(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    if objs:
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def join_objects(objs, name: str):
    objs = [o for o in objs if o and o.name in bpy.data.objects and o.type == "MESH" and len(o.data.polygons) > 0]
    if not objs:
        return None
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    joined = bpy.context.active_object
    joined.name = name
    return joined


def decimate_object(obj, target_tris: int):
    if not obj or obj.type != "MESH":
        return
    cur = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    if cur <= target_tris:
        return
    ratio = max(0.18, min(0.95, target_tris / float(cur)))
    mod = obj.modifiers.new(name="Decimate", type="DECIMATE")
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def normalize_scene_bounds(meshes, target_length: float, flip_y: bool = False):
    apply_all_transforms(meshes)
    if flip_y:
        rot = Matrix.Rotation(math.pi, 4, "Z")
        for o in meshes:
            o.data.transform(rot)
    mn, mx = world_bbox(meshes)
    length = max(mx.y - mn.y, 1e-6)
    scale = target_length / length
    cx = (mn.x + mx.x) * 0.5
    cy = (mn.y + mx.y) * 0.5
    cz = mn.z
    mat = Matrix.Scale(scale, 4) @ Matrix.Translation((-cx, -cy, -cz))
    for o in meshes:
        o.data.transform(mat)
        o.data.update()


def recenter_origin(obj, origin: Vector):
    obj.data.transform(Matrix.Translation(-origin))
    obj.data.update()
    obj.location = origin


def create_empty(name: str, location: Vector, parent=None):
    emp = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(emp)
    emp.location = location
    if parent:
        emp.parent = parent
    return emp


def cleanup_unused():
    keep_empties = {"WheelFL", "WheelFR", "WheelRL", "WheelRR", "ExhaustL", "ExhaustR", "DriverDoorPivot"}
    for o in list(bpy.data.objects):
        if o.type not in ("MESH", "EMPTY"):
            bpy.data.objects.remove(o, do_unlink=True)
    for o in list(bpy.data.objects):
        if o.type == "EMPTY" and o.name not in keep_empties:
            bpy.data.objects.remove(o, do_unlink=True)


def render_preview(out_dir: Path, stem: str):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = 900
    scene.render.resolution_y = 500
    scene.render.image_settings.file_format = "JPEG"
    world = bpy.data.worlds.new("W")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.34, 0.37, 0.43, 1.0)
        bg.inputs[1].default_value = 1.4
    light_data = bpy.data.lights.new("Sun", type="SUN")
    light_data.energy = 3.8
    light = bpy.data.objects.new("Sun", light_data)
    scene.collection.objects.link(light)
    light.rotation_euler = (math.radians(48), 0, math.radians(-35))
    cam_data = bpy.data.cameras.new("Cam")
    cam = bpy.data.objects.new("Cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    center = Vector((0.0, 0.0, 0.62))
    for tag, loc in [("rear", (-2.7, 3.8, 1.45)), ("front", (2.8, -3.7, 1.35))]:
        cam.location = Vector(loc)
        cam.rotation_euler = (center - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(out_dir / f"{stem}_{tag}.jpg")
        bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam, do_unlink=True)
    bpy.data.objects.remove(light, do_unlink=True)


def export_clean_glb(out_path: Path):
    keep_empties = {"WheelFL", "WheelFR", "WheelRL", "WheelRR", "ExhaustL", "ExhaustR", "DriverDoorPivot"}
    for o in list(bpy.data.objects):
        if o.type == "EMPTY" and o.name not in keep_empties:
            bpy.data.objects.remove(o, do_unlink=True)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_yup=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_jpeg_quality=85,
        export_normals=True,
        export_texcoords=True,
    )


def build_vantage(src_path: Path, out_path: Path, preview_dir: Path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(src_path))
    bpy.context.view_layer.update()
    for o in list(bpy.data.objects):
        if o.type == "MESH" and o.name != "Icosphere":
            bpy.ops.object.select_all(action="DESELECT")
            o.select_set(True)
            bpy.context.view_layer.objects.active = o
            for mod in list(o.modifiers):
                if mod.type == "ARMATURE":
                    bpy.ops.object.modifier_apply(modifier=mod.name)
            mat_w = o.matrix_world.copy()
            o.parent = None
            o.matrix_world = mat_w
    for o in list(bpy.data.objects):
        if o.name == "Icosphere" or o.type == "ARMATURE":
            bpy.data.objects.remove(o, do_unlink=True)
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    normalize_scene_bounds(meshes, target_length=4.54, flip_y=False)

    mat_paint = make_pbr_mat("Paint", (0.46, 0.51, 0.58), 0.72, 0.15, clearcoat=1.0)
    mat_glass = make_pbr_mat("Glass", (0.04, 0.05, 0.065), 0.1, 0.04, clearcoat=1.0, alpha=0.58)
    mat_rim = make_pbr_mat("Rim", (0.82, 0.84, 0.88), 0.92, 0.17)
    mat_head = make_pbr_mat("Headlight", (0.98, 0.96, 0.90), 0.1, 0.08, emissive=(1.0, 0.97, 0.9), emissive_strength=2.2)
    mat_tail = make_pbr_mat("Taillight", (0.75, 0.03, 0.02), 0.1, 0.12, emissive=(1.0, 0.06, 0.02), emissive_strength=2.4)
    mat_brake = make_pbr_mat("BrakeLens", (0.65, 0.02, 0.01), 0.1, 0.12, emissive=(1.0, 0.04, 0.01), emissive_strength=1.2)
    mat_rev = make_pbr_mat("ReverseLight", (0.88, 0.92, 0.96), 0.1, 0.1)
    mat_trim = make_pbr_mat("Trim", (0.07, 0.075, 0.085), 0.35, 0.42)
    mat_caliper = make_pbr_mat("Caliper", (0.86, 0.14, 0.08), 0.55, 0.28, clearcoat=0.6)
    mat_disc = make_pbr_mat("BrakeDisc", (0.20, 0.22, 0.25), 0.88, 0.36)
    mat_tire = make_pbr_mat("Tire", (0.06, 0.062, 0.068), 0.04, 0.78)

    body_objs = []
    wheel_spin_buckets = {"FL": [], "FR": [], "RL": [], "RR": []}
    wheel_static_buckets = {"FL": [], "FR": [], "RL": [], "RR": []}

    for o in meshes:
        n = o.name.lower()
        mn, mx = world_bbox([o])
        ctr = (mn + mx) * 0.5

        if any(k in n for k in ("wheel-full", "tire-low", "brake-disc", "brake-caliper")):
            quad = ("F" if ctr.y < 0 else "R") + ("L" if ctr.x > 0 else "R")
            if "caliper" in n:
                o.data.materials.clear()
                o.data.materials.append(mat_caliper)
                wheel_static_buckets[quad].append(o)
            elif "brake-disc" in n:
                o.data.materials.clear()
                o.data.materials.append(mat_disc)
                wheel_spin_buckets[quad].append(o)
            elif "tire-low" in n:
                wheel_spin_buckets[quad].append(o)
            else:
                o.data.materials.clear()
                o.data.materials.append(mat_rim)
                wheel_spin_buckets[quad].append(o)
            continue

        if any(k in n for k in ("mechanics", "engine", "radiator", "filters", "damper", "exhaust-pipe", "exhaust-muffler", "cube_mechanics", "circle_mechanics")):
            bpy.data.objects.remove(o, do_unlink=True)
            continue

        for i, m in enumerate(o.data.materials):
            if not m:
                continue
            mn_l = m.name.lower()
            if "headlight-drl" in n or "headlights." in n:
                o.data.materials[i] = mat_head
            elif "headlight-lens" in n or "headlight-indicator" in n:
                o.data.materials[i] = mat_glass
            elif "headlight-base" in n:
                o.data.materials[i] = mat_trim
            elif "taillight-led" in n:
                o.data.materials[i] = mat_tail
            elif "taillight-01_glass - red" in n or "glass_-_red" in mn_l:
                o.data.materials[i] = mat_brake
            elif "taillight-01_glass - clear" in n:
                o.data.materials[i] = mat_rev
            elif "diffusor" in n or "front-bumper-frame" in n or "front-bumper-lip" in n or "side-fender-aero" in n or "hood-grill" in n:
                o.data.materials[i] = mat_trim
            elif mn_l == "car-body":
                o.data.materials[i] = mat_paint
            elif "glass_ext" in mn_l or "glass_-_clear" in mn_l:
                o.data.materials[i] = mat_glass
            elif "black-metal" in mn_l or "rubber" in mn_l or "wipers" in mn_l:
                o.data.materials[i] = mat_trim
        body_objs.append(o)

    for o in body_objs:
        has_paint = any(m and m.name == "Paint" for m in o.data.materials)
        if not has_paint and len(o.data.polygons) > 3500:
            decimate_object(o, 3000)
    body = join_objects(body_objs, "Body")

    for quad in ("FL", "FR", "RL", "RR"):
        spin_list = wheel_spin_buckets[quad]
        stat_list = wheel_static_buckets[quad]
        mn, mx = world_bbox(spin_list)
        hub = (mn + mx) * 0.5
        pivot = create_empty(f"Wheel{quad}", hub)
        spin_obj = join_objects(spin_list, f"Wheel{quad}_Spin")
        if spin_obj:
            decimate_object(spin_obj, 7500)
            recenter_origin(spin_obj, hub)
            spin_obj.parent = pivot
            spin_obj.location = (0.0, 0.0, 0.0)
        if stat_list:
            cal = join_objects(stat_list, f"Wheel{quad}_Caliper")
            if cal:
                decimate_object(cal, 600)
                recenter_origin(cal, hub)
                cal.parent = pivot
                cal.location = (0.0, 0.0, 0.0)

    mn_b, mx_b = world_bbox([body])
    create_empty("ExhaustL", Vector((0.56, mx_b.y - 0.05, 0.29)))
    create_empty("ExhaustR", Vector((-0.56, mx_b.y - 0.05, 0.29)))
    apply_vehicle_door("vantage", body)

    for m in list(bpy.data.materials):
        if m.users == 0:
            bpy.data.materials.remove(m)
    downscale_images(512)
    cleanup_unused()
    render_preview(preview_dir, "vantage")
    export_clean_glb(out_path)
    print(f"Exported vantage -> {out_path} ({out_path.stat().st_size // 1024} KB)")


def build_gt4rs(src_path: Path, out_path: Path, preview_dir: Path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(src_path))
    for o in list(bpy.data.objects):
        if o.type != "MESH":
            continue
        n = o.name.lower()
        mats = [m.name.lower() for m in o.data.materials if m]
        if "badge" in n or "manufacturerplate" in n or "textured_geo" in n or any("badge" in m or "manufacturerplate" in m or "textureda" in m for m in mats):
            bpy.data.objects.remove(o, do_unlink=True)

    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    normalize_scene_bounds(meshes, target_length=4.46, flip_y=False)

    mat_paint = make_pbr_mat("Paint", (0.28, 0.33, 0.19), 0.36, 0.28, clearcoat=0.78)
    mat_glass = make_pbr_mat("Glass", (0.04, 0.05, 0.06), 0.1, 0.05, clearcoat=0.9, alpha=0.58)
    mat_rim = make_pbr_mat("Rim", (0.78, 0.80, 0.83), 0.86, 0.22)
    mat_head = make_pbr_mat("Headlight", (0.98, 0.96, 0.90), 0.1, 0.08, emissive=(1.0, 0.97, 0.9), emissive_strength=2.4)
    mat_tail = make_pbr_mat("Taillight", (0.58, 0.02, 0.015), 0.08, 0.16, emissive=(0.95, 0.03, 0.01), emissive_strength=1.8)
    mat_reflector = make_pbr_mat("Reflector", (0.22, 0.018, 0.014), 0.08, 0.26, clearcoat=0.45)
    mat_brake = make_pbr_mat("BrakeLens", (0.56, 0.018, 0.01), 0.08, 0.16, emissive=(0.95, 0.025, 0.008), emissive_strength=1.2)
    mat_carbon = make_pbr_mat("Carbon", (0.045, 0.048, 0.054), 0.16, 0.40, clearcoat=0.32)
    mat_trim = make_pbr_mat("Trim", (0.055, 0.06, 0.068), 0.18, 0.48)
    mat_interior = make_pbr_mat("Interior", (0.08, 0.085, 0.095), 0.10, 0.72)
    mat_caliper = make_pbr_mat("Caliper", (0.88, 0.66, 0.05), 0.45, 0.28, clearcoat=0.6)
    mat_tire = make_pbr_mat("Tire", (0.05, 0.052, 0.058), 0.04, 0.82)

    body_objs = []
    wheel_spin_buckets = {"FL": [], "FR": [], "RL": [], "RR": []}
    wheel_static_buckets = {"FL": [], "FR": [], "RL": [], "RR": []}

    for o in meshes:
        mats = [m.name.lower() for m in o.data.materials if m]
        mn, mx = world_bbox([o])
        ctr = (mn + mx) * 0.5
        is_wheel = any("wheel" in m for m in mats)
        is_caliper = any("calliper" in m or "caliper" in m for m in mats)

        if is_wheel or is_caliper:
            quad = ("F" if ctr.y < 0 else "R") + ("L" if ctr.x > 0 else "R")
            if is_caliper:
                o.data.materials.clear()
                o.data.materials.append(mat_caliper)
                wheel_static_buckets[quad].append(o)
            else:
                wheel_spin_buckets[quad].append(o)
            continue

        if any("lighta" in m for m in mats):
            for m in o.data.materials:
                if not m or not m.use_nodes:
                    continue
                bsdf = m.node_tree.nodes.get("Principled BSDF")
                if bsdf:
                    if "Metallic" in bsdf.inputs and not bsdf.inputs["Metallic"].is_linked:
                        bsdf.inputs["Metallic"].default_value = 0.12
                    if "Roughness" in bsdf.inputs and not bsdf.inputs["Roughness"].is_linked:
                        bsdf.inputs["Roughness"].default_value = 0.26
            body_objs.append(o)
            continue

        for i, m in enumerate(o.data.materials):
            if not m:
                continue
            ml = m.name.lower()
            if "paint_material" in ml:
                o.data.materials[i] = mat_paint
            elif "window_material" in ml:
                o.data.materials[i] = mat_glass
            elif "red_glass" in ml:
                o.data.materials[i] = mat_tail
            elif "carbon" in ml:
                o.data.materials[i] = mat_carbon
            elif "interior" in ml or "seatbelt" in ml:
                o.data.materials[i] = mat_interior
            elif "coloured" in ml or "base_material" in ml or "grille" in ml:
                o.data.materials[i] = mat_trim
            elif "mirror" in ml:
                o.data.materials[i] = mat_trim

        if any("red_glass" in m for m in mats):
            refl_idx = len(o.data.materials)
            o.data.materials.append(mat_reflector)
            mw = o.matrix_world
            for poly in o.data.polygons:
                avg_z = sum((mw @ o.data.vertices[vi].co).z for vi in poly.vertices) / len(poly.vertices)
                if avg_z < 0.62:
                    poly.material_index = refl_idx
        if any("paint_material" in m for m in mats):
            carb_idx = len(o.data.materials)
            o.data.materials.append(mat_carbon)
            mw = o.matrix_world
            for poly in o.data.polygons:
                pts = [mw @ o.data.vertices[vi].co for vi in poly.vertices]
                avg_z = sum(p.z for p in pts) / len(pts)
                avg_y = sum(p.y for p in pts) / len(pts)
                if avg_z > 0.94 and avg_y > 1.35:
                    poly.material_index = carb_idx
        body_objs.append(o)

    def smoothstep01(t: float) -> float:
        t = max(0.0, min(1.0, t))
        return t * t * (3.0 - 2.0 * t)

    for o in body_objs:
        mw = o.matrix_world
        mwi = mw.inverted()
        for v in o.data.vertices:
            p = mw @ v.co
            sx = 1.0 if p.x >= 0.0 else -1.0
            ax = abs(p.x)
            p.x *= 1.07
            flare_y = smoothstep01((p.y + 0.25) / 1.45)
            flare_z = smoothstep01((1.06 - p.z) / 0.42)
            flare_x = smoothstep01((ax - 0.38) / 0.44)
            p.x += sx * 0.098 * flare_y * flare_z * flare_x
            wing_t = smoothstep01((p.z - 0.88) / 0.16) * smoothstep01((p.y - 1.20) / 0.30)
            p.x *= 1.0 + 0.085 * wing_t
            if p.z > 0.30:
                p.z = 0.30 + (p.z - 0.30) * 0.955
            p.z = max(0.06, p.z - 0.022)
            v.co = mwi @ p
        o.data.update()

    for o in body_objs:
        has_paint = any(m and m.name == "Paint" for m in o.data.materials)
        if not has_paint and len(o.data.polygons) > 5000:
            decimate_object(o, 6500)
    body = join_objects(body_objs, "Body")

    for quad in ("FL", "FR", "RL", "RR"):
        spin_list = wheel_spin_buckets[quad]
        stat_list = wheel_static_buckets[quad]
        mn, mx = world_bbox(spin_list)
        hub = (mn + mx) * 0.5
        sx = 1.0 if quad.endswith("L") else -1.0
        track_out = 0.135 if quad.startswith("R") else 0.055
        tire_width_scale = 1.18 if quad.startswith("R") else 1.08
        wide_hub = Vector((hub.x + sx * track_out, hub.y, hub.z))
        pivot = create_empty(f"Wheel{quad}", wide_hub)
        spin_obj = join_objects(spin_list, f"Wheel{quad}_Spin")
        if spin_obj:
            decimate_object(spin_obj, 7500)
            recenter_origin(spin_obj, hub)
            for v in spin_obj.data.vertices:
                v.co.x *= tire_width_scale
            spin_obj.data.update()
            spin_obj.parent = pivot
            spin_obj.location = (0.0, 0.0, 0.0)
        if stat_list:
            cal = join_objects(stat_list, f"Wheel{quad}_Caliper")
            if cal:
                decimate_object(cal, 600)
                recenter_origin(cal, hub)
                cal.parent = pivot
                cal.location = (0.0, 0.0, 0.0)

    mn_b, mx_b = world_bbox([body])
    create_empty("ExhaustL", Vector((0.26, mx_b.y - 0.06, 0.28)))
    create_empty("ExhaustR", Vector((-0.26, mx_b.y - 0.06, 0.28)))
    apply_vehicle_door("gt4rs", body)

    for m in list(bpy.data.materials):
        if m.users == 0:
            bpy.data.materials.remove(m)
    downscale_images(512)
    cleanup_unused()
    render_preview(preview_dir, "gt4rs")
    export_clean_glb(out_path)
    print(f"Exported gt4rs -> {out_path} ({out_path.stat().st_size // 1024} KB)")


def build_gts911(src_path: Path, out_path: Path, preview_dir: Path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(src_path))
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    normalize_scene_bounds(meshes, target_length=4.52, flip_y=False)

    mat_paint = make_pbr_mat("Paint", (0.86, 0.88, 0.91), 0.65, 0.14, clearcoat=1.0)
    mat_glass = make_pbr_mat("Glass", (0.04, 0.05, 0.06), 0.1, 0.04, clearcoat=1.0, alpha=0.58)
    mat_rim = make_pbr_mat("Rim", (0.14, 0.15, 0.18), 0.88, 0.22)
    mat_head = make_pbr_mat("Headlight", (0.98, 0.96, 0.90), 0.1, 0.08, emissive=(1.0, 0.97, 0.9), emissive_strength=2.4)
    mat_tail = make_pbr_mat("Taillight", (0.86, 0.03, 0.02), 0.1, 0.12, emissive=(1.0, 0.05, 0.02), emissive_strength=2.6)
    mat_brake = make_pbr_mat("BrakeLens", (0.76, 0.02, 0.01), 0.1, 0.12, emissive=(1.0, 0.04, 0.01), emissive_strength=1.5)
    mat_carbon = make_pbr_mat("Carbon", (0.06, 0.065, 0.072), 0.38, 0.28, clearcoat=0.65)
    mat_trim = make_pbr_mat("Trim", (0.08, 0.085, 0.095), 0.34, 0.42)
    mat_caliper = make_pbr_mat("Caliper", (0.88, 0.09, 0.07), 0.55, 0.26, clearcoat=0.7)
    mat_tire = make_pbr_mat("Tire", (0.06, 0.062, 0.068), 0.04, 0.78)

    body_objs = []
    wheel_spin_buckets = {"FL": [], "FR": [], "RL": [], "RR": []}
    wheel_static_buckets = {"FL": [], "FR": [], "RL": [], "RR": []}

    for o in meshes:
        n = o.name.lower()
        mn, mx = world_bbox([o])
        ctr = (mn + mx) * 0.5
        if "wheel" in n and "steering" not in n:
            quad = ("F" if ctr.y < 0 else "R") + ("L" if ctr.x > 0 else "R")
            if "caliper" in n:
                o.data.materials.clear()
                o.data.materials.append(mat_caliper)
                wheel_static_buckets[quad].append(o)
            elif "tire" in n:
                o.data.materials.clear()
                o.data.materials.append(mat_tire)
                wheel_spin_buckets[quad].append(o)
            elif "rim" in n:
                o.data.materials.clear()
                o.data.materials.append(mat_rim)
                wheel_spin_buckets[quad].append(o)
            else:
                o.data.materials.clear()
                o.data.materials.append(mat_trim)
                wheel_spin_buckets[quad].append(o)
            continue

        if "emissive_id_rear" in n:
            o.data.materials.clear()
            o.data.materials.append(mat_tail)
            body_objs.append(o)
            continue
        if "thirdli" in n:
            o.data.materials.clear()
            o.data.materials.append(mat_brake)
            body_objs.append(o)
            continue
        if "emissive" in n:
            o.data.materials.clear()
            o.data.materials.append(mat_head if ctr.y < 0 else mat_tail)
            body_objs.append(o)
            continue

        for i, m in enumerate(o.data.materials):
            if not m:
                continue
            ml = m.name.lower()
            if "carpaint" in ml:
                o.data.materials[i] = mat_paint
            elif "glass" in ml:
                o.data.materials[i] = mat_glass
            elif "carbon" in ml:
                o.data.materials[i] = mat_carbon
            elif "under" in ml:
                o.data.materials[i] = mat_trim
            elif "caliper" in ml:
                o.data.materials[i] = mat_caliper
        body_objs.append(o)

    for o in body_objs:
        has_paint = any(m and m.name == "Paint" for m in o.data.materials)
        if not has_paint and len(o.data.polygons) > 3500:
            decimate_object(o, 3000)
    body = join_objects(body_objs, "Body")

    for quad in ("FL", "FR", "RL", "RR"):
        spin_list = wheel_spin_buckets[quad]
        stat_list = wheel_static_buckets[quad]
        mn, mx = world_bbox(spin_list)
        hub = (mn + mx) * 0.5
        pivot = create_empty(f"Wheel{quad}", hub)
        spin_obj = join_objects(spin_list, f"Wheel{quad}_Spin")
        if spin_obj:
            decimate_object(spin_obj, 7500)
            recenter_origin(spin_obj, hub)
            spin_obj.parent = pivot
            spin_obj.location = (0.0, 0.0, 0.0)
        if stat_list:
            cal = join_objects(stat_list, f"Wheel{quad}_Caliper")
            if cal:
                decimate_object(cal, 500)
                recenter_origin(cal, hub)
                cal.parent = pivot
                cal.location = (0.0, 0.0, 0.0)

    mn_b, mx_b = world_bbox([body])
    create_empty("ExhaustL", Vector((0.14, mx_b.y - 0.05, 0.27)))
    create_empty("ExhaustR", Vector((-0.14, mx_b.y - 0.05, 0.27)))
    apply_vehicle_door("gts911", body)

    for m in list(bpy.data.materials):
        if m.users == 0:
            bpy.data.materials.remove(m)
    downscale_images(512)
    cleanup_unused()
    render_preview(preview_dir, "gts911")
    export_clean_glb(out_path)
    print(f"Exported gts911 -> {out_path} ({out_path.stat().st_size // 1024} KB)")


def main():
    args = sys.argv[sys.argv.index("--") + 1 :]
    candidates_dir = Path(args[0]).resolve()
    out_vehicles_dir = Path(args[1]).resolve()
    preview_dir = Path(args[2]).resolve()
    vantage_src = Path(args[3]).resolve() if len(args) > 3 else candidates_dir / "generic_sport_coupe_car.glb"
    preview_dir.mkdir(parents=True, exist_ok=True)

    build_vantage(
        vantage_src,
        out_vehicles_dir / "vantage.glb",
        preview_dir,
    )
    build_gt4rs(
        candidates_dir / "cayman-gt4-rs-982.glb",
        out_vehicles_dir / "gt4rs.glb",
        preview_dir,
    )
    build_gts911(
        candidates_dir / "carrera-gts-991-2.glb",
        out_vehicles_dir / "gts911.glb",
        preview_dir,
    )


if __name__ == "__main__":
    main()
