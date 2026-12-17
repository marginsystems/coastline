import math
import sys
from collections import deque
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

DOOR_SPECS = {
    "gt4rs": {
        "zmin": -0.68,
        "zmax": 0.69,
        "xmin": 0.58,
        "ymin": 0.22,
        "ymax": 1.13,
        "hinge": (0.94, 0.58, 0.655),
        "jamb_front": (0.80, 0.50, 0.645, 0.16, 0.48, 0.03),
        "backing": None,
    },
    "gts911": {
        "zmin": -0.59,
        "zmax": 0.77,
        "xmin": 0.56,
        "ymin": 0.28,
        "ymax": 1.24,
        "hinge": (0.86, 0.62, 0.735),
        "jamb_front": (0.72, 0.54, 0.725, 0.14, 0.46, 0.03),
        "backing": "Trim",
    },
    "vantage": {
        "zmin": -0.94,
        "zmax": 0.54,
        "xmin": 0.56,
        "ymin": 0.26,
        "ymax": 1.24,
        "hinge": (0.93, 0.64, 0.500),
        "jamb_front": (0.78, 0.54, 0.490, 0.14, 0.46, 0.03),
        "backing": None,
    },
    "gt": {
        "zmin": -0.63,
        "zmax": 0.77,
        "xmin": 0.56,
        "ymin": 0.28,
        "ymax": 1.24,
        "hinge": (0.85, 0.60, 0.742),
        "jamb_front": (0.72, 0.54, 0.735, 0.14, 0.46, 0.03),
        "backing": "Interior",
    },
    "suv": {
        "zmin": -0.31,
        "zmax": 0.93,
        "xmin": 0.62,
        "ymin": 0.35,
        "ymax": 1.70,
        "hinge": (0.93, 0.86, 0.905),
        "jamb_front": (0.78, 0.72, 0.890, 0.14, 0.58, 0.03),
        "backing": "Trim",
    },
    "supercar": {
        "zmin": -0.58,
        "zmax": 0.75,
        "xmin": 0.56,
        "ymin": 0.22,
        "ymax": 0.94,
        "hinge": (0.94, 0.58, 0.725),
        "jamb_front": (0.77, 0.52, 0.715, 0.14, 0.48, 0.03),
        "backing": "Interior",
    },
}


def find_mat_idx(mesh, preferred):
    for target in preferred:
        for idx, mat in enumerate(mesh.materials):
            if mat and mat.name.lower() == target.lower():
                return idx
    return 0


def bisect_region(bm, face_pred, z_planes):
    for z_plane in z_planes:
        bm.faces.ensure_lookup_table()
        faces = [f for f in bm.faces if face_pred(f)]
        if not faces:
            continue
        geom = list(set(faces) | {e for f in faces for e in f.edges} | {v for f in faces for v in f.verts})
        bmesh.ops.bisect_plane(
            bm,
            geom=geom,
            plane_co=Vector((0.8, -z_plane, 0.8)),
            plane_no=Vector((0.0, 1.0, 0.0)),
            clear_inner=False,
            clear_outer=False,
        )
    bm.faces.ensure_lookup_table()
    ngons = [f for f in bm.faces if len(f.verts) > 3]
    if ngons:
        bmesh.ops.triangulate(bm, faces=ngons)


