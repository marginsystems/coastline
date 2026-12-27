import * as THREE from 'three';
import { RELIEF_HILLS, reliefAt } from '../../sim/world/relief.ts';

export const CONTOUR = { tolerance: 0.004, shortest: 1.5, longest: 48, passes: 10 } as const;

const SUPPORT = {
  minX: Math.min(...RELIEF_HILLS.map((hill) => hill.x - hill.rx)),
  maxX: Math.max(...RELIEF_HILLS.map((hill) => hill.x + hill.rx)),
  minZ: Math.min(...RELIEF_HILLS.map((hill) => hill.z - hill.rz)),
  maxZ: Math.max(...RELIEF_HILLS.map((hill) => hill.z + hill.rz)),
  shortSquared: CONTOUR.shortest ** 2 * (1 - 8 * Number.EPSILON),
  longSquared: CONTOUR.longest ** 2 * (1 - 8 * Number.EPSILON),
  normalizedCurvature: 6,
  chordErrorFactor: 1 / 8,
  roundingMargin: 1e-9,
} as const;

const done = new WeakSet<THREE.BufferGeometry>();

type Corner = readonly [number, number, number];

function chordErrorBounds({ min, max }: THREE.Box3) {
  let x = 0, z = 0;
  for (const hill of RELIEF_HILLS) {
    if (hill.x + hill.rx < min.x || hill.x - hill.rx > max.x || hill.z + hill.rz < min.z || hill.z - hill.rz > max.z) continue;
    const error = Math.abs(hill.height) * SUPPORT.normalizedCurvature * SUPPORT.chordErrorFactor;
    x += error / (hill.rx * hill.rx);
    z += error / (hill.rz * hill.rz);
  }
  return { x, z };
}

function bows(ax: number, az: number, bx: number, bz: number, from: number, to: number, tolerance: number): boolean {
  const reach = Math.hypot(bx - ax, bz - az);
  if (reach <= CONTOUR.shortest) return false;
  const steps = 2 * Math.ceil(reach / (2 * CONTOUR.longest));
  let raised = from !== 0 || to !== 0;
  for (let step = 1; step < steps; step++) {
    const along = step / steps, height = reliefAt(ax + (bx - ax) * along, az + (bz - az) * along);
    if (Math.abs(height - (from + (to - from) * along)) > tolerance) return true;
    raised ||= height !== 0;
  }
  return reach > CONTOUR.longest && raised;
}

function pieces(corner: Corner, ab: number, bc: number, ca: number): Corner[] {
  const [a, b, c] = corner;
  if (ab >= 0 && bc >= 0 && ca >= 0) return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]];
  if (ab >= 0 && bc >= 0) return [[a, ab, c], [ab, bc, c], [ab, b, bc]];
  if (bc >= 0 && ca >= 0) return [[a, b, bc], [a, bc, ca], [ca, bc, c]];
  if (ab >= 0 && ca >= 0) return [[a, ab, ca], [ab, b, ca], [b, c, ca]];
  if (ab >= 0) return [[a, ab, c], [ab, b, c]];
  if (bc >= 0) return [[a, b, bc], [a, bc, c]];
  if (ca >= 0) return [[a, b, ca], [b, c, ca]];
  return [corner];
}

function roomier(array: THREE.TypedArray, length: number): THREE.TypedArray {
  if (array instanceof Uint8Array) return new Uint8Array(length);
  if (array instanceof Int8Array) return new Int8Array(length);
  if (array instanceof Uint16Array) return new Uint16Array(length);
  if (array instanceof Int16Array) return new Int16Array(length);
  if (array instanceof Uint32Array) return new Uint32Array(length);
  if (array instanceof Float32Array) return new Float32Array(length);
  throw new Error('Contour cannot grow this attribute');
}

