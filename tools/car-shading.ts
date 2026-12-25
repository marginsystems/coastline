import { resolve } from 'node:path';
import { NodeIO, type Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { Vector3 } from 'three';
import { packModel } from './pack-geometry.ts';
import { simplifyCar } from './simplify-cars.ts';

export const CAR_SHADING = { file: 'public/models/traffic/compact.glb', creaseDegrees: 38, grid: 20000, farOffDegrees: 30, badge: { low: [-0.12, 0.62, 2.1], high: [0.12, 0.72, 2.24] } } as const;

interface Corner {
  readonly face: number;
  readonly angle: number;
}

function points(primitive: Primitive, semantic: string): Vector3[] {
  const attribute = primitive.getAttribute(semantic), element: number[] = [];
  if (!attribute) throw new Error(`car has no ${semantic}`);
  return Array.from({ length: attribute.getCount() }, (_, i) => {
    const [x = 0, y = 0, z = 0] = attribute.getElement(i, element);
    return new Vector3(x, y, z);
  });
}

function triangles(primitive: Primitive): number[] {
  const indices = primitive.getIndices();
  if (!indices) throw new Error('car is not indexed');
  return Array.from({ length: indices.getCount() }, (_, i) => indices.getScalar(i));
}

function facing(places: readonly Vector3[], order: readonly number[]): Vector3[] {
  return Array.from({ length: order.length / 3 }, (_, face) => {
    const [a, b, c] = [0, 1, 2].map((k) => places[order[face * 3 + k] ?? 0] ?? new Vector3());
    return a && b && c ? b.clone().sub(a).cross(c.clone().sub(a)) : new Vector3();
  });
}

export function shadingError(primitive: Primitive): number {
  const normals = points(primitive, 'NORMAL'), order = triangles(primitive), faces = facing(points(primitive, 'POSITION'), order);
  const limit = Math.cos(CAR_SHADING.farOffDegrees * Math.PI / 180);
  let area = 0, wrong = 0;
  faces.forEach((face, index) => {
    const mean = new Vector3();
    for (let k = 0; k < 3; k++) mean.add(normals[order[index * 3 + k] ?? 0] ?? new Vector3());
    const size = face.length();
    area += size;
    if (size > 0 && mean.normalize().dot(face) < limit * size) wrong += size;
  });
  return wrong / area;
}

export function reshade(primitive: Primitive, creaseDegrees: number = CAR_SHADING.creaseDegrees): void {
  const places = points(primitive, 'POSITION'), order = triangles(primitive), faces = facing(places, order);
  const directions = faces.map((face) => face.clone().normalize()), around = new Map<string, Corner[]>();
  const spot = (vertex: number): string => (places[vertex] ?? new Vector3()).toArray().map((value) => Math.round(value * CAR_SHADING.grid)).join();
  order.forEach((vertex, corner) => {
    const face = Math.floor(corner / 3), at = places[vertex], next = places[order[face * 3 + (corner + 1) % 3] ?? 0], last = places[order[face * 3 + (corner + 2) % 3] ?? 0];
    if (!at || !next || !last) return;
    const angle = next.clone().sub(at).angleTo(last.clone().sub(at)), key = spot(vertex), here = around.get(key) ?? [];
    here.push({ face, angle: Number.isFinite(angle) ? angle : 0 });
    around.set(key, here);
  });
  const crease = Math.cos(creaseDegrees * Math.PI / 180), made = new Map<string, number>(), from: number[] = [], normals: number[] = [];
  const colour = primitive.getAttribute('COLOR_0'), shade: number[] = [];
  const packed = order.map((vertex, corner) => {
    const own = directions[Math.floor(corner / 3)] ?? new Vector3(0, 1, 0), sum = new Vector3();
    for (const { face, angle } of around.get(spot(vertex)) ?? []) {
      const other = directions[face], size = faces[face];
      if (other && size && other.dot(own) > crease) sum.addScaledVector(size, angle);
    }
    const normal = sum.lengthSq() > 0 ? sum.normalize() : own, key = `${spot(vertex)}:${colour?.getElement(vertex, shade).join()}:${normal.toArray().map((value) => Math.round(value * 500)).join()}`;
    let index = made.get(key);
    if (index === undefined) {
      index = from.length;
      made.set(key, index);
      from.push(vertex);
      normals.push(normal.x, normal.y, normal.z);
    }
    return index;
  });
  for (const semantic of primitive.listSemantics()) {
    const attribute = primitive.getAttribute(semantic), element: number[] = [];
    if (!attribute) continue;
    const values = semantic === 'NORMAL' ? normals : from.flatMap((vertex) => attribute.getElement(vertex, element).slice(0, attribute.getElementSize()));
    primitive.setAttribute(semantic, attribute.clone().setNormalized(false).setArray(new Float32Array(values)));
  }
  const indices = primitive.getIndices();
  if (indices) primitive.setIndices(indices.clone().setArray(new Uint16Array(packed)));
}

export function badgeTriangles(primitive: Primitive): ReadonlySet<number> {
  const places = points(primitive, 'POSITION'), order = triangles(primitive), { low, high } = CAR_SHADING.badge;
  const roots = new Map<string, string>(), spot = (vertex: number): string => (places[vertex] ?? new Vector3()).toArray().map((value) => Math.round(value * CAR_SHADING.grid / 4)).join();
  const find = (from: string): string => {
    let at = from;
    for (let next = roots.get(at); next !== undefined && next !== at; next = roots.get(at)) at = next;
    roots.set(from, at);
    return at;
  };
  for (let i = 0; i < order.length; i += 3) {
    const [first = '', ...rest] = [0, 1, 2].map((k) => spot(order[i + k] ?? 0));
    if (!roots.has(first)) roots.set(first, first);
    for (const other of rest) roots.set(roots.has(other) ? find(other) : other, find(first));
  }
  const outside = new Set<string>();
  places.forEach((place, vertex) => {
    if (place.toArray().some((value, axis) => value < (low[axis] ?? 0) || value > (high[axis] ?? 0))) outside.add(find(spot(vertex)));
  });
  return new Set(order.flatMap((vertex, corner) => corner % 3 === 0 && !outside.has(find(spot(vertex))) ? [corner / 3] : []));
}

export function removeBadge(primitive: Primitive): number {
  const badge = badgeTriangles(primitive), indices = primitive.getIndices();
  if (indices) primitive.setIndices(indices.clone().setArray(new Uint16Array(triangles(primitive).filter((_, corner) => !badge.has(Math.floor(corner / 3))))));
  return badge.size;
}

export async function openCar(file: string = CAR_SHADING.file) {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  const document = await io.read(resolve(file));
  return { io, document, primitives: document.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives()) };
}

export async function rebuildCompact(): Promise<void> {
  const { file } = CAR_SHADING, far = file.replace('.glb', '-far.glb'), near = await openCar();
  const save = async ({ io, document }: Awaited<ReturnType<typeof openCar>>, to: string): Promise<void> => {
    const root = document.getRoot();
    for (const accessor of root.listAccessors()) if (accessor.listParents().every((parent) => parent === root)) accessor.dispose();
    await io.write(resolve(to), document);
  };
  for (const primitive of near.primitives) {
    console.log(`badge ${removeBadge(primitive)} triangles, shading ${(100 * shadingError(primitive)).toFixed(1)}% far off before`);
    reshade(primitive, 180);
  }
  await save(near, file);
  console.log(`distant version ${await simplifyCar('compact')} triangles`);
  const distant = await openCar(far);
  distant.primitives.forEach((primitive) => reshade(primitive));
  await save(distant, far);
  near.primitives.forEach((primitive) => reshade(primitive));
  await save(near, file);
  await packModel(file, file);
}

if (process.argv[1] === import.meta.filename) await rebuildCompact();
