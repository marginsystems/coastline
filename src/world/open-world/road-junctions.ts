import { roadPointAt, roadSample, type Road, type RoadKind } from '../../../sim/world/roads.ts';

export const ROAD_JUNCTIONS = {
  rank: { highway: 3, street: 2, canyon: 1, pier: 0 },
  cellMetres: 8,
  bisectSteps: 40,
  probeStep: 0.25,
  probesAcross: 4,
  capLaneMetres: 1,
  capTolerance: 0.001,
  endMetres: 2,
  sliceMs: 8,
} as const satisfies { rank: Record<RoadKind, number>; cellMetres: number; bisectSteps: number; probeStep: number; probesAcross: number; capLaneMetres: number; capTolerance: number; endMetres: number; sliceMs: number };

export interface RibbonPoint {
  readonly s: number;
  readonly x: number;
  readonly z: number;
}

export interface RibbonRun {
  readonly aLateral: number;
  readonly bLateral: number;
  readonly a: readonly RibbonPoint[];
  readonly b: readonly RibbonPoint[];
}

export interface TrimmedRibbon {
  readonly road: Road;
  readonly runs: readonly RibbonRun[];
  readonly exact: boolean;
}

interface IndexedQuad {
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
  readonly cx: number;
  readonly cz: number;
  readonly dx: number;
  readonly dz: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly roadIndex: number;
}

export interface RibbonCover {
  contains(x: number, z: number): boolean;
  mayOverlap?(minX: number, maxX: number, minZ: number, maxZ: number): boolean;
}

const CELL_OFFSET = 32768;
const CELL_STRIDE = 65536;
const cellKey = (cx: number, cz: number): number => (cx + CELL_OFFSET) * CELL_STRIDE + (cz + CELL_OFFSET);

const stations = (road: Road): number => road.samples.length + (road.closed ? 1 : 0);

function edgePoint(road: Road, i: number, lateral: number): RibbonPoint {
  const sample = roadSample(road, i);
  return { s: i * road.spacing, x: sample.x + sample.nx * lateral, z: sample.z + sample.nz * lateral };
}

const side = (ax: number, az: number, bx: number, bz: number, x: number, z: number): number => (bx - ax) * (z - az) - (bz - az) * (x - ax);

function inTriangle(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, x: number, z: number): boolean {
  const d1 = side(ax, az, bx, bz, x, z), d2 = side(bx, bz, cx, cz, x, z), d3 = side(cx, cz, ax, az, x, z);
  const negative = d1 < 0 || d2 < 0 || d3 < 0, positive = d1 > 0 || d2 > 0 || d3 > 0;
  return !(negative && positive);
}

const inQuad = (q: IndexedQuad, x: number, z: number): boolean =>
  x >= q.minX && x <= q.maxX && z >= q.minZ && z <= q.maxZ
  && (inTriangle(q.ax, q.az, q.bx, q.bz, q.dx, q.dz, x, z) || inTriangle(q.ax, q.az, q.dx, q.dz, q.cx, q.cz, x, z));

function addRoadToCells(cells: Map<number, IndexedQuad[]>, road: Road, roadIndex: number, vergeWidth: number): void {
  const cell = ROAD_JUNCTIONS.cellMetres;
  const count = stations(road);
  const reach = road.halfWidth + vergeWidth;
  for (let i = 0; i + 1 < count; i++) {
    const a = edgePoint(road, i, -reach), b = edgePoint(road, i, reach);
    const c = edgePoint(road, i + 1, -reach), d = edgePoint(road, i + 1, reach);
    const minX = Math.min(a.x, b.x, c.x, d.x);
    const maxX = Math.max(a.x, b.x, c.x, d.x);
    const minZ = Math.min(a.z, b.z, c.z, d.z);
    const maxZ = Math.max(a.z, b.z, c.z, d.z);
    const quad: IndexedQuad = { ax: a.x, az: a.z, bx: b.x, bz: b.z, cx: c.x, cz: c.z, dx: d.x, dz: d.z, minX, maxX, minZ, maxZ, roadIndex };
    const minCx = Math.floor(minX / cell);
    const maxCx = Math.floor(maxX / cell);
    const minCz = Math.floor(minZ / cell);
    const maxCz = Math.floor(maxZ / cell);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const key = cellKey(cx, cz);
        const list = cells.get(key);
        if (list) list.push(quad);
        else cells.set(key, [quad]);
      }
    }
  }
}