export function contourGeometry(geometry: THREE.BufferGeometry, place: THREE.Matrix4 | null = null, tolerance: number = CONTOUR.tolerance): readonly number[] | null {
  if (done.has(geometry)) return null;
  done.add(geometry);
  const position = geometry.getAttribute('position');
  if (!position || geometry.morphAttributes.position || geometry instanceof THREE.InstancedBufferGeometry) return null;
  if (Object.values(geometry.attributes).some((attribute) => !(attribute instanceof THREE.BufferAttribute))) return null;
  const xs: number[] = [], zs: number[] = [];
  const point = new THREE.Vector3();
  const bounds = new THREE.Box3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    if (place) point.applyMatrix4(place);
    bounds.expandByPoint(point);
    xs.push(point.x);
    zs.push(point.z);
  }
  const error = chordErrorBounds(bounds);
  const budget = tolerance - SUPPORT.roundingMargin;
  if (error.x === 0 && error.z === 0 && budget > 0) return null;
  const index = geometry.getIndex();
  const total = index ? index.count : position.count;
  const at = (i: number): number => index ? index.getX(i) : i;
  const heights: number[] = [];
  const height = (i: number, x: number, z: number): number => heights[i] ??= reliefAt(x, z);
  const halves = new Map<number, number>();
  const parents: [number, number][] = [];
  const first = position.count;
  const halfway = (a: number, b: number): number => {
    const ax = xs[a] ?? 0, az = zs[a] ?? 0, bx = xs[b] ?? 0, bz = zs[b] ?? 0;
    const dx = bx - ax, dz = bz - az;
    const xx = dx * dx, zz = dz * dz, squared = xx + zz;
    if (squared < SUPPORT.shortSquared || (squared < SUPPORT.longSquared && xx * error.x + zz * error.z < budget)) return -1;
    if ((ax < SUPPORT.minX && bx < SUPPORT.minX) || (ax > SUPPORT.maxX && bx > SUPPORT.maxX)
      || (az < SUPPORT.minZ && bz < SUPPORT.minZ) || (az > SUPPORT.maxZ && bz > SUPPORT.maxZ)) return -1;
    const key = Math.min(a, b) * 2 ** 26 + Math.max(a, b);
    const known = halves.get(key);
    if (known !== undefined) return known;
    let made = -1;
    if (bows(ax, az, bx, bz, height(a, ax, az), height(b, bx, bz), tolerance)) {
      made = first + parents.length;
      parents.push([a, b]);
      xs.push((ax + bx) / 2);
      zs.push((az + bz) / 2);
    }
    halves.set(key, made);
    return made;
  };
  const out: number[] = [], spans: number[] = [];
  for (let i = 0; i + 2 < total; i += 3) {
    const a = at(i), b = at(i + 1), c = at(i + 2);
    const ab = halfway(a, b), bc = halfway(b, c), ca = halfway(c, a);
    if (ab < 0 && bc < 0 && ca < 0) {
      if (spans.length) {
        out.push(a, b, c);
        spans.push(3);
      }
      continue;
    }
    if (!spans.length) {
      for (let prior = 0; prior < i; prior += 3) {
        out.push(at(prior), at(prior + 1), at(prior + 2));
        spans.push(3);
      }
    }
    let queue = pieces([a, b, c], ab, bc, ca);
    for (let pass = 1; pass < CONTOUR.passes; pass++) {
      const next: Corner[] = [];
      for (const corner of queue) {
        const [a, b, c] = corner;
        next.push(...pieces(corner, halfway(a, b), halfway(b, c), halfway(c, a)));
      }
      const settled = next.length === queue.length;
      queue = next;
      if (settled) break;
    }
    for (const corner of queue) out.push(...corner);
    spans.push(queue.length * 3);
  }
  if (!parents.length) return null;
  const count = first + parents.length;
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    if (!(attribute instanceof THREE.BufferAttribute)) continue;
    const { itemSize, array, normalized } = attribute;
    const grown = roomier(array, count * itemSize);
    grown.set(array);
    parents.forEach(([a, b], i) => {
      for (let k = 0; k < itemSize; k++) grown[(first + i) * itemSize + k] = ((grown[a * itemSize + k] ?? 0) + (grown[b * itemSize + k] ?? 0)) / 2;
    });
    geometry.setAttribute(name, new THREE.BufferAttribute(grown, itemSize, normalized));
  }
  const starts = [0];
  for (const span of spans) starts.push((starts[starts.length - 1] ?? 0) + span);
  const moved = (from: number): number => starts[Math.min(spans.length, Math.floor(from / 3))] ?? out.length;
  const groups = geometry.groups.map((group) => ({ start: moved(group.start), end: moved(group.start + group.count), material: group.materialIndex }));
  geometry.clearGroups();
  for (const group of groups) geometry.addGroup(group.start, group.end - group.start, group.material);
  if (geometry.drawRange.count !== Infinity) geometry.setDrawRange(moved(geometry.drawRange.start), moved(geometry.drawRange.start + geometry.drawRange.count) - moved(geometry.drawRange.start));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(out), 1));
  return spans;
}

