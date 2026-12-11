import * as THREE from 'three';
import { GROUND_DEPTH, GROUND_LAYERS, groundLayerOf, groundOffset, type GroundLayer } from './ground-layers.ts';

export const GROUND_OVERLAP = {
  cellMetres: 4,
  minArea: 0.004,
  minUp: 0.5,
  band: [-0.25, 0.4],
  belowTolerance: 0.0001,
  heightSlack: 0.00001,
  crossingSlope: 0.03,
} as const;

export interface GroundSurface {
  readonly name: string;
  readonly layer: GroundLayer | null;
  readonly blends: boolean;
}

export interface GroundTriangle {
  readonly surface: number;
  readonly points: Float64Array;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly minY: number;
  readonly maxY: number;
}

export interface GroundScan {
  readonly surfaces: readonly GroundSurface[];
  readonly triangles: readonly GroundTriangle[];
}

export type OverlapReason = 'same-surface' | 'unlayered' | 'same-layer' | 'unseparated' | 'inverted';

export interface GroundOverlap {
  readonly reason: OverlapReason;
  readonly a: GroundSurface;
  readonly b: GroundSurface;
  readonly x: number;
  readonly z: number;
  readonly area: number;
  readonly gap: number;
}

type Polygon = [number, number][];

const materialsOf = (mesh: THREE.Mesh): readonly THREE.Material[] => Array.isArray(mesh.material) ? mesh.material : [mesh.material];

const surfaceName = (mesh: THREE.Object3D): string => {
  const names: string[] = [];
  for (let node: THREE.Object3D | null = mesh; node; node = node.parent) if (node.name) names.push(node.name);
  return names.length > 0 ? names.join(' < ') : mesh.type;
};

export function scanGround(root: THREE.Object3D): GroundScan {
  root.updateMatrixWorld(true);
  const surfaces: GroundSurface[] = [], triangles: GroundTriangle[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3(), normal = new THREE.Vector3();
  const instance = new THREE.Matrix4(), world = new THREE.Matrix4();
  const [low, high] = GROUND_OVERLAP.band;
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const geometry: unknown = object.geometry;
    if (!(geometry instanceof THREE.BufferGeometry)) return;
    const position = geometry.getAttribute('position');
    if (!position) return;
    const materials = materialsOf(object);
    const sides = new Set(materials.map((material) => material.side));
    const surface = surfaces.length;
    surfaces.push({ name: surfaceName(object), layer: groundLayerOf(object), blends: materials.every((material) => !material.depthWrite) });
    const index = geometry.index;
    const count = index ? index.count : position.count;
    const copies = object instanceof THREE.InstancedMesh ? object.count : 1;
    for (let copy = 0; copy < copies; copy++) {
      if (object instanceof THREE.InstancedMesh) world.multiplyMatrices(object.matrixWorld, (object.getMatrixAt(copy, instance), instance));
      else world.copy(object.matrixWorld);
      const flip = world.determinant() < 0 ? -1 : 1;
      for (let i = 0; i + 2 < count; i += 3) {
        const at = (k: number): number => index ? index.getX(i + k) : i + k;
        a.fromBufferAttribute(position, at(0)).applyMatrix4(world);
        b.fromBufferAttribute(position, at(1)).applyMatrix4(world);
        c.fromBufferAttribute(position, at(2)).applyMatrix4(world);
        const minY = Math.min(a.y, b.y, c.y), maxY = Math.max(a.y, b.y, c.y);
        if (minY < low || maxY > high) continue;
        normal.crossVectors(ab.subVectors(b, a), ac.subVectors(c, a));
        if (normal.lengthSq() < 1e-12) continue;
        normal.normalize().multiplyScalar(flip);
        const facing = sides.has(THREE.DoubleSide) ? Math.abs(normal.y) : sides.has(THREE.BackSide) ? -normal.y : normal.y;
        if (facing < GROUND_OVERLAP.minUp) continue;
        triangles.push({
          surface, points: Float64Array.of(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z),
          minX: Math.min(a.x, b.x, c.x), maxX: Math.max(a.x, b.x, c.x),
          minZ: Math.min(a.z, b.z, c.z), maxZ: Math.max(a.z, b.z, c.z), minY, maxY,
        });
      }
    }
  });
  return { surfaces, triangles };
}