function coverFromCells(cells: Map<number, IndexedQuad[]>, excludeRoadIndex = -1): RibbonCover {
  const cell = ROAD_JUNCTIONS.cellMetres;
  return {
    contains(x, z) {
      const list = cells.get(cellKey(Math.floor(x / cell), Math.floor(z / cell)));
      if (!list) return false;
      for (let i = 0; i < list.length; i++) {
        const quad = list[i];
        if (!quad || quad.roadIndex === excludeRoadIndex) continue;
        if (inQuad(quad, x, z)) return true;
      }
      return false;
    },
    mayOverlap(minX, maxX, minZ, maxZ) {
      const minCx = Math.floor(minX / cell);
      const maxCx = Math.floor(maxX / cell);
      const minCz = Math.floor(minZ / cell);
      const maxCz = Math.floor(maxZ / cell);
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cz = minCz; cz <= maxCz; cz++) {
          const list = cells.get(cellKey(cx, cz));
          if (!list) continue;
          for (let i = 0; i < list.length; i++) {
            const quad = list[i];
            if (!quad || quad.roadIndex === excludeRoadIndex) continue;
            if (quad.maxX >= minX && quad.minX <= maxX && quad.maxZ >= minZ && quad.minZ <= maxZ) return true;
          }
        }
      }
      return false;
    },
  };
}

export function ribbonCover(roads: readonly Road[], verge: (road: Road) => number = () => 0): RibbonCover {
  const cells = new Map<number, IndexedQuad[]>();
  for (let i = 0; i < roads.length; i++) {
    const road = roads[i];
    if (road) addRoadToCells(cells, road, i, verge(road));
  }
  return coverFromCells(cells);
}

function endsOn(road: Road, other: Road): boolean {
  if (road.closed) return false;
  const inner = other.closed ? other.samples : other.samples.slice(Math.ceil(road.halfWidth), -Math.ceil(road.halfWidth));
  return [roadSample(road, 0), roadSample(road, road.samples.length - 1)].some((end) =>
    inner.some((sample) => Math.hypot(sample.x - end.x, sample.z - end.z) < ROAD_JUNCTIONS.endMetres));
}

export function junctionOrder(roads: readonly Road[]): Road[] {
  const ranked = roads.map((road, index) => ({ road, index }))
    .sort((a, b) => ROAD_JUNCTIONS.rank[b.road.kind] - ROAD_JUNCTIONS.rank[a.road.kind] || a.index - b.index)
    .map(({ road }) => road);
  const order = new Set<Road>(), open = new Set<Road>();
  const place = (road: Road): void => {
    if (order.has(road) || open.has(road)) return;
    open.add(road);
    for (const through of ranked) if (through !== road && endsOn(road, through)) place(through);
    order.add(road);
  };
  ranked.forEach(place);
  return [...order];
}

function boundary(from: RibbonPoint, to: RibbonPoint, cover: RibbonCover, fromInside: boolean): RibbonPoint {
  let low = 0, high = 1;
  for (let step = 0; step < ROAD_JUNCTIONS.bisectSteps; step++) {
    const mid = (low + high) / 2;
    const inside = cover.contains(from.x + (to.x - from.x) * mid, from.z + (to.z - from.z) * mid);
    if (inside === fromInside) low = mid;
    else high = mid;
  }
  const t = (low + high) / 2;
  return { s: from.s + (to.s - from.s) * t, x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t };
}

function openSpans(road: Road, lateral: number, cover: RibbonCover): RibbonPoint[][] {
  const spans: RibbonPoint[][] = [];
  let current: RibbonPoint[] | null = null;
  let previous: RibbonPoint | null = null, previousInside = false;
  const count = stations(road);
  for (let i = 0; i < count; i++) {
    const point = edgePoint(road, i, lateral);
    const inside = cover.contains(point.x, point.z);
    if (previous && inside !== previousInside) {
      const edge = boundary(previous, point, cover, previousInside);
      if (current) {
        current.push(edge);
        spans.push(current);
        current = null;
      } else current = [edge];
    }
    if (!inside) {
      current ??= [];
      current.push(point);
    }
    previous = point;
    previousInside = inside;
  }
  if (current) spans.push(current);
  return spans.filter((span) => span.length >= 2);
}