export const WIDE = { settled: 0.012, cells: [1, 3, 8] } as const;

export interface Standing {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly width: number;
  readonly depth: number;
}

export function bowUnder({ x, z, yaw, width, depth }: Standing): number {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  const at = (across: number, along: number): number =>
    reliefAt(x + across * width / 2 * c + along * depth / 2 * s, z - across * width / 2 * s + along * depth / 2 * c);
  const middle = at(0, 0);
  return Math.max(
    Math.abs(middle - (at(-1, 0) + at(1, 0)) / 2),
    Math.abs(middle - (at(0, -1) + at(0, 1)) / 2),
    Math.abs(middle - (at(-1, -1) + at(1, 1)) / 2),
    Math.abs(middle - (at(-1, 1) + at(1, -1)) / 2),
  );
}

export function byContour<T>(items: readonly T[], standing: (item: T) => Standing): { readonly cells: number; readonly items: T[] }[] {
  const tiers = WIDE.cells.map((cells) => ({ cells, items: new Array<T>() }));
  for (const item of items) {
    const bow = bowUnder(standing(item));
    const tier = tiers.find(({ cells }) => bow / (cells * cells) <= WIDE.settled) ?? tiers[tiers.length - 1];
    tier?.items.push(item);
  }
  return tiers.filter((tier) => tier.items.length > 0);
}

export function celled(source: THREE.BufferGeometry, cells: number): THREE.BufferGeometry {
  if (cells === 1) return source;
  if (source instanceof THREE.BoxGeometry) return new THREE.BoxGeometry(source.parameters.width, source.parameters.height, source.parameters.depth, cells, 1, cells);
  const flat = source.index ? source.toNonIndexed() : source;
  const result = new THREE.BufferGeometry();
  const corners: [number, number][] = [];
  for (let i = 0; i < cells; i++) for (let k = 0; k < cells - i; k++) {
    corners.push([i, k], [i + 1, k], [i, k + 1]);
    if (i + k < cells - 1) corners.push([i + 1, k], [i + 1, k + 1], [i, k + 1]);
  }
  for (const [name, attribute] of Object.entries(flat.attributes)) {
    const values: number[] = [];
    for (let triangle = 0; triangle + 2 < attribute.count; triangle += 3) {
      for (const [u, v] of corners) for (let k = 0; k < attribute.itemSize; k++) {
        const a = attribute.getComponent(triangle, k), b = attribute.getComponent(triangle + 1, k), c = attribute.getComponent(triangle + 2, k);
        values.push(a + (b - a) * u / cells + (c - a) * v / cells);
      }
    }
    result.setAttribute(name, new THREE.Float32BufferAttribute(values, attribute.itemSize));
  }
  return result;
}

export function contourScene(parts: readonly THREE.Object3D[]): void {
  for (const part of parts) {
    part.updateMatrixWorld(true);
    part.traverse((object) => {
      if (object instanceof THREE.Mesh && !(object instanceof THREE.InstancedMesh) && object.geometry instanceof THREE.BufferGeometry) {
        contourGeometry(object.geometry, object.matrixWorld);
      }
    });
  }
}
