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

interface PatioPart {
  readonly material: 'wood' | 'iron' | 'planter';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly size: readonly [number, number, number];
}

export interface CafePatio {
  readonly cafe: Block;
  readonly index: number;
  readonly parts: readonly PatioPart[];
  readonly umbrellas: readonly { readonly x: number; readonly z: number; readonly column: number }[];
}

export function planCafePatios(blocks: readonly Block[]): CafePatio[] {
  return blocks.filter((block) => block.kind === 'cafe').map((cafe, index) => {
    const p = CAFE_PATIO;
    const x = (cafe.minX + cafe.maxX) / 2, width = cafe.maxX - cafe.minX, z = cafe.maxZ;
    const parts: PatioPart[] = [], umbrellas: CafePatio['umbrellas'][number][] = [];
    const put = (material: PatioPart['material'], x: number, y: number, z: number, size: PatioPart['size']): void => {
      parts.push({ material, x, y: p.deckHeight + y, z, size });
    };
    for (const [column, at] of p.columns.entries()) {
      const tx = x + at * width, tz = z + p.tableAt + (column % 2) * p.postSetback;
      put('wood', tx, p.tableHeight, tz, p.tabletop);
      for (const leg of p.legs) put('iron', tx + leg, p.tableLeg[1] / 2, tz, p.tableLeg);
      for (const row of p.benchRows) {
        put('wood', tx, p.benchHeight, tz + row, p.benchSeat);
        for (const leg of p.legs) put('iron', tx + leg, p.benchLeg[1] / 2, tz + row, p.benchLeg);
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
    return { cafe, index, parts, umbrellas };
  });
}
