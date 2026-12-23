import { M } from '../dmath.ts';
import { mulberry32 } from '../rng.ts';
import { insideRect } from './grocery.ts';
import type { Rect } from './grocery-store.ts';
import type { WorldMap } from './malibu.ts';
import { nearestRoad, onAnyRoad, ROADS, type RoadIndex } from './roads.ts';
import type { Block } from './world.ts';

export const CITY_LOT = {
  stall: { width: 2.7, depth: 5.4 },
  aisle: 6.8,
  wallMargin: 2.4,
  median: 3.2,
  entrySetback: 9,
  entrySearch: 16,
  crossingHalf: 5,
  path: 3,
  mostRows: 2,
  plazaShare: 0.6,
  plazaMargin: 4,
  plazaGap: 1.2,
  largestPlaza: 34,
  bed: 0.2,
  edgeStep: 0.25,
  edgeReach: 40,
  stainShare: 0.34,
  gardenBlocks: [[100, 220]],
} as const;

export type LotSurface = 'asphalt' | 'paving';
export type LotAxis = 'x' | 'z';

export interface LotStall { readonly x: number; readonly z: number; readonly yaw: number; readonly stained: boolean }
export interface LotModule { readonly rect: Rect; readonly aisle: number; readonly end: -1 | 1; readonly sides: readonly (1 | -1)[]; readonly from: number; readonly count: number }

export interface LotEntry { readonly road: string; readonly s: number; readonly side: number; readonly halfWidth: number; readonly x: number; readonly z: number }

export interface CityLot {
  readonly bounds: Rect;
  readonly entries: readonly LotEntry[];
  readonly site: Rect;
  readonly axis: LotAxis;
  readonly form: number;
  readonly paved: readonly { readonly surface: LotSurface; readonly rect: Rect }[];
  readonly modules: readonly LotModule[];
  readonly stalls: readonly LotStall[];
  readonly crossings: readonly Rect[];
  readonly beds: readonly Rect[];
}

const inCity = (block: Block): boolean => (block.kind === 'tower' || block.kind === 'office' || block.kind === 'shop') && !block.residence && !block.streetBuilding;

const oriented = (axis: LotAxis, acrossFrom: number, acrossTo: number, alongFrom: number, alongTo: number): Rect => axis === 'z'
  ? { minX: acrossFrom, maxX: acrossTo, minZ: alongFrom, maxZ: alongTo }
  : { minX: alongFrom, maxX: alongTo, minZ: acrossFrom, maxZ: acrossTo };

function streetEdge({ index, sidewalk }: Streets, x: number, z: number, dx: number, dz: number): number {
  for (let step = 0; step < CITY_LOT.edgeReach; step += CITY_LOT.edgeStep) {
    if (onAnyRoad(index, x + dx * step, z + dz * step, sidewalk - ROADS.kerbWidth)) return step;
  }
  return CITY_LOT.edgeReach;
}

interface Streets { readonly index: RoadIndex; readonly sidewalk: number }

