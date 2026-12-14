import { CAFE_PATIO } from './cafe-patio.ts';
import type { LooseProp } from './loose-props.ts';
import type { Block } from './world.ts';

export const BEACH_LOT = {
  styles: 3, joint: 0.014,
  rearDepth: [3.25, 4.85, 6.2],
  planterOffset: CAFE_PATIO.planterOffset,
  planterSize: CAFE_PATIO.planterSize,
  planterShare: 0.32,
  fenceHeight: [0.84, 1.17, 1.45],
  fenceThickness: 0.11,
  postSize: 0.14,
  postEvery: 2.1,
  boundaryInset: 0.85,
  sideAhead: 1.6,
  sideBehind: 1.8,
  binSize: [0.64, 1.0, 0.67],
  binLid: [0.71, 0.095, 0.73],
  binInset: 0.62,
  binAhead: 0.7,
  binlessStyle: 1,
} as const;

export interface BeachLotLayout {
  readonly block: Block;
  readonly style: number;
  readonly side: 1 | -1;
  readonly panels: readonly LooseProp[];
  readonly planter: LooseProp;
  readonly bin: LooseProp | null;
}

export function beachHouses(blocks: readonly Block[]): Block[] {
  return blocks.filter((block) => block.kind === 'house' && !block.residence).sort((a, b) => a.minX - b.minX);
}

export function planBeachLots(blocks: readonly Block[], ground: (x: number, z: number) => number): BeachLotLayout[] {
  return beachHouses(blocks).map((block, index) => {
    const style = index % BEACH_LOT.styles;
    const side = index % 2 === 0 ? 1 : -1;
    const x = (block.minX + block.maxX) / 2, span = block.maxX - block.minX;
    const deckDepth = BEACH_LOT.rearDepth[style] ?? BEACH_LOT.rearDepth[0];
    const fenceHeight = BEACH_LOT.fenceHeight[style] ?? BEACH_LOT.fenceHeight[0];
    const front = block.minZ - BEACH_LOT.sideAhead, back = block.maxZ + deckDepth + BEACH_LOT.sideBehind;
    const fx = side > 0 ? block.maxX + BEACH_LOT.boundaryInset : block.minX - BEACH_LOT.boundaryInset;
    const count = Math.ceil((back - front) / BEACH_LOT.postEvery);
    const spanZ = (back - front) / count;
    const panels = Array.from({ length: count }, (_, i): LooseProp => {
      const z = front + spanZ * (i + 0.5);
      return {
        kind: 'loose', model: 'fence-panel', x: fx, y: ground(fx, z), z, yaw: 0,
        halfWidth: BEACH_LOT.postSize / 2, halfLength: (spanZ - BEACH_LOT.joint) / 2, height: fenceHeight,
      };
    });
    const plantX = x - side * span * BEACH_LOT.planterShare, plantZ = block.maxZ + deckDepth + BEACH_LOT.planterOffset;
    const [planterWidth, planterHeight, planterDepth] = BEACH_LOT.planterSize;
    const planter: LooseProp = {
      kind: 'loose', model: 'cedar-planter', x: plantX, y: ground(plantX, plantZ), z: plantZ, yaw: 0,
      halfWidth: planterWidth / 2, halfLength: planterDepth / 2, height: planterHeight,
    };
    const [binWidth, binHeight, binDepth] = BEACH_LOT.binSize;
    const bin: LooseProp | null = style === BEACH_LOT.binlessStyle ? null : {
      kind: 'loose', model: 'lot-bin', x: x - side * (span / 2 - BEACH_LOT.binInset), y: 0, z: block.minZ - binDepth * BEACH_LOT.binAhead, yaw: 0,
      halfWidth: binWidth / 2, halfLength: binDepth / 2, height: binHeight + BEACH_LOT.binLid[1],
    };
    return { block, style, side, panels, planter, bin };
  });
}
