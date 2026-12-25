import * as THREE from 'three';

export const CARVE = { minArea: 1e-9 } as const;

type Corner = readonly number[];
type Polygon = readonly Corner[];

const AXES = [0, 1, 2] as const;

function half(polygon: Polygon, axis: number, limit: number, sign: 1 | -1): Corner[] {
  const side = (corner: Corner): number => sign * ((corner[axis] ?? 0) - limit);
  return polygon.flatMap((corner, i): Corner[] => {
    const next = polygon[(i + 1) % polygon.length] ?? corner, here = side(corner), there = side(next);
    const kept: Corner[] = here >= 0 ? [corner] : [];
    if ((here > 0 && there < 0) || (here < 0 && there > 0)) {
      const share = here / (here - there);
      kept.push(corner.map((value, k) => value + ((next[k] ?? value) - value) * share));
    }
    return kept;
  });
}

function areaOf(polygon: Polygon): number {
  const [first, ...rest] = polygon;
  if (!first) return 0;
  const sum = [0, 0, 0];
  rest.slice(1).forEach((corner, i) => {
    const before = rest[i] ?? first;
    const a = AXES.map((k) => (before[k] ?? 0) - (first[k] ?? 0)), b = AXES.map((k) => (corner[k] ?? 0) - (first[k] ?? 0));
    for (const k of AXES) {
      const m = (k + 1) % 3, n = (k + 2) % 3;
      sum[k] = (sum[k] ?? 0) + (a[m] ?? 0) * (b[n] ?? 0) - (a[n] ?? 0) * (b[m] ?? 0);
    }
  });
  return Math.hypot(...sum) / 2;
}

function outside(polygon: Polygon, box: THREE.Box3): Polygon[] {
  const low = box.min.toArray(), high = box.max.toArray();
  const apart = AXES.some((axis) => {
    const spread = polygon.map((corner) => corner[axis] ?? 0);
    return Math.max(...spread) <= (low[axis] ?? 0) || Math.min(...spread) >= (high[axis] ?? 0);
  });
  if (apart) return [polygon];
  const pieces: Polygon[] = [];
  let rest: Polygon = polygon;
  for (const axis of AXES) for (const [limit, inward] of [[low[axis] ?? 0, 1], [high[axis] ?? 0, -1]] as const) {
    const cut = half(rest, axis, limit, inward === 1 ? -1 : 1);
    if (areaOf(cut) > CARVE.minArea) pieces.push(cut);
    rest = half(rest, axis, limit, inward);
    if (areaOf(rest) <= CARVE.minArea) return [polygon];
  }
  return pieces;
}

export function carveBoxes(source: THREE.BufferGeometry, boxes: readonly THREE.Box3[]): THREE.BufferGeometry {
  const names = ['position', ...Object.keys(source.attributes).filter((name) => name !== 'position')];
  const attributes = names.map((name) => source.getAttribute(name));
  const index = source.getIndex(), count = index?.count ?? source.getAttribute('position').count;
  const corner = (i: number): number[] => {
    const at = index ? index.getX(i) : i;
    return attributes.flatMap((attribute) => Array.from({ length: attribute.itemSize }, (_, k) => attribute.getComponent(at, k)));
  };
  const values = attributes.map((): number[] => []);
  for (let i = 0; i < count; i += 3) {
    let polygons: Polygon[] = [[corner(i), corner(i + 1), corner(i + 2)]];
    for (const box of boxes) polygons = polygons.flatMap((polygon) => outside(polygon, box));
    for (const polygon of polygons) for (let k = 2; k < polygon.length; k++) for (const from of [polygon[0], polygon[k - 1], polygon[k]]) {
      let at = 0;
      attributes.forEach((attribute, slot) => {
        for (let part = 0; part < attribute.itemSize; part++) values[slot]?.push(from?.[at++] ?? 0);
      });
    }
  }
  const carved = new THREE.BufferGeometry();
  attributes.forEach((attribute, slot) => carved.setAttribute(names[slot] ?? '', new THREE.Float32BufferAttribute(values[slot] ?? [], attribute.itemSize)));
  carved.computeBoundingBox();
  carved.computeBoundingSphere();
  return carved;
}