function lanePoint(road: Road, lateral: number, s: number): RibbonPoint {
  const scaled = Math.min(Math.max(s / road.spacing, 0), stations(road) - 1);
  const i = Math.min(Math.floor(scaled), stations(road) - 2), t = scaled - i;
  const from = edgePoint(road, i, lateral), to = edgePoint(road, i + 1, lateral);
  return { s, x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t };
}

function laneChain(road: Road, lateral: number, from: RibbonPoint, to: RibbonPoint): RibbonPoint[] {
  const chain = [from];
  for (let i = Math.floor(from.s / road.spacing) + 1; i * road.spacing < to.s; i++) {
    if (i * road.spacing > from.s) chain.push(edgePoint(road, i, lateral));
  }
  chain.push(to);
  return chain;
}

function strip(aLateral: number, bLateral: number, a: readonly RibbonPoint[], b: readonly RibbonPoint[]): RibbonRun {
  return { aLateral, bLateral, a, b };
}

function quadRuns(road: Road, cover: RibbonCover): RibbonRun[] {
  const runs: RibbonRun[] = [];
  const hw = road.halfWidth;
  let a: RibbonPoint[] = [], b: RibbonPoint[] = [];
  const flush = (): void => {
    if (a.length >= 2) runs.push(strip(-hw, hw, a, b));
    a = [];
    b = [];
  };
  const count = stations(road);
  for (let i = 0; i + 1 < count; i++) {
    const corners = [edgePoint(road, i, -hw), edgePoint(road, i, hw), edgePoint(road, i + 1, -hw), edgePoint(road, i + 1, hw)];
    if (corners.some((point) => cover.contains(point.x, point.z))) {
      flush();
      continue;
    }
    if (a.length === 0) {
      a.push(edgePoint(road, i, -hw));
      b.push(edgePoint(road, i, hw));
    }
    a.push(edgePoint(road, i + 1, -hw));
    b.push(edgePoint(road, i + 1, hw));
  }
  flush();
  return runs;
}

function capStrips(road: Road, laterals: readonly number[], ends: readonly RibbonPoint[], level: number, start: boolean): RibbonRun[] {
  const spread = Math.max(...ends.map((end) => Math.abs(end.s - level)));
  if (spread <= ROAD_JUNCTIONS.capTolerance) return [];
  const strips: RibbonRun[] = [];
  for (let k = 0; k + 1 < laterals.length; k++) {
    const left = laterals[k], right = laterals[k + 1], leftEnd = ends[k], rightEnd = ends[k + 1];
    if (left === undefined || right === undefined || !leftEnd || !rightEnd) continue;
    const chain = (lateral: number, end: RibbonPoint): RibbonPoint[] => start
      ? laneChain(road, lateral, end, lanePoint(road, lateral, level))
      : laneChain(road, lateral, lanePoint(road, lateral, level), end);
    strips.push(strip(left, right, chain(left, leftEnd), chain(right, rightEnd)));
  }
  return strips;
}

function laneRuns(road: Road, laterals: readonly number[], spans: readonly (readonly RibbonPoint[])[]): RibbonRun[] {
  const starts = spans.map((span) => span[0] ?? lanePoint(road, 0, 0));
  const ends = spans.map((span) => span[span.length - 1] ?? lanePoint(road, 0, road.length));
  const from = Math.max(...starts.map((point) => point.s)), to = Math.min(...ends.map((point) => point.s));
  const hw = road.halfWidth;
  if (from >= to) {
    return laterals.slice(0, -1).flatMap((left, k) => {
      const right = laterals[k + 1], leftSpan = spans[k], rightSpan = spans[k + 1];
      return right === undefined || !leftSpan || !rightSpan ? [] : [strip(left, right, leftSpan, rightSpan)];
    });
  }
  return [
    ...capStrips(road, laterals, starts, from, true),
    strip(-hw, hw, laneChain(road, -hw, lanePoint(road, -hw, from), lanePoint(road, -hw, to)), laneChain(road, hw, lanePoint(road, hw, from), lanePoint(road, hw, to))),
    ...capStrips(road, laterals, ends, to, false),
  ];
}

