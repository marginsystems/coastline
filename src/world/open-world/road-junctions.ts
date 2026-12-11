import { roadPointAt, roadSample, type Road, type RoadKind } from '../../../sim/world/roads.ts';

export const ROAD_JUNCTIONS = {
  rank: { highway: 3, street: 2, canyon: 1, pier: 0 },
  cellMetres: 8,
  bisectSteps: 40,
  probeStep: 0.25,
  probesAcross: 4,
  capLaneMetres: 1,
  capTolerance: 0.001,
} as const satisfies { rank: Record<RoadKind, number>; cellMetres: number; bisectSteps: number; probeStep: number; probesAcross: number; capLaneMetres: number; capTolerance: number };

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

type Quad = readonly [number, number, number, number, number, number, number, number];

export interface RibbonCover {
  contains(x: number, z: number): boolean;
}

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

const inQuad = ([ax, az, bx, bz, cx, cz, dx, dz]: Quad, x: number, z: number): boolean =>
  inTriangle(ax, az, bx, bz, dx, dz, x, z) || inTriangle(ax, az, dx, dz, cx, cz, x, z);

export function ribbonCover(roads: readonly Road[], verge: (road: Road) => number = () => 0): RibbonCover {
  const cell = ROAD_JUNCTIONS.cellMetres;
  const cells = new Map<string, Quad[]>();
  for (const road of roads) {
    const count = stations(road);
    for (let i = 0; i + 1 < count; i++) {
      const reach = road.halfWidth + verge(road);
      const a = edgePoint(road, i, -reach), b = edgePoint(road, i, reach);
      const c = edgePoint(road, i + 1, -reach), d = edgePoint(road, i + 1, reach);
      const quad: Quad = [a.x, a.z, b.x, b.z, c.x, c.z, d.x, d.z];
      const xs = [a.x, b.x, c.x, d.x], zs = [a.z, b.z, c.z, d.z];
      for (let cx = Math.floor(Math.min(...xs) / cell); cx <= Math.floor(Math.max(...xs) / cell); cx++) {
        for (let cz = Math.floor(Math.min(...zs) / cell); cz <= Math.floor(Math.max(...zs) / cell); cz++) {
          const key = cx + ',' + cz;
          const list = cells.get(key);
          if (list) list.push(quad);
          else cells.set(key, [quad]);
        }
      }
    }
  }
  return {
    contains(x, z) {
      const list = cells.get(Math.floor(x / cell) + ',' + Math.floor(z / cell));
      return list?.some((quad) => inQuad(quad, x, z)) ?? false;
    },
  };
}

export function junctionOrder(roads: readonly Road[]): Road[] {
  return roads.map((road, index) => ({ road, index }))
    .sort((a, b) => ROAD_JUNCTIONS.rank[b.road.kind] - ROAD_JUNCTIONS.rank[a.road.kind] || a.index - b.index)
    .map(({ road }) => road);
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
  order.forEach((road, rank) => {
    const above = order.slice(0, rank);
    trimmed.set(road, trimRibbon(road, above.length > 0 ? ribbonCover(above) : null));
  });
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
  for (let s = 0; s <= road.length; s += probeStep) {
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

const othersCovers = new WeakMap<readonly Road[], Map<string, RibbonCover>>();

export function otherRoadsCover(roads: readonly Road[], road: Road, verge: { readonly key: string; readonly width: (road: Road) => number } = { key: 'ribbon', width: () => 0 }): RibbonCover {
  const covers = othersCovers.get(roads) ?? new Map<string, RibbonCover>();
  othersCovers.set(roads, covers);
  const key = road.id + '|' + verge.key;
  const known = covers.get(key);
  if (known) return known;
  const cover = ribbonCover(roads.filter((other) => other !== road), verge.width);
  covers.set(key, cover);
  return cover;
}