function footprint(triangle: GroundTriangle): Polygon {
  const p = triangle.points;
  const ax = p[0] ?? 0, az = p[2] ?? 0, bx = p[3] ?? 0, bz = p[5] ?? 0, cx = p[6] ?? 0, cz = p[8] ?? 0;
  return (bx - ax) * (cz - az) - (bz - az) * (cx - ax) < 0 ? [[ax, az], [cx, cz], [bx, bz]] : [[ax, az], [bx, bz], [cx, cz]];
}

const covers = (triangle: GroundTriangle, x: number, z: number): boolean => footprint(triangle).every(([fx, fz], i, corners) => {
  const [tx, tz] = corners[(i + 1) % corners.length] ?? [fx, fz];
  return (tx - fx) * (z - fz) - (tz - fz) * (x - fx) >= 0;
});

export function surfaceHeights(geometry: THREE.BufferGeometry, fallback: (x: number, z: number) => number): (x: number, z: number) => number {
  const cell = GROUND_OVERLAP.cellMetres;
  const cells = new Map<string, GroundTriangle[]>();
  for (const triangle of scanGround(new THREE.Mesh(geometry)).triangles) {
    for (let cx = Math.floor(triangle.minX / cell); cx <= Math.floor(triangle.maxX / cell); cx++) {
      for (let cz = Math.floor(triangle.minZ / cell); cz <= Math.floor(triangle.maxZ / cell); cz++) {
        const key = cx + ',' + cz;
        const list = cells.get(key);
        if (list) list.push(triangle);
        else cells.set(key, [triangle]);
      }
    }
  }
  return (x, z) => {
    const hit = cells.get(Math.floor(x / cell) + ',' + Math.floor(z / cell))?.find((triangle) => covers(triangle, x, z));
    return Math.max(hit ? heightOn(hit, x, z) : -Infinity, fallback(x, z));
  };
}

function clip(subject: Polygon, edgeFrom: readonly [number, number], edgeTo: readonly [number, number]): Polygon {
  const [fx, fz] = edgeFrom, [tx, tz] = edgeTo;
  return clipBy(subject, ([x, z]) => (tx - fx) * (z - fz) - (tz - fz) * (x - fx));
}

const cross = (p: readonly [number, number], q: readonly [number, number], dp: number, dq: number): [number, number] => {
  const t = dp / (dp - dq);
  return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
};

function area(polygon: Polygon): number {
  let sum = 0;
  polygon.forEach(([x, z], i) => {
    const [nx, nz] = polygon[(i + 1) % polygon.length] ?? [x, z];
    sum += x * nz - nx * z;
  });
  return Math.abs(sum) / 2;
}

function heightOn(triangle: GroundTriangle, x: number, z: number): number {
  const p = triangle.points;
  const ax = p[0] ?? 0, ay = p[1] ?? 0, az = p[2] ?? 0, bx = p[3] ?? 0, by = p[4] ?? 0, bz = p[5] ?? 0, cx = p[6] ?? 0, cy = p[7] ?? 0, cz = p[8] ?? 0;
  const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
  if (Math.abs(det) < 1e-12) return (ay + by + cy) / 3;
  const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
  const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
  return u * ay + v * by + (1 - u - v) * cy;
}