function planLot(streets: Streets, blocks: readonly Block[], cx: number, cz: number): CityLot | null {
  const west = blocks.filter((b) => b.maxX < cx), east = blocks.filter((b) => b.minX > cx);
  const north = blocks.filter((b) => b.maxZ < cz), south = blocks.filter((b) => b.minZ > cz);
  if (blocks.length !== 4 || west.length !== 2 || north.length !== 2 || east.length !== 2 || south.length !== 2) return null;
  const site: Rect = {
    minX: Math.max(...west.map((b) => b.maxX)), maxX: Math.min(...east.map((b) => b.minX)),
    minZ: Math.max(...north.map((b) => b.maxZ)), maxZ: Math.min(...south.map((b) => b.minZ)),
  };
  const random = mulberry32((Math.round(cx) * 73856093) ^ (Math.round(cz) * 19349663));
  const wide = site.maxX - site.minX, deep = site.maxZ - site.minZ;
  const axis: LotAxis = wide >= deep ? 'z' : 'x';
  const { stall, aisle, wallMargin, median, entrySetback, crossingHalf, path } = CITY_LOT;
  const [acrossFrom, acrossTo, alongMid] = axis === 'z' ? [site.minX, site.maxX, (site.minZ + site.maxZ) / 2] : [site.minZ, site.maxZ, (site.minX + site.maxX) / 2];
  const acrossMid = (acrossFrom + acrossTo) / 2, gap = acrossTo - acrossFrom - wallMargin * 2;
  const outer = blocks.map((b) => axis === 'z' ? [b.minZ, b.maxZ] as const : [b.minX, b.maxX] as const);
  const ends = [Math.min(...outer.map(([from]) => from)), Math.max(...outer.map(([, to]) => to))] as const;
  const reach = (across: number, side: -1 | 1): number => {
    const at = side < 0 ? ends[0] : ends[1];
    return at + side * (axis === 'z' ? streetEdge(streets, across, at, 0, side) : streetEdge(streets, at, across, side, 0));
  };
  const double = stall.depth * 2 + aisle;
  const rows = Math.max(1, Math.min(CITY_LOT.mostRows, Math.floor((gap + median) / (double + median))));
  const sides: readonly (1 | -1)[] = gap >= double ? [1, -1] : [1];
  const moduleWidth = aisle + stall.depth * sides.length;
  if (gap < moduleWidth) return null;
  const core = blocks.filter((b) => b.kind !== 'shop').length >= 3;
  const plazaHalf = core && random() < CITY_LOT.plazaShare ? Math.min(CITY_LOT.largestPlaza, wide - CITY_LOT.plazaMargin * 2, deep - CITY_LOT.plazaMargin * 2) / 2 : 0;
  const hold = plazaHalf > 0 ? plazaHalf + CITY_LOT.plazaGap : crossingHalf;
  const paved: { surface: LotSurface; rect: Rect }[] = [], modules: LotModule[] = [], stalls: LotStall[] = [], crossings: Rect[] = [];
  for (let row = 0; row < rows; row++) {
    const left = acrossMid + (row - (rows - 1) / 2) * (moduleWidth + median) - moduleWidth / 2;
    const lane = left + (sides.length === 2 ? stall.depth : 0) + aisle / 2;
    const near = reach(lane, -1), far = reach(lane, 1);
    for (const side of [-1, 1] as const) {
      const room = side < 0 ? alongMid - hold - (near + entrySetback) : far - entrySetback - (alongMid + hold);
      const count = Math.floor(room / stall.width);
      if (count < 2) continue;
      const from = side < 0 ? alongMid - hold - count * stall.width : alongMid + hold;
      const to = from + count * stall.width;
      const rect = oriented(axis, left, left + moduleWidth, from, to);
      modules.push({ rect, aisle: lane, end: side, sides, from, count });
      paved.push({ surface: 'asphalt', rect });
      paved.push({ surface: 'asphalt', rect: side < 0 ? oriented(axis, lane - aisle / 2, lane + aisle / 2, near, from) : oriented(axis, lane - aisle / 2, lane + aisle / 2, to, far) });
      for (const bank of sides) {
        for (let i = 0; i < count; i++) {
          const across = lane + bank * (aisle + stall.depth) / 2, along = from + (i + 0.5) * stall.width;
          const yaw = axis === 'z' ? bank * M.PI / 2 : bank > 0 ? 0 : M.PI;
          stalls.push({ x: axis === 'z' ? across : along, z: axis === 'z' ? along : across, yaw, stained: random() < CITY_LOT.stainShare });
        }
      }
    }
    if (plazaHalf === 0) {
      paved.push({ surface: 'asphalt', rect: oriented(axis, lane - aisle / 2, lane + aisle / 2, alongMid - hold, alongMid + hold) });
      crossings.push(oriented(axis, lane - aisle / 2, lane + aisle / 2, alongMid - path / 2, alongMid + path / 2));
    }
  }
  if (modules.length === 0) return null;
  const entries = modules.flatMap(({ aisle: lane, end }): LotEntry[] => {
    const at = reach(lane, end);
    const x = axis === 'z' ? lane : at, z = axis === 'z' ? at : lane;
    const hit = nearestRoad(streets.index, x, z, CITY_LOT.entrySearch), sample = hit?.road.samples[hit.index];
    if (!hit || !sample) return [];
    const along = (x - sample.x) * sample.tx + (z - sample.z) * sample.tz;
    return [{ road: hit.road.id, s: sample.s + along, side: Math.sign(hit.lateral), halfWidth: aisle / 2, x, z }];
  });
  const across = axis === 'z' ? 'x' : 'z';
  const sideEnds = blocks.map((b) => across === 'x' ? [b.minX, b.maxX] as const : [b.minZ, b.maxZ] as const);
  const walkEnd = (side: -1 | 1): number => {
    const at = side < 0 ? Math.min(...sideEnds.map(([from]) => from)) : Math.max(...sideEnds.map(([, to]) => to));
    return at + side * (across === 'x' ? streetEdge(streets, at, alongMid, side, 0) : streetEdge(streets, alongMid, at, 0, side));
  };
  const breaks = plazaHalf > 0
    ? [[acrossMid - plazaHalf, acrossMid + plazaHalf] as const]
    : crossings.map((rect) => across === 'x' ? [rect.minX, rect.maxX] as const : [rect.minZ, rect.maxZ] as const);
  let cursor = walkEnd(-1);
  for (const [from, to] of [...breaks, [walkEnd(1), walkEnd(1)] as const]) {
    if (from > cursor) paved.push({ surface: 'paving', rect: oriented(axis, cursor, from, alongMid - path / 2, alongMid + path / 2) });
    cursor = to;
  }
  const beds: Rect[] = [];
  if (plazaHalf > 0) {
    paved.push({ surface: 'paving', rect: oriented(axis, acrossMid - plazaHalf, acrossMid + plazaHalf, alongMid - plazaHalf, alongMid + plazaHalf) });
    const inner = plazaHalf * CITY_LOT.bed, bedEdge = plazaHalf * (1 - CITY_LOT.bed);
    for (const a of [-1, 1]) {
      for (const b of [-1, 1]) {
        const x = [cxOf(site) + a * inner, cxOf(site) + a * bedEdge].sort((p, q) => p - q), z = [czOf(site) + b * inner, czOf(site) + b * bedEdge].sort((p, q) => p - q);
        beds.push({ minX: x[0] ?? 0, maxX: x[1] ?? 0, minZ: z[0] ?? 0, maxZ: z[1] ?? 0 });
      }
    }
  }
  const rects = paved.map(({ rect }) => rect);
  const bounds: Rect = {
    minX: Math.min(...rects.map((r) => r.minX)), maxX: Math.max(...rects.map((r) => r.maxX)),
    minZ: Math.min(...rects.map((r) => r.minZ)), maxZ: Math.max(...rects.map((r) => r.maxZ)),
  };
  return { bounds, entries, site, axis, form: Math.floor(random() * 3), paved, modules, stalls, crossings, beds };
}