def create_door_backing_object(door_obj, mat_name):
    paint_idx = find_mat_idx(door_obj.data, ["Paint"])
    back_idx = find_mat_idx(door_obj.data, [mat_name, "Interior", "Trim", "PanelGap"])
    bm_src = bmesh.new()
    bm_src.from_mesh(door_obj.data)
    bm_src.faces.ensure_lookup_table()
    paint_faces = []
    for f in bm_src.faces:
        if f.material_index != paint_idx:
            continue
        c = f.calc_center_median()
        if c.x > 0.98 and c.z > 0.76:
            continue
        paint_faces.append(f)
    if not paint_faces:
        bm_src.free()
        return None
    bm_out = bmesh.new()
    outer_map = {}
    inner_map = {}
    for f in paint_faces:
        nverts = []
        for v in f.verts:
            if v.index not in outer_map:
                outer_map[v.index] = bm_out.verts.new(v.co.copy())
                inner_map[v.index] = bm_out.verts.new(v.co + Vector((-0.024, 0.0, 0.0)))
            nverts.append(inner_map[v.index])
        try:
            nf = bm_out.faces.new(list(reversed(nverts)))
            nf.material_index = back_idx
        except ValueError:
            pass
    paint_set = set(paint_faces)
    for f in paint_faces:
        for e in f.edges:
            if sum(1 for lf in e.link_faces if lf in paint_set) != 1:
                continue
            v0, v1 = e.verts[0], e.verts[1]
            o0, o1 = outer_map.get(v0.index), outer_map.get(v1.index)
            i0, i1 = inner_map.get(v0.index), inner_map.get(v1.index)
            if o0 and o1 and i0 and i1:
                try:
                    hf = bm_out.faces.new([o0, o1, i1, i0])
                    hf.material_index = back_idx
                except ValueError:
                    pass
    bm_src.free()
    bm_out.faces.ensure_lookup_table()
    ngons = [f for f in bm_out.faces if len(f.verts) > 3]
    if ngons:
        bmesh.ops.triangulate(bm_out, faces=ngons)
    mesh = bpy.data.meshes.new("DoorBackingTmp")
    for mat in door_obj.data.materials:
        mesh.materials.append(mat)
    bm_out.to_mesh(mesh)
    bm_out.free()
    obj = bpy.data.objects.new("DoorBackingTmp", mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def create_jamb_cap_object(body_obj, jamb_spec):
    cx, cy, cz, sx, sy, sz = jamb_spec
    mat_idx = find_mat_idx(body_obj.data, ["Trim", "Interior", "PanelGap"])
    bm = bmesh.new()
    res = bmesh.ops.create_cube(bm, size=1.0)
    verts = res["verts"]
    for v in verts:
        v.co.x = cx + v.co.x * sx
        v.co.y = -cz + v.co.y * sz
        v.co.z = cy + v.co.z * sy
    for f in bm.faces:
        f.material_index = mat_idx
    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    mesh = bpy.data.meshes.new("JambCapTmp")
    for mat in body_obj.data.materials:
        mesh.materials.append(mat)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("JambCapTmp", mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def join_into(target_obj, extra_obj):
    if not extra_obj:
        return
    bpy.ops.object.select_all(action="DESELECT")
    target_obj.select_set(True)
    extra_obj.select_set(True)
    bpy.context.view_layer.objects.active = target_obj
    bpy.ops.object.join()


def apply_vehicle_door(name: str, body: bpy.types.Object):
    if name not in DOOR_SPECS:
        raise ValueError(f"Unsupported vehicle door spec: {name}")
    cfg = DOOR_SPECS[name]
    for existing_name in ("DriverDoor", "DriverDoorPivot"):
        existing = bpy.data.objects.get(existing_name)
        if existing:
            bpy.data.objects.remove(existing, do_unlink=True)

    bm = bmesh.new()
    bm.from_mesh(body.data)

    if name == "suv":
        bisect_region(
            bm,
            lambda f: (
                max(v.co.x for v in f.verts) > 0.72
                and min(v.co.x for v in f.verts) > 0.55
                and min(v.co.z for v in f.verts) < 1.15
                and max(v.co.z for v in f.verts) > 0.35
                and max(-v.co.y for v in f.verts) > -0.35
                and min(-v.co.y for v in f.verts) < 1.00
            ),
            (-0.22, 0.895),
        )
    elif name == "vantage":
        trim_idx = find_mat_idx(body.data, ["Trim"])
        bisect_region(
            bm,
            lambda f: (
                f.material_index == trim_idx
                and min(v.co.x for v in f.verts) > 0.54
                and min(v.co.z for v in f.verts) >= 0.88
                and max(v.co.z for v in f.verts) <= 1.02
                and max(-v.co.y for v in f.verts) > -0.95
                and min(-v.co.y for v in f.verts) < 0.30
            ),
            (-0.84, 0.16),
        )

    bm.faces.ensure_lookup_table()
    visited = set()
    door_face_indices = set()
    for f in bm.faces:
        if f.index in visited:
            continue
        q = deque([f])
        visited.add(f.index)
        comp = []
        while q:
            cf = q.popleft()
            comp.append(cf)
            for v in cf.verts:
                for lf in v.link_faces:
                    if lf.index not in visited:
                        visited.add(lf.index)
                        q.append(lf)
        xs = [v.co.x for cf in comp for v in cf.verts]
        ys = [v.co.z for cf in comp for v in cf.verts]
        zs = [-v.co.y for cf in comp for v in cf.verts]
        x0, x1, y0, y1, z0, z1 = min(xs), max(xs), min(ys), max(ys), min(zs), max(zs)
        mats = {
            body.data.materials[cf.material_index].name
            for cf in comp
            if cf.material_index < len(body.data.materials) and body.data.materials[cf.material_index]
        }

        in_box = (
            x0 >= cfg["xmin"]
            and y0 >= cfg["ymin"]
            and y1 <= cfg["ymax"]
            and z0 >= cfg["zmin"]
            and z1 <= cfg["zmax"]
        )
        if in_box:
            if name == "gt4rs":
                if y1 > 0.95 and "Glass" not in mats:
                    continue
                if y1 < 0.36 and x1 < 0.90:
                    continue
            elif name == "vantage":
                if y1 < 0.38:
                    continue
                if "interior" in mats and x1 < 0.70:
                    continue
                if y1 > 1.00 and "Glass" not in mats and "Paint" not in mats and "mirror" not in mats:
                    continue
            elif name == "suv":
                if z0 > 0.80 and y0 > 1.15 and x1 < 0.92:
                    continue
            for cf in comp:
                door_face_indices.add(cf.index)
        elif name == "suv":
            for cf in comp:
                c = cf.calc_center_median()
                gx, gy, gz = c.x, c.z, -c.y
                if gx >= 0.74 and 0.37 <= gy <= 1.12 and -0.22 <= gz <= 0.895:
                    door_face_indices.add(cf.index)
        elif name == "vantage" and "Trim" in mats and x0 > 0.54 and y0 >= 0.90 and z0 < -0.90 and z1 > 0.0:
            for cf in comp:
                fys = [v.co.z for v in cf.verts]
                fzs = [-v.co.y for v in cf.verts]
                fxs = [v.co.x for v in cf.verts]
                if min(fxs) > 0.65 and min(fys) >= 0.89 and max(fys) <= 0.995 and min(fzs) >= -0.85 and max(fzs) <= 0.17:
                    door_face_indices.add(cf.index)

    orig_ref = body.copy()
    orig_ref.data = body.data.copy()
    bpy.context.scene.collection.objects.link(orig_ref)

    bm_door = bm.copy()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index in door_face_indices], context="FACES")
    bmesh.ops.delete(bm_door, geom=[f for f in bm_door.faces if f.index not in door_face_indices], context="FACES")

    bm.to_mesh(body.data)
    body.data.update()
    bm.free()

    door_mesh = bpy.data.meshes.new("DriverDoor")
    for mat in body.data.materials:
        door_mesh.materials.append(mat)
    bm_door.to_mesh(door_mesh)
    bm_door.free()
    door_obj = bpy.data.objects.new("DriverDoor", door_mesh)
    bpy.context.scene.collection.objects.link(door_obj)

    for target_obj in (body, door_obj):
        bpy.ops.object.select_all(action="DESELECT")
        target_obj.select_set(True)
        bpy.context.view_layer.objects.active = target_obj
        mod = target_obj.modifiers.new("KeepNormals", type="DATA_TRANSFER")
        mod.object = orig_ref
        mod.use_loop_data = True
        mod.data_types_loops = {"CUSTOM_NORMAL"}
        mod.loop_mapping = "POLYINTERP_LNORPROJ"
        bpy.ops.object.modifier_apply(modifier=mod.name)

    bpy.data.objects.remove(orig_ref, do_unlink=True)

    if cfg["jamb_front"]:
        join_into(body, create_jamb_cap_object(body, cfg["jamb_front"]))
    if cfg["backing"]:
        join_into(door_obj, create_door_backing_object(door_obj, cfg["backing"]))

    hx, hy, hz = cfg["hinge"]
    pivot_bl = Vector((hx, -hz, hy))
    pivot = bpy.data.objects.new("DriverDoorPivot", None)
    bpy.context.scene.collection.objects.link(pivot)
    pivot.location = pivot_bl
    door_obj.parent = pivot
    door_obj.location = -pivot_bl
    return pivot, door_obj


