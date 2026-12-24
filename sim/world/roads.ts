import { clamp, mod } from '../math.ts';
import type { Track, TrackSample } from '../track.ts';

export type RoadKind = 'highway' | 'street' | 'canyon' | 'pier';

export type Point = readonly [number, number];

export interface RoadLayout {
  readonly id: string;
  readonly name: string;
  readonly kind: RoadKind;
  readonly residential?: true;
  readonly closed: boolean;
  readonly halfWidth: number;
  readonly points: readonly Point[];
}

export interface Road {
  readonly id: string;
  readonly name: string;
  readonly kind: RoadKind;
  readonly residential: boolean;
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
  tieMetres2: 1e-9,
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
  return { id: layout.id, name: layout.name, kind: layout.kind, residential: layout.residential === true, closed, halfWidth: layout.halfWidth, samples, length, spacing, controlAt };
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

export const cellKey = (cx: number, cz: number): number => (cx + 4096) * 8192 + (cz + 4096);

interface PackedRoadCell {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly maxReach: number;
  readonly xs: Float64Array;
  readonly zs: Float64Array;
  readonly roads: readonly Road[];
  readonly indices: Uint32Array;
  readonly reaches: Float64Array;
}

interface PackedRoadGrid {
  readonly cells: ReadonlyMap<number, PackedRoadCell>;
  readonly maxReach: number;
}

const packedGrids = new WeakMap<RoadIndex, PackedRoadGrid>();

function packRoadIndex(index: RoadIndex): PackedRoadGrid {
  const existing = packedGrids.get(index);
  if (existing) return existing;
  const cells = new Map<number, PackedRoadCell>();
  let globalMaxReach = 0;
  for (const [key, list] of index.cells) {
    let valid = 0;
    for (let k = 0; k < list.length; k++) {
      const pair = list[k];
      if (!pair) continue;
      const road = index.roads[pair[0]];
      if (road?.samples[pair[1]]) valid++;
    }
    if (valid === 0) continue;
    const xs = new Float64Array(valid);
    const zs = new Float64Array(valid);
    const roads: Road[] = [];
    const indices = new Uint32Array(valid);
    const reaches = new Float64Array(valid);
    let minX = Number.POSITIVE_INFINITY, maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY, maxZ = Number.NEGATIVE_INFINITY;
    let maxReach = 0;
    let n = 0;
    for (let k = 0; k < list.length; k++) {
      const pair = list[k];
      if (!pair) continue;
      const road = index.roads[pair[0]];
      const sample = road?.samples[pair[1]];
      if (!road || !sample) continue;
      xs[n] = sample.x;
      zs[n] = sample.z;
      roads.push(road);
      indices[n] = pair[1];
      const r = road.halfWidth + ROADS.kerbWidth;
      reaches[n] = r;
      if (sample.x < minX) minX = sample.x;
      if (sample.x > maxX) maxX = sample.x;
      if (sample.z < minZ) minZ = sample.z;
      if (sample.z > maxZ) maxZ = sample.z;
      if (r > maxReach) maxReach = r;
      n++;
    }
    if (maxReach > globalMaxReach) globalMaxReach = maxReach;
    cells.set(key, { minX, maxX, minZ, maxZ, maxReach, xs, zs, roads, indices, reaches });
  }
  const grid: PackedRoadGrid = { cells, maxReach: globalMaxReach };
  packedGrids.set(index, grid);
  return grid;
}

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
  const index: RoadIndex = { roads, cells };
  packRoadIndex(index);
  return index;
}