const cxOf = (rect: Rect): number => (rect.minX + rect.maxX) / 2;
const czOf = (rect: Rect): number => (rect.minZ + rect.maxZ) / 2;

export function planCityLots(map: WorldMap, index: RoadIndex, blocks: readonly Block[], sidewalk: number): CityLot[] {
  const xs = [...map.avenues].sort((a, b) => a - b), streets = [...map.streets].sort((a, b) => a - b);
  const city = blocks.filter(inCity), lots: CityLot[] = [];
  const zs = [-640, ...streets, 520];
  for (const [i, west] of xs.slice(0, -1).entries()) {
    for (const [j, north] of zs.slice(0, -1).entries()) {
      const east = xs[i + 1] ?? west, south = zs[j + 1] ?? north;
      const cx = (west + east) / 2, cz = (north + south) / 2;
      const members = city.filter((b) => b.minX > west && b.maxX < east && b.minZ > north && b.maxZ < south);
      if (CITY_LOT.gardenBlocks.some(([x, z]) => x === cx && z === cz)) continue;
      const lot = planLot({ index, sidewalk }, members, cx, cz);
      if (lot) lots.push(lot);
    }
  }
  return lots;
}

export function cityLotPaved(lots: readonly CityLot[], x: number, z: number, margin = 0): boolean {
  return lots.some((lot) => insideRect(lot.bounds, x, z, margin) && lot.paved.some(({ rect }) => insideRect(rect, x, z, margin)) && !lot.beds.some((bed) => insideRect(bed, x, z, -margin)));
}

export function cityLotsAcross(lots: readonly CityLot[], z: number, margin: number): readonly CityLot[] {
  return lots.filter(({ bounds }) => z >= bounds.minZ - margin && z <= bounds.maxZ + margin);
}

export function overlapsRect(a: Rect, b: Rect): boolean {
  const slack = 1e-6;
  return a.minX < b.maxX - slack && a.maxX > b.minX + slack && a.minZ < b.maxZ - slack && a.maxZ > b.minZ + slack;
}
