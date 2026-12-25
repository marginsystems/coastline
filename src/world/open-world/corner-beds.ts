import { boundsTouch, NEIGHBORHOOD, type Bounds, type HouseLot } from '../../../sim/world/neighborhoods.ts';
import { nearestRoad, onAnyRoad, type RoadIndex } from '../../../sim/world/roads.ts';
import { yardFrame } from '../../../sim/world/yard-life.ts';

export const CORNER_BED = {
  depth: 0.9,
  step: 1,
  least: 2.4,
  inset: 0.3,
  kerbGap: 0.3,
  reach: 12,
  gateReach: 24,
  look: [4, 12, 20, 28],
  openness: 2,
  neighbours: 12,
  cell: 24,
  column: 32,
  house: [0.46, 0.76],
  fence: [0.6, 1.2],
} as const;

export interface CornerBed {
  readonly bounds: Bounds;
  readonly tall: readonly [number, number];
}

export interface CornerSite {
  readonly houseLots: readonly HouseLot[];
  readonly blocks: readonly Bounds[];
  readonly index: RoadIndex;
}

interface Face { readonly u: number; readonly side: number; readonly d0: number; readonly d1: number; readonly tall: readonly [number, number] }

const C = CORNER_BED;

function facesOf(lot: HouseLot): Face[] {
  const frame = yardFrame(lot);
  const house = lot.solids.filter(({ residence }) => residence.part !== 'upper').flatMap(({ bounds }) => {
    const { u0, u1, d0, d1 } = frame.span(bounds);
    return [{ u: u0, side: -1, d0: d0 + C.inset, d1, tall: C.house }, { u: u1, side: 1, d0: d0 + C.inset, d1, tall: C.house }];
  });
  const fences = lot.walls.map((wall) => frame.span(wall)).filter(({ u0, u1, d0, d1 }) => d1 - d0 > u1 - u0)
    .map(({ u0, u1, d0, d1 }) => u0 + u1 < 0 ? { u: u0, side: -1, d0, d1, tall: C.fence } : { u: u1, side: 1, d0, d1, tall: C.fence });
  return [...house, ...fences];
}

function bedsOf(lot: HouseLot, site: CornerSite, around: readonly Bounds[]): CornerBed[] {
  const frame = yardFrame(lot), gate = frame.at(0, frame.span(lot.yard).d0), own = nearestRoad(site.index, gate.x, gate.z, C.gateReach)?.road;
  const standing = [...lot.solids.map(({ bounds }) => bounds), ...lot.fittings, ...lot.walls, ...lot.hedges];
  const laid: Bounds[] = [];
  return facesOf(lot).flatMap(({ u, side, d0, d1, tall }) => {
    const rim = u + side * C.depth, beds: CornerBed[] = [], count = Math.floor((d1 - d0) / C.step);
    const strip = (from: number, to: number, out: number): Bounds => frame.box(Math.min(u, u + side * out), Math.max(u, u + side * out), from, to);
    const facing = (from: number, to: number): boolean => C.look.some((out) => {
      const { x, z } = frame.at(u + side * out, (from + to) / 2), street = nearestRoad(site.index, x, z, C.reach)?.road;
      return street !== undefined && street !== own;
    });
    const fits = (from: number): boolean => {
      const to = from + C.step, open = strip(from, to, C.depth + C.openness);
      if (around.some((other) => boundsTouch(open, other, 0))) return false;
      const plot = strip(from, to, C.depth);
      if (standing.some((thing) => boundsTouch(plot, thing, -0.01)) || laid.some((bed) => boundsTouch(plot, bed, -0.01))) return false;
      return ![from, to].some((d) => { const { x, z } = frame.at(rim, d); return onAnyRoad(site.index, x, z, NEIGHBORHOOD.sidewalk + C.kerbGap); });
    };
    let start: number | null = null;
    for (let i = 0; i <= count; i++) {
      const from = d0 + i * C.step;
      if (i < count && fits(from)) { start ??= from; continue; }
      if (start !== null && from - start >= C.least && facing(start, from)) beds.push({ bounds: strip(start, from, C.depth), tall });
      start = null;
    }
    laid.push(...beds.map(({ bounds }) => bounds));
    return beds;
  });
}

const planned = new WeakMap<CornerSite['houseLots'], ReadonlyMap<HouseLot, readonly CornerBed[]>>();

export function cornerBeds(site: CornerSite): ReadonlyMap<HouseLot, readonly CornerBed[]> {
  const ready = planned.get(site.houseLots);
  if (ready) return ready;
  const beds = new Map<HouseLot, readonly CornerBed[]>(), columns = new Map<number, Bounds[]>();
  const column = (x: number): number => Math.floor(x / C.column);
  for (const plot of [...site.houseLots.map(({ yard }) => yard), ...site.blocks]) for (let i = column(plot.minX - C.neighbours); i <= column(plot.maxX + C.neighbours); i++) {
    const held = columns.get(i);
    if (held) held.push(plot);
    else columns.set(i, [plot]);
  }
  for (const lot of site.houseLots) {
    const { yard } = lot, near = new Set<Bounds>();
    for (let i = column(yard.minX); i <= column(yard.maxX); i++) for (const plot of columns.get(i) ?? []) if (plot !== yard && boundsTouch(yard, plot, C.neighbours)) near.add(plot);
    const around = [...near];
    const found = bedsOf(lot, site, around);
    if (found.length > 0) beds.set(lot, found);
  }
  planned.set(site.houseLots, beds);
  return beds;
}

const cells = new WeakMap<ReadonlyMap<HouseLot, readonly CornerBed[]>, ReadonlyMap<string, readonly Bounds[]>>();
const cellOf = (value: number): number => Math.floor(value / C.cell);

export function onCornerBed(site: CornerSite, x: number, z: number, margin = 0): boolean {
  const beds = cornerBeds(site);
  let held = cells.get(beds);
  if (!held) {
    const fresh = new Map<string, Bounds[]>();
    for (const { bounds } of [...beds.values()].flat()) {
      for (let i = cellOf(bounds.minX); i <= cellOf(bounds.maxX); i++) for (let j = cellOf(bounds.minZ); j <= cellOf(bounds.maxZ); j++) {
        const key = `${i},${j}`, near = fresh.get(key);
        if (near) near.push(bounds);
        else fresh.set(key, [bounds]);
      }
    }
    cells.set(beds, held = fresh);
  }
  const spot = { minX: x, maxX: x, minZ: z, maxZ: z };
  for (let i = cellOf(x - margin); i <= cellOf(x + margin); i++) for (let j = cellOf(z - margin); j <= cellOf(z + margin); j++) {
    if (held.get(`${i},${j}`)?.some((bed) => boundsTouch(spot, bed, margin))) return true;
  }
  return false;
}