def render_preview_pair(name: str, pivot: bpy.types.Object, preview_dir: Path):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = 800
    scene.render.resolution_y = 480
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 82
    world = bpy.data.worlds.new("DoorPreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.35, 0.38, 0.44, 1.0)
        bg.inputs[1].default_value = 1.5
    sun_data = bpy.data.lights.new("DoorPreviewSun", type="SUN")
    sun_data.energy = 3.2
    sun = bpy.data.objects.new("DoorPreviewSun", sun_data)
    scene.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(48), 0.0, math.radians(-35))
    cam_data = bpy.data.cameras.new("DoorPreviewCam")
    cam = bpy.data.objects.new("DoorPreviewCam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    for m in bpy.data.materials:
        if not m or not m.use_nodes:
            continue
        bsdf = m.node_tree.nodes.get("Principled BSDF")
        if not bsdf:
            continue
        if m.name == "Paint":
            bsdf.inputs["Base Color"].default_value = (0.22, 0.30, 0.16, 1.0) if name == "gt4rs" else (0.35, 0.42, 0.52, 1.0)
        elif m.name.lower() in ("trim", "interior", "panelgap"):
            bsdf.inputs["Base Color"].default_value = (0.06, 0.065, 0.07, 1.0)

    preview_dir.mkdir(parents=True, exist_ok=True)
    for tag, angle in (("closed", 0.0), ("open", -1.36)):
        pivot.rotation_euler = (0.0, 0.0, angle)
        bpy.context.view_layer.update()
        cam.location = Vector((1.75, 3.65, 1.48))
        cam.rotation_euler = (Vector((0.35, 0.1, 0.68)) - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(preview_dir / f"{name}_{tag}_rear.jpg")
        bpy.ops.render.render(write_still=True)

    pivot.rotation_euler = (0.0, 0.0, 0.0)
    bpy.context.view_layer.update()
    bpy.data.objects.remove(cam, do_unlink=True)
    bpy.data.objects.remove(sun, do_unlink=True)


def main():
    args = sys.argv[sys.argv.index("--") + 1 :]
    name = args[0]
    in_path = Path(args[1]).resolve()
    out_path = Path(args[2]).resolve()
    preview_dir = Path(args[3]).resolve() if len(args) > 3 and args[3] else None

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(in_path))
    body = bpy.data.objects.get("Body")
    if not body or body.type != "MESH":
        raise RuntimeError(f"Missing Body mesh in {in_path}")
    pivot, door_obj = apply_vehicle_door(name, body)

    keep = {body, pivot, door_obj}
    for obj in list(bpy.data.objects):
        if obj not in keep:
            bpy.data.objects.remove(obj, do_unlink=True)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_yup=True,
        export_materials="EXPORT",
        export_normals=True,
        export_texcoords=True,
    )
    if preview_dir:
        render_preview_pair(name, pivot, preview_dir)
    print(f"Split {name}: body_polys={len(body.data.polygons)} door_polys={len(door_obj.data.polygons)} pivot={DOOR_SPECS[name]['hinge']}")


if __name__ == "__main__":
    main()