function clipBy(subject: Polygon, value: (point: readonly [number, number]) => number): Polygon {
  const out: Polygon = [];
  subject.forEach((current, i) => {
    const previous = subject[(i + subject.length - 1) % subject.length] ?? current;
    const now = value(current), before = value(previous);
    if (now >= 0) {
      if (before < 0) out.push(cross(previous, current, before, now));
      out.push(current);
    } else if (before >= 0) out.push(cross(previous, current, before, now));
  });
  return out;
}

function closeBand(polygon: Polygon, first: GroundTriangle, second: GroundTriangle, within: number): { polygon: Polygon; area: number } {
  const gap = ([x, z]: readonly [number, number]): number => heightOn(first, x, z) - heightOn(second, x, z);
  const reach = within - GROUND_OVERLAP.heightSlack;
  const band = clipBy(clipBy(polygon, (point) => reach - gap(point)), (point) => reach + gap(point));
  return { polygon: band, area: band.length < 3 ? 0 : area(band) };
}

export function overlapOf(first: GroundTriangle, second: GroundTriangle): { polygon: Polygon; area: number } {
  const edges = footprint(second);
  let polygon = footprint(first);
  for (let i = 0; i < edges.length && polygon.length > 0; i++) {
    const from = edges[i], to = edges[(i + 1) % edges.length];
    if (from && to) polygon = clip(polygon, from, to);
  }
  return { polygon, area: polygon.length < 3 ? 0 : area(polygon) };
}

function judge(scan: GroundScan, first: GroundTriangle, second: GroundTriangle, polygon: Polygon): OverlapReason | null {
  const a = scan.surfaces[first.surface], b = scan.surfaces[second.surface];
  if (!a || !b) return null;
  if (first.surface === second.surface) return a.blends ? null : 'same-surface';
  if (!a.layer || !b.layer) return 'unlayered';
  if (a.layer === b.layer) return a.blends && b.blends ? null : 'same-layer';
  const aboveFirst = GROUND_LAYERS[a.layer].rank > GROUND_LAYERS[b.layer].rank;
  const [upper, lower] = aboveFirst ? [first, second] : [second, first];
  const [top, bottom] = aboveFirst ? [a.layer, b.layer] : [b.layer, a.layer];
  if (GROUND_LAYERS[top].offset >= GROUND_LAYERS[bottom].offset) return 'unseparated';
  return polygon.every(([x, z]) => heightOn(upper, x, z) < heightOn(lower, x, z) - GROUND_OVERLAP.belowTolerance) ? 'inverted' : null;
}

function slope(triangle: GroundTriangle): [number, number] {
  const p = triangle.points;
  const ax = p[0] ?? 0, ay = p[1] ?? 0, az = p[2] ?? 0;
  const ux = (p[3] ?? 0) - ax, uy = (p[4] ?? 0) - ay, uz = (p[5] ?? 0) - az;
  const vx = (p[6] ?? 0) - ax, vy = (p[7] ?? 0) - ay, vz = (p[8] ?? 0) - az;
  const det = ux * vz - uz * vx;
  if (Math.abs(det) < 1e-12) return [0, 0];
  return [(uy * vz - uz * vy) / det, (ux * vy - uy * vx) / det];
}

function crossing(first: GroundTriangle, second: GroundTriangle): boolean {
  const [ax, az] = slope(first), [bx, bz] = slope(second);
  return Math.hypot(ax - bx, az - bz) > GROUND_OVERLAP.crossingSlope;
}