export function trimRibbon(road: Road, cover: RibbonCover | null): TrimmedRibbon {
  const hw = road.halfWidth;
  if (!cover) {
    const count = stations(road);
    const edge = (lateral: number): RibbonPoint[] => Array.from({ length: count }, (_, i) => edgePoint(road, i, lateral));
    return { road, runs: [strip(-hw, hw, edge(-hw), edge(hw))], exact: true };
  }
  const lanes = Math.max(1, Math.ceil(2 * hw / ROAD_JUNCTIONS.capLaneMetres));
  const laterals = Array.from({ length: lanes + 1 }, (_, k) => -hw + 2 * hw * k / lanes);
  const spans = laterals.map((lateral) => openSpans(road, lateral, cover));
  const count = spans[0]?.length ?? 0;
  const paired = spans.every((list) => list.length === count) && Array.from({ length: count }, (_, r) => spans.every((list, k) => {
    const span = list[r], next = spans[k + 1]?.[r];
    if (!span || !next) return !!span;
    const first = span[0], last = span[span.length - 1], nextFirst = next[0], nextLast = next[next.length - 1];
    return !!first && !!last && !!nextFirst && !!nextLast && first.s < nextLast.s && nextFirst.s < last.s;
  })).every(Boolean);
  if (!paired) return { road, runs: quadRuns(road, cover), exact: false };
  const runs = Array.from({ length: count }, (_, r) => laneRuns(road, laterals, spans.map((list) => list[r] ?? []))).flat();
  return { road, runs, exact: true };
}

export function trimJunctions(roads: readonly Road[]): TrimmedRibbon[] {
  const order = junctionOrder(roads);
  const trimmed = new Map<Road, TrimmedRibbon>();
  const cells = new Map<number, IndexedQuad[]>();
  const cover = coverFromCells(cells);
  order.forEach((road, rank) => {
    trimmed.set(road, trimRibbon(road, rank > 0 ? cover : null));
    addRoadToCells(cells, road, rank, 0);
  });
  return roads.map((road) => trimmed.get(road) ?? trimRibbon(road, null));
}

export async function trimJunctionsAsync(roads: readonly Road[], yieldStep: () => Promise<void>): Promise<TrimmedRibbon[]> {
  const order = junctionOrder(roads);
  const trimmed = new Map<Road, TrimmedRibbon>();
  const cells = new Map<number, IndexedQuad[]>();
  const cover = coverFromCells(cells);
  let sliceEnd = performance.now() + ROAD_JUNCTIONS.sliceMs;
  for (let rank = 0; rank < order.length; rank++) {
    const road = order[rank];
    if (!road) continue;
    trimmed.set(road, trimRibbon(road, rank > 0 ? cover : null));
    addRoadToCells(cells, road, rank, 0);
    if (performance.now() >= sliceEnd && rank + 1 < order.length) {
      await yieldStep();
      sliceEnd = performance.now() + ROAD_JUNCTIONS.sliceMs;
    }
  }
  return roads.map((road) => trimmed.get(road) ?? trimRibbon(road, null));
}

export function zipRun(run: RibbonRun): [RibbonPoint, RibbonPoint, RibbonPoint][] {
  const triangles: [RibbonPoint, RibbonPoint, RibbonPoint][] = [];
  const { a, b } = run;
  let i = 0, j = 0;
  while (i < a.length - 1 || j < b.length - 1) {
    const pa = a[i], pb = b[j];
    if (!pa || !pb) break;
    const nextA = a[i + 1], nextB = b[j + 1];
    const advanceA = !!nextA && (!nextB || nextA.s <= nextB.s);
    const p = pa, q = advanceA ? nextA : pb, r = advanceA ? pb : nextB;
    if (!q || !r) break;
    const up = (q.z - p.z) * (r.x - p.x) - (q.x - p.x) * (r.z - p.z);
    triangles.push(up >= 0 ? [p, q, r] : [p, r, q]);
    if (advanceA) i++;
    else j++;
  }
  return triangles;
}

export type CoveredGap = readonly [at: number, halfWidth: number];

