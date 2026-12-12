import type { LoosePart, LooseProp } from './loose-props.ts';
import type { BuildingSolid } from './storefront.ts';
import type { Block } from './world.ts';

export const CAFE_PATIO = {
  deckHeight: 0.17,
  deckRun: 8.2,
  deckWest: 0.52,
  deckEast: 0.54,
  columns: [-0.31, 0.105, 0.35],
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

export interface PatioPart {
  readonly material: 'wood' | 'iron' | 'planter';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly size: readonly [number, number, number];
  readonly prop: LooseProp;
}

export interface CafePatio {
  readonly cafe: Block;
  readonly index: number;
  readonly deck: BuildingSolid;
  readonly parts: readonly PatioPart[];
  readonly bodies: readonly LooseProp[];
  readonly umbrellas: readonly { readonly x: number; readonly z: number; readonly column: number; readonly prop: LooseProp }[];
}

export function planCafePatios(blocks: readonly Block[]): CafePatio[] {
  return blocks.filter((block) => block.kind === 'cafe').map((cafe, index) => {
    const p = CAFE_PATIO;
    const x = (cafe.minX + cafe.maxX) / 2, width = cafe.maxX - cafe.minX, z = cafe.maxZ;
    const deckHalfWidth = (width + p.deckWest + p.deckEast) / 2;
    const deck = { minX: x - deckHalfWidth, maxX: x + deckHalfWidth, minY: 0, maxY: p.deckHeight, minZ: z, maxZ: z + p.deckRun };
    const parts: PatioPart[] = [], umbrellas: CafePatio['umbrellas'][number][] = [];
    const bodies: LooseProp[] = [];
    const shapes = new Map<LooseProp, LoosePart[]>();
    const body = (model: LooseProp['model'], x: number, z: number, size: PatioPart['size']): LooseProp => {
      const segments: LoosePart[] = [];
      const prop = { kind: 'loose', parts: segments, model, x, z, y: deck.maxY, yaw: 0, halfWidth: size[0] / 2, height: size[1], halfLength: size[2] / 2 } as const;
      bodies.push(prop);
      shapes.set(prop, segments);
      return prop;
    };
    const put = (material: PatioPart['material'], x: number, y: number, z: number, size: PatioPart['size'], prop: LooseProp): void => {
      parts.push({ material, x, y: p.deckHeight + y, z, size, prop });
      shapes.get(prop)?.push({ x: x - prop.x, y: y - prop.height / 2, z: z - prop.z, size });
    };
    for (const [column, at] of p.columns.entries()) {
      const tx = x + at * width, tz = z + p.tableAt + (column % 2) * p.postSetback;
      const covered = (index + column) % 3 !== 1;
      const table = body('picnic-table', tx, tz, [p.tabletop[0], covered ? p.umbrellaHeight : p.tableHeight + p.tabletop[1] / 2, p.tabletop[2]]);
      put('wood', tx, p.tableHeight, tz, p.tabletop, table);
      for (const leg of p.legs) put('iron', tx + leg, p.tableLeg[1] / 2, tz, p.tableLeg, table);
      for (const row of p.benchRows) {
        const bench = body('picnic-bench', tx, tz + row, [p.benchSeat[0], p.benchHeight + p.benchSeat[1] / 2, p.benchSeat[2]]);
        put('wood', tx, p.benchHeight, bench.z, p.benchSeat, bench);
        for (const leg of p.legs) put('iron', tx + leg, p.benchLeg[1] / 2, bench.z, p.benchLeg, bench);
      }
      if (!covered) continue;
      const mast = p.umbrellaMast, height = p.umbrellaHeight;
      put('iron', tx, height / 2, tz, [mast, height, mast], table);
      umbrellas.push({ x: tx, z: tz, column, prop: table });
    }
    for (const side of [-1, 1]) {
      const px = x + side * (width / 2 - p.planterOffset), pz = z + p.deckRun - p.postSetback;
      put('planter', px, p.planterSize[1] / 2, pz, p.planterSize, body('cedar-planter', px, pz, p.planterSize));
    }
    return { cafe, index, deck, parts, bodies, umbrellas };
  });
}