export function nearestRoad(index: RoadIndex, x: number, z: number, reach: number): RoadHit | null {
  const grid = packRoadIndex(index);
  const cellSize = ROADS.cellMetres;
  const cx = Math.floor(x / cellSize), cz = Math.floor(z / cellSize);
  const rings = Math.ceil(reach / cellSize);
  const reach2 = reach * reach;
  let bestRoad: Road | null = null;
  let bestIndex = 0;
  let bestD2 = Number.POSITIVE_INFINITY;
  let bestCellX = 0;
  let bestCellZ = 0;
  let limitD2 = reach2;

  const scanCell = (cellX: number, cellZ: number, gdx: number, gdz: number): void => {
    if (gdx * gdx + gdz * gdz > limitD2) return;
    const cell = grid.cells.get(cellKey(cellX, cellZ));
    if (!cell) return;
    const cdx = x < cell.minX ? cell.minX - x : x > cell.maxX ? x - cell.maxX : 0;
    const cdz = z < cell.minZ ? cell.minZ - z : z > cell.maxZ ? z - cell.maxZ : 0;
    if (cdx * cdx + cdz * cdz > limitD2) return;
    const { xs, zs, roads, indices } = cell;
    for (let k = 0; k < xs.length; k++) {
      const sdx = (xs[k] ?? 0) - x;
      const sdz = (zs[k] ?? 0) - z;
      const d2 = sdx * sdx + sdz * sdz;
      if (d2 > reach2) continue;
      const road = roads[k];
      if (!road) continue;
      const tied = bestRoad !== null && Math.abs(d2 - bestD2) <= ROADS.tieMetres2;
      const earlierCell = cellX < bestCellX || (cellX === bestCellX && cellZ < bestCellZ);
      if (!bestRoad || (tied ? road.halfWidth > bestRoad.halfWidth || (road.halfWidth === bestRoad.halfWidth && earlierCell) : d2 < bestD2)) {
        bestRoad = road;
        bestCellX = cellX;
        bestCellZ = cellZ;
        bestIndex = indices[k] ?? 0;
        bestD2 = d2;
        const nextLimit = d2 + ROADS.tieMetres2;
        if (nextLimit < limitD2) limitD2 = nextLimit;
      }
    }
  };

  scanCell(cx, cz, 0, 0);
  for (let ring = 1; ring <= rings; ring++) {
    for (let dx = -ring; dx <= ring; dx++) {
      const cellX = cx + dx;
      const gdx = dx < 0 ? x - (cellX + 1) * cellSize : dx > 0 ? cellX * cellSize - x : 0;
      const stepZ = Math.abs(dx) === ring ? 1 : ring * 2;
      for (let dz = -ring; dz <= ring; dz += stepZ) {
        const cellZ = cz + dz;
        const gdz = dz < 0 ? z - (cellZ + 1) * cellSize : dz > 0 ? cellZ * cellSize - z : 0;
        scanCell(cellX, cellZ, gdx, gdz);
      }
    }
  }
  if (!bestRoad) return null;
  const sample = roadSample(bestRoad, bestIndex);
  return { road: bestRoad, index: bestIndex, distance: Math.sqrt(bestD2), lateral: (x - sample.x) * sample.nx + (z - sample.z) * sample.nz };
}

function checkRoadCell(cell: PackedRoadCell, x: number, z: number, margin: number): Road | null {
  const maxR = cell.maxReach + margin;
  if (maxR >= 0) {
    const cdx = x < cell.minX ? cell.minX - x : x > cell.maxX ? x - cell.maxX : 0;
    const cdz = z < cell.minZ ? cell.minZ - z : z > cell.maxZ ? z - cell.maxZ : 0;
    if (cdx * cdx + cdz * cdz > maxR * maxR) return null;
  }
  const { xs, zs, roads, reaches } = cell;
  for (let k = 0; k < xs.length; k++) {
    const sdx = (xs[k] ?? 0) - x;
    const sdz = (zs[k] ?? 0) - z;
    const r = (reaches[k] ?? 0) + margin;
    if (sdx * sdx + sdz * sdz <= r * r) return roads[k] ?? null;
  }
  return null;
}

export function onAnyRoad(index: RoadIndex, x: number, z: number, margin = 0): Road | null {
  const grid = packRoadIndex(index);
  const cellSize = ROADS.cellMetres;
  const cx = Math.floor(x / cellSize), cz = Math.floor(z / cellSize);
  const globalR = grid.maxReach + margin;
  const pruneGlobal = globalR >= 0;
  const globalR2 = globalR * globalR, rings = Math.max(1, Math.ceil(globalR / cellSize));
  for (let dx = -rings; dx <= rings; dx++) {
    const cellX = cx + dx;
    const gdx = dx < 0 ? x - (cellX + 1) * cellSize : dx > 0 ? cellX * cellSize - x : 0;
    const gdx2 = gdx * gdx;
    if (pruneGlobal && gdx2 > globalR2) continue;
    for (let dz = -rings; dz <= rings; dz++) {
      const cellZ = cz + dz;
      const gdz = dz < 0 ? z - (cellZ + 1) * cellSize : dz > 0 ? cellZ * cellSize - z : 0;
      if (pruneGlobal && gdx2 + gdz * gdz > globalR2) continue;
      const cell = grid.cells.get(cellKey(cellX, cellZ));
      if (!cell) continue;
      const hit = checkRoadCell(cell, x, z, margin);
      if (hit) return hit;
    }
  }
  return null;
}
