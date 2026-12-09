from pathlib import Path
from typing import Final
import bpy
import bmesh

HEAD_NAME: Final = 'GEO-body_male_realistic'
EXTRACTED_NAME: Final = 'HumanBase'
CUT_HEIGHT: Final = 1.427
NECK_BLEND: Final = 0.071
NECK_WIDTH: Final = 0.051
NECK_DEPTH: Final = 0.048
SOURCE_HIP: Final = 0.845
SOURCE_DEPTH: Final = -0.052
UNITS: Final = 4096
TARGETS: Final = {'NEAR_HEAD': 490, 'FAR_HEAD': 90}
OUTPUT: Final = Path(__file__).resolve().parent.parent / 'src' / 'world' / 'open-world' / 'pedestrian-head-data.ts'


def head_topology(source: bpy.types.Object, triangles: int) -> tuple[list[int], list[int]]:
    mesh = source.data.copy()
    assert isinstance(mesh, bpy.types.Mesh)
    edit = bmesh.new()
    edit.from_mesh(mesh)
    bmesh.ops.bisect_plane(edit, geom=[*edit.verts, *edit.edges, *edit.faces], dist=0.00001,
                          plane_co=(0.0, 0.0, CUT_HEIGHT), plane_no=(0.0, 0.0, 1.0), clear_inner=True)
    bmesh.ops.triangulate(edit, faces=list(edit.faces))
    edit.to_mesh(mesh)
    edit.free()
    obj = bpy.data.objects.new('Decimated pedestrian head', mesh)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    reduce = obj.modifiers.new('Body silhouette decimation', 'DECIMATE')
    reduce.ratio = min(1.0, triangles / len(mesh.polygons))
    bpy.ops.object.modifier_apply(modifier=reduce.name)
    mesh.calc_loop_triangles()
    vertices: list[int] = []
    for vertex in mesh.vertices:
        x, y, z = vertex.co
        depth = SOURCE_DEPTH - y
        t = min(1.0, max(0.0, (z - CUT_HEIGHT) / NECK_BLEND))
        blend = t * t * (3.0 - 2.0 * t)
        ellipse = max(1.0, ((x / NECK_WIDTH) ** 2 + (depth / NECK_DEPTH) ** 2) ** 0.5)
        taper = blend + (1.0 - blend) / ellipse
        vertices.extend(round(value * UNITS) for value in (x * taper, z - SOURCE_HIP, depth * taper))
    faces = [index for face in mesh.loop_triangles for index in face.vertices]
    bpy.data.objects.remove(obj, do_unlink=True)
    return vertices, faces


def rows(values: list[int]) -> str:
    return '\n'.join('    ' + ', '.join(map(str, values[i:i + 21])) + ',' for i in range(0, len(values), 21))


source = bpy.data.objects.get(HEAD_NAME) or bpy.data.objects.get(EXTRACTED_NAME)
assert source is not None and isinstance(source.data, bpy.types.Mesh)
blocks = [f'export const HEAD_UNITS = {UNITS};']
for name, count in TARGETS.items():
    vertices, triangles = head_topology(source, count)
    blocks.append(f'export const {name} = {{\n  points: new Int16Array([\n{rows(vertices)}\n  ]),'
                  f'\n  indices: new Uint16Array([\n{rows(triangles)}\n  ]),\n}};')
OUTPUT.write_text('\n\n'.join(blocks) + '\n')