export function coveredGaps(road: Road, cover: RibbonCover, lateralFrom: number, lateralTo: number): CoveredGap[] {
  const { probeStep, probesAcross } = ROAD_JUNCTIONS;
  const gaps: CoveredGap[] = [];
  let start: number | null = null;
  const close = (end: number): void => {
    if (start === null) return;
    gaps.push([(start + end) / 2, (end - start) / 2 + road.spacing / 2 + probeStep]);
    start = null;
  };
  const maxStep = Math.floor(road.length / probeStep);
  const mayOverlap = cover.mayOverlap;
  if (!mayOverlap) {
    for (let step = 0; step <= maxStep; step++) {
      const s = step * probeStep;
      const point = roadPointAt(road, s);
      let blocked = false;
      for (let k = 0; k <= probesAcross && !blocked; k++) {
        const lateral = lateralFrom + (lateralTo - lateralFrom) * k / probesAcross;
        blocked = cover.contains(point.x + point.nx * lateral, point.z + point.nz * lateral);
      }
      if (blocked) start ??= s;
      else close(s);
    }
    close(road.length);
    return gaps;
  }
  const count = stations(road);
  let stepIndex = 0;
  for (let i = 0; i + 1 < count && stepIndex <= maxStep; i++) {
    const segEndS = Math.min(road.length, (i + 1) * road.spacing);
    const segMaxStep = i + 2 === count ? maxStep : Math.min(maxStep, Math.floor(segEndS / probeStep));
    if (stepIndex > segMaxStep) continue;
    const s0 = roadSample(road, i);
    const s1 = roadSample(road, i + 1);
    const ax = s0.x + s0.nx * lateralFrom, az = s0.z + s0.nz * lateralFrom;
    const bx = s0.x + s0.nx * lateralTo, bz = s0.z + s0.nz * lateralTo;
    const cx = s1.x + s1.nx * lateralFrom, cz = s1.z + s1.nz * lateralFrom;
    const dx = s1.x + s1.nx * lateralTo, dz = s1.z + s1.nz * lateralTo;
    const minX = Math.min(ax, bx, cx, dx) - 1;
    const maxX = Math.max(ax, bx, cx, dx) + 1;
    const minZ = Math.min(az, bz, cz, dz) - 1;
    const maxZ = Math.max(az, bz, cz, dz) + 1;
    if (!mayOverlap(minX, maxX, minZ, maxZ)) {
      if (start !== null) close(stepIndex * probeStep);
      stepIndex = segMaxStep + 1;
      continue;
    }
    for (; stepIndex <= segMaxStep; stepIndex++) {
      const s = stepIndex * probeStep;
      const point = roadPointAt(road, s);
      let blocked = false;
      for (let k = 0; k <= probesAcross && !blocked; k++) {
        const lateral = lateralFrom + (lateralTo - lateralFrom) * k / probesAcross;
        blocked = cover.contains(point.x + point.nx * lateral, point.z + point.nz * lateral);
      }
      if (blocked) start ??= s;
      else close(s);
    }
  }
  close(road.length);
  return gaps;
}

interface SharedRoadGrid {
  readonly cells: Map<number, IndexedQuad[]>;
  readonly indexByRoad: Map<Road, number>;
  readonly views: Map<Road, RibbonCover>;
}

const othersGrids = new WeakMap<readonly Road[], Map<string, SharedRoadGrid>>();

export function otherRoadsCover(roads: readonly Road[], road: Road, verge: { readonly key: string; readonly width: (road: Road) => number } = { key: 'ribbon', width: () => 0 }): RibbonCover {
  let grids = othersGrids.get(roads);
  if (!grids) {
    grids = new Map<string, SharedRoadGrid>();
    othersGrids.set(roads, grids);
  }
  let shared = grids.get(verge.key);
  if (!shared) {
    const cells = new Map<number, IndexedQuad[]>();
    const indexByRoad = new Map<Road, number>();
    for (let i = 0; i < roads.length; i++) {
      const candidate = roads[i];
      if (!candidate) continue;
      indexByRoad.set(candidate, i);
      addRoadToCells(cells, candidate, i, verge.width(candidate));
    }
    shared = { cells, indexByRoad, views: new Map<Road, RibbonCover>() };
    grids.set(verge.key, shared);
  }
  const known = shared.views.get(road);
  if (known) return known;
  const view = coverFromCells(shared.cells, shared.indexByRoad.get(road) ?? -1);
  shared.views.set(road, view);
  return view;
}
