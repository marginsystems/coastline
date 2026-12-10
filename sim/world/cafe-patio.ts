import { M } from '../dmath.ts';
import type { BuildingSolid } from './storefront.ts';
import type { Block } from './world.ts';

export const CAFE_PATIO = {
  deckHeight: 0.17,
  deckRun: 8.2,
  deckWest: 0.52,
  deckEast: 0.54,
  columns: [-0.31, 0.02, 0.35],
  benchRows: [-0.82, 0.82],
  tableAt: 3.67,
  tableHeight: 0.77,
  tabletop: [1.6, 0.115, 0.86],
  tableLeg: [0.11, 0.7125, 0.62],
  legs: [-0.58, 0.58],
  benchHeight: 0.45,
  benchSeat: [1.57, 0.105, 0.36],
  benchLeg: [0.13, 0.42, 0.3],
  umbrellaHeight: 2.45,
  umbrellaMast: 0.08,
  postSetback: 0.5,
  planterOffset: 0.88,
  planterSize: [1.12, 0.39, 0.86],
} as const;

export interface CafeBench {
  readonly z: number;
  readonly outward: 1 | -1;
}

export interface PatioPart {
  readonly material: 'wood' | 'iron' | 'planter';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly size: readonly [number, number, number];
  readonly bench?: CafeBench;
}

export const BENCH_FALL = {
  breakSpeed: 10.5,
  retainedSpeed: 0.78,
  impactDamage: 0.34,
  seconds: 0.36,
  inwardClearance: 0.08,
  indexMargin: 0.58,
} as const;

export interface BenchFall {
  readonly direction: 1 | -1;
  elapsed: number;
}

export function stepBenchFalls(falls: Iterable<BenchFall>, dt: number): void {
  for (const fall of falls) fall.elapsed = Math.min(BENCH_FALL.seconds, fall.elapsed + dt);
}

export function tippedBenchPart(part: PatioPart, bench: CafeBench, fall: BenchFall) {
  const p = CAFE_PATIO;
  const t = fall.elapsed / BENCH_FALL.seconds;
  const pitch = fall.direction * M.PI * (1 - (1 - t) ** 2) * 0.5;
  const sine = M.sin(pitch), cosine = M.cos(pitch), cross = Math.abs(sine);
  const lift = Math.max(
    cross * p.benchLeg[2] / 2,
    cross * p.benchSeat[2] / 2 - cosine * (p.benchHeight - p.benchSeat[1] / 2),
  );
  const clearance = fall.direction === bench.outward ? 0 : bench.outward * cross * BENCH_FALL.inwardClearance;
  const height = part.y - p.deckHeight, lateral = part.z - bench.z;
  return {
    x: part.x,
    y: p.deckHeight + lift + height * cosine - lateral * sine,
    z: bench.z + clearance + height * sine + lateral * cosine,
    pitch,
    sine,
    cosine,
    halfX: part.size[0] / 2,
    halfY: part.size[1] / 2,
    halfZ: part.size[2] / 2,
  };
}

export interface CafePatio {
  readonly cafe: Block;
  readonly index: number;
  readonly deck: BuildingSolid;
  readonly parts: readonly PatioPart[];
  readonly umbrellas: readonly { readonly x: number; readonly z: number; readonly column: number }[];
}

export function planCafePatios(blocks: readonly Block[]): CafePatio[] {
  return blocks.filter((block) => block.kind === 'cafe').map((cafe, index) => {
    const p = CAFE_PATIO;
    const x = (cafe.minX + cafe.maxX) / 2, width = cafe.maxX - cafe.minX, z = cafe.maxZ;
    const deckHalfWidth = (width + p.deckWest + p.deckEast) / 2;
    const deck = { minX: x - deckHalfWidth, maxX: x + deckHalfWidth, minY: 0, maxY: p.deckHeight, minZ: z, maxZ: z + p.deckRun };
    const parts: PatioPart[] = [], umbrellas: CafePatio['umbrellas'][number][] = [];
    const put = (material: PatioPart['material'], x: number, y: number, z: number, size: PatioPart['size'], bench?: CafeBench): void => {
      parts.push({ material, x, y: p.deckHeight + y, z, size, ...(bench ? { bench } : {}) });
    };
    for (const [column, at] of p.columns.entries()) {
      const tx = x + at * width, tz = z + p.tableAt + (column % 2) * p.postSetback;
      put('wood', tx, p.tableHeight, tz, p.tabletop);
      for (const leg of p.legs) put('iron', tx + leg, p.tableLeg[1] / 2, tz, p.tableLeg);
      for (const row of p.benchRows) {
        const bench: CafeBench = { z: tz + row, outward: row < 0 ? -1 : 1 };
        put('wood', tx, p.benchHeight, bench.z, p.benchSeat, bench);
        for (const leg of p.legs) put('iron', tx + leg, p.benchLeg[1] / 2, bench.z, p.benchLeg, bench);
      }
      if ((index + column) % 3 === 1) continue;
      const mast = p.umbrellaMast, height = p.umbrellaHeight;
      put('iron', tx, height / 2, tz, [mast, height, mast]);
      umbrellas.push({ x: tx, z: tz, column });
    }
    for (const side of [-1, 1]) {
      const px = x + side * (width / 2 - p.planterOffset), pz = z + p.deckRun - p.postSetback;
      put('planter', px, p.planterSize[1] / 2, pz, p.planterSize);
    }
    return { cafe, index, deck, parts, umbrellas };
  });
}
