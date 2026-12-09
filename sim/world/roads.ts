import { clamp, mod } from '../math.ts';
import type { Track, TrackSample } from '../track.ts';

export type RoadKind = 'highway' | 'street' | 'canyon' | 'pier';

export type Point = readonly [number, number];

export interface RoadLayout {
  readonly id: string;
  readonly name: string;
  readonly kind: RoadKind;
  readonly closed: boolean;
  readonly halfWidth: number;
  readonly points: readonly Point[];
}

export interface Road {
  readonly id: string;
  readonly name: string;
  readonly kind: RoadKind;
  readonly closed: boolean;
  readonly halfWidth: number;
  readonly samples: readonly TrackSample[];
  readonly length: number;
  readonly spacing: number;
  readonly controlAt: readonly number[];
}

export const ROADS = {
  spacing: 1,
  denseSteps: 48,
  kerbWidth: 1.2,
  wallOffset: 9.6,
  cellMetres: 24,
} as const;

function controlPoint(points: readonly Point[], i: number, closed: boolean): Point {
  const index = closed ? mod(i, points.length) : clamp(i, 0, points.length - 1);
  const point = points[index];
  if (!point) throw new Error('road has no control points');
  return point;
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3);
}

const valueAt = (values: readonly number[], i: number): number => values[i] ?? 0;

export function buildRoad(layout: RoadLayout): Road {
  const { points, closed } = layout;
  if (points.length < 2) throw new Error(`road ${layout.id} needs two points`);
  const segments = closed ? points.length : points.length - 1;
  const xs: number[] = [], zs: number[] = [], controlDense: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a = controlPoint(points, i - 1, closed), b = controlPoint(points, i, closed), c = controlPoint(points, i + 1, closed), d = controlPoint(points, i + 2, closed);
    controlDense.push(xs.length);
    for (let k = 0; k < ROADS.denseSteps; k++) {
      const t = k / ROADS.denseSteps;
      xs.push(catmullRom(a[0], b[0], c[0], d[0], t));
      zs.push(catmullRom(a[1], b[1], c[1], d[1], t));
    }
  }
  if (closed) {
    const first = controlPoint(points, 0, true);
    xs.push(first[0]);
    zs.push(first[1]);
  } else {
    const last = controlPoint(points, points.length - 1, false);
    controlDense.push(xs.length);
    xs.push(last[0]);
    zs.push(last[1]);
  }
  const cumulative: number[] = [0];
  for (let i = 1; i < xs.length; i++) cumulative.push(valueAt(cumulative, i - 1) + Math.hypot(valueAt(xs, i) - valueAt(xs, i - 1), valueAt(zs, i) - valueAt(zs, i - 1)));
  const length = valueAt(cumulative, xs.length - 1);
  const intervals = Math.max(1, Math.round(length / ROADS.spacing));
  const spacing = length / intervals;
  const count = closed ? intervals : intervals + 1;
  const px: number[] = [], pz: number[] = [];
  let segment = 0;
  for (let i = 0; i < count; i++) {
    const s = i * spacing;
    while (segment < xs.length - 2 && valueAt(cumulative, segment + 1) < s) segment++;
    const span = valueAt(cumulative, segment + 1) - valueAt(cumulative, segment);
    const t = span > 0 ? clamp((s - valueAt(cumulative, segment)) / span, 0, 1) : 0;
    px.push(valueAt(xs, segment) + (valueAt(xs, segment + 1) - valueAt(xs, segment)) * t);
    pz.push(valueAt(zs, segment) + (valueAt(zs, segment + 1) - valueAt(zs, segment)) * t);
  }
  const neighbour = (i: number): number => (closed ? mod(i, count) : clamp(i, 0, count - 1));
  const tangents: { x: number; z: number }[] = [];
  for (let i = 0; i < count; i++) {
    const dx = valueAt(px, neighbour(i + 1)) - valueAt(px, neighbour(i - 1)), dz = valueAt(pz, neighbour(i + 1)) - valueAt(pz, neighbour(i - 1));
    const len = Math.hypot(dx, dz) || 1;
    tangents.push({ x: dx / len, z: dz / len });
  }
  const samples: TrackSample[] = [];
  for (let i = 0; i < count; i++) {
    const t = tangents[i], before = tangents[neighbour(i - 1)], after = tangents[neighbour(i + 1)];
    if (!t || !before || !after) throw new Error('road tangent missing');
    const curvature = (before.z * after.x - before.x * after.z) / (2 * spacing);
    samples.push({ x: valueAt(px, i), z: valueAt(pz, i), tx: t.x, tz: t.z, nx: t.z, nz: -t.x, s: i * spacing, curvature });
  }
  const controlAt = points.map((_, i) => {
    const dense = controlDense[i];
    return dense === undefined ? (closed ? 0 : length) : valueAt(cumulative, dense);
  });
  return { id: layout.id, name: layout.name, kind: layout.kind, closed, halfWidth: layout.halfWidth, samples, length, spacing, controlAt };
}