export function groundOverlaps(scan: GroundScan, coplanarMetres: number = GROUND_DEPTH.coplanarMetres): GroundOverlap[] {
  const cell = GROUND_OVERLAP.cellMetres;
  const cells = new Map<string, number[]>();
  scan.triangles.forEach((triangle, i) => {
    for (let cx = Math.floor(triangle.minX / cell); cx <= Math.floor(triangle.maxX / cell); cx++) {
      for (let cz = Math.floor(triangle.minZ / cell); cz <= Math.floor(triangle.maxZ / cell); cz++) {
        const key = cx + ',' + cz;
        const list = cells.get(key);
        if (list) list.push(i);
        else cells.set(key, [i]);
      }
    }
  });
  const found: GroundOverlap[] = [];
  for (const [key, list] of cells) {
    const [cx, cz] = key.split(',').map(Number) as [number, number];
    for (let i = 0; i < list.length; i++) {
      const first = scan.triangles[list[i] ?? -1];
      if (!first) continue;
      for (let j = i + 1; j < list.length; j++) {
        const second = scan.triangles[list[j] ?? -1];
        if (!second) continue;
        const minX = Math.max(first.minX, second.minX), minZ = Math.max(first.minZ, second.minZ);
        if (minX > Math.min(first.maxX, second.maxX) || minZ > Math.min(first.maxZ, second.maxZ)) continue;
        if (Math.floor(minX / cell) !== cx || Math.floor(minZ / cell) !== cz) continue;
        if (first.minY - second.maxY > coplanarMetres || second.minY - first.maxY > coplanarMetres) continue;
        if (crossing(first, second)) continue;
        const { polygon, area: shared } = overlapOf(first, second);
        if (shared < GROUND_OVERLAP.minArea) continue;
        const near = closeBand(polygon, first, second, coplanarMetres);
        if (near.area < GROUND_OVERLAP.minArea) continue;
        const gap = Math.min(...polygon.map(([x, z]) => Math.abs(heightOn(first, x, z) - heightOn(second, x, z))));
        const reason = judge(scan, first, second, near.polygon);
        if (!reason) continue;
        const a = scan.surfaces[first.surface], b = scan.surfaces[second.surface];
        if (!a || !b) continue;
        const x = near.polygon.reduce((sum, [px]) => sum + px, 0) / near.polygon.length;
        const z = near.polygon.reduce((sum, [, pz]) => sum + pz, 0) / near.polygon.length;
        found.push({ reason, a, b, x, z, area: near.area, gap });
      }
    }
  }
  return found;
}

export function layerMismatches(root: THREE.Object3D): string[] {
  const wrong: string[] = [];
  root.traverse((object) => {
    const layer = groundLayerOf(object);
    if (!layer || !(object instanceof THREE.Mesh)) return;
    const expected = groundOffset(layer);
    for (const material of materialsOf(object)) {
      if (material.polygonOffset !== expected.polygonOffset || material.polygonOffsetFactor !== expected.polygonOffsetFactor || material.polygonOffsetUnits !== expected.polygonOffsetUnits) {
        wrong.push(`${surfaceName(object)} sits on ${layer} but its material offset is ${material.polygonOffsetFactor}/${material.polygonOffsetUnits}`);
      }
    }
    if (object.renderOrder !== GROUND_LAYERS[layer].renderOrder) wrong.push(`${surfaceName(object)} sits on ${layer} but renders at order ${object.renderOrder}`);
  });
  return wrong;
}

export function summarizeOverlaps(overlaps: readonly GroundOverlap[], cellMetres = 40): string[] {
  const groups = new Map<string, { overlap: GroundOverlap; count: number; area: number }>();
  for (const overlap of overlaps) {
    const key = [overlap.reason, overlap.a.name, overlap.b.name, Math.round(overlap.x / cellMetres), Math.round(overlap.z / cellMetres)].join('|');
    const group = groups.get(key);
    if (group) {
      group.count++;
      group.area += overlap.area;
    } else groups.set(key, { overlap, count: 1, area: overlap.area });
  }
  return [...groups.values()].map(({ overlap, count, area: total }) =>
    `${overlap.reason}: ${overlap.a.name} [${overlap.a.layer ?? 'none'}] x ${overlap.b.name} [${overlap.b.layer ?? 'none'}] near (${overlap.x.toFixed(1)}, ${overlap.z.toFixed(1)}) ${count} tris ${total.toFixed(2)} m2 gap ${(overlap.gap * 1000).toFixed(1)} mm`);
}