export function roadSample(road: Road, index: number): TrackSample {
  const count = road.samples.length;
  const sample = road.samples[road.closed ? mod(index, count) : clamp(index, 0, count - 1)];
  if (!sample) throw new Error(`road ${road.id} has no samples`);
  return sample;
}

export function roadIndexAt(road: Road, s: number): number {
  const index = Math.round(s / road.spacing);
  return road.closed ? mod(index, road.samples.length) : clamp(index, 0, road.samples.length - 1);
}

export interface RoadPoint {
  readonly x: number;
  readonly z: number;
  readonly tx: number;
  readonly tz: number;
  readonly nx: number;
  readonly nz: number;
}

export function roadPointAt(road: Road, s: number): RoadPoint {
  const clamped = road.closed ? mod(s, road.length) : clamp(s, 0, road.length);
  const scaled = clamped / road.spacing;
  const i0 = Math.floor(scaled);
  const t = scaled - i0;
  const a = roadSample(road, i0);
  const b = roadSample(road, i0 + 1);
  const tx = a.tx + (b.tx - a.tx) * t;
  const tz = a.tz + (b.tz - a.tz) * t;
  const len = Math.hypot(tx, tz) || 1;
  const ux = tx / len, uz = tz / len;
  return {
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
    tx: ux,
    tz: uz,
    nx: uz,
    nz: -ux,
  };
}

export function roadAsTrack(road: Road): Track {
  if (!road.closed) throw new Error(`road ${road.id} is not a loop`);
  return { samples: road.samples, length: road.length, spacing: road.spacing, halfWidth: road.halfWidth, kerbWidth: ROADS.kerbWidth, wallOffset: ROADS.wallOffset };
}

export interface RoadHit {
  readonly road: Road;
  readonly index: number;
  readonly distance: number;
  readonly lateral: number;
}

export interface RoadIndex {
  readonly roads: readonly Road[];
  readonly cells: ReadonlyMap<number, readonly (readonly [number, number])[]>;
}

const cellKey = (cx: number, cz: number): number => (cx + 4096) * 8192 + (cz + 4096);

export function indexRoads(roads: readonly Road[]): RoadIndex {
  const cells = new Map<number, [number, number][]>();
  roads.forEach((road, r) => {
    road.samples.forEach((sample, i) => {
      const key = cellKey(Math.floor(sample.x / ROADS.cellMetres), Math.floor(sample.z / ROADS.cellMetres));
      const list = cells.get(key) ?? [];
      list.push([r, i]);
      cells.set(key, list);
    });
  });
  return { roads, cells };
}

export function nearestRoad(index: RoadIndex, x: number, z: number, reach: number): RoadHit | null {
  const cx = Math.floor(x / ROADS.cellMetres), cz = Math.floor(z / ROADS.cellMetres);
  const rings = Math.ceil(reach / ROADS.cellMetres);
  let best: { road: Road; index: number; d2: number } | null = null;
  for (let dx = -rings; dx <= rings; dx++) {
    for (let dz = -rings; dz <= rings; dz++) {
      const list = index.cells.get(cellKey(cx + dx, cz + dz));
      if (!list) continue;
      for (const [r, i] of list) {
        const road = index.roads[r];
        const sample = road?.samples[i];
        if (!road || !sample) continue;
        const d2 = (sample.x - x) ** 2 + (sample.z - z) ** 2;
        if (d2 > reach * reach) continue;
        if (!best || d2 < best.d2 - 1e-9 || (Math.abs(d2 - best.d2) <= 1e-9 && road.halfWidth > best.road.halfWidth)) best = { road, index: i, d2 };
      }
    }
  }
  if (!best) return null;
  const sample = roadSample(best.road, best.index);
  return { road: best.road, index: best.index, distance: Math.sqrt(best.d2), lateral: (x - sample.x) * sample.nx + (z - sample.z) * sample.nz };
}

export function onAnyRoad(index: RoadIndex, x: number, z: number, margin = 0): Road | null {
  const cx = Math.floor(x / ROADS.cellMetres), cz = Math.floor(z / ROADS.cellMetres);
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const list = index.cells.get(cellKey(cx + dx, cz + dz));
      if (!list) continue;
      for (const [r, i] of list) {
        const road = index.roads[r];
        const sample = road?.samples[i];
        if (!road || !sample) continue;
        const reach = road.halfWidth + ROADS.kerbWidth + margin;
        if ((sample.x - x) ** 2 + (sample.z - z) ** 2 <= reach * reach) return road;
      }
    }
  }
  return null;
}
