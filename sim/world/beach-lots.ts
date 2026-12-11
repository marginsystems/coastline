import { CAFE_PATIO } from './cafe-patio.ts';
import type { LooseProp } from './loose-props.ts';
import type { Block } from './world.ts';

export const BEACH_LOT = {
  styles: 3,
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
  binShare: 0.4,
  binAhead: 0.7,
  binlessStyle: 1,
} as const;

export interface LotFence {
  readonly kind: 'fence';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly halfWidth: number;
  readonly halfLength: number;
  readonly height: number;
}

export interface LotPlanter {
  readonly kind: 'planter';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly halfWidth: number;
  readonly halfLength: number;
  readonly height: number;
}

export interface BeachLotLayout {
  readonly block: Block;
  readonly style: number;
  readonly side: 1 | -1;
  readonly fence: LotFence;
  readonly planter: LotPlanter;
  readonly bin: LooseProp | null;
}

export function beachHouses(blocks: readonly Block[]): Block[] {
  return blocks.filter((block) => block.kind === 'house').sort((a, b) => a.minX - b.minX);
}

export function planBeachLots(blocks: readonly Block[], ground: (x: number, z: number) => number): BeachLotLayout[] {
  return beachHouses(blocks).map((block, index) => {
    const style = index % BEACH_LOT.styles;
    const side = index % 2 === 0 ? 1 : -1;
    const x = (block.minX + block.maxX) / 2, span = block.maxX - block.minX;
    const deckDepth = BEACH_LOT.rearDepth[style] ?? BEACH_LOT.rearDepth[0];
    const fenceHeight = BEACH_LOT.fenceHeight[style] ?? BEACH_LOT.fenceHeight[0];
    const front = block.minZ - BEACH_LOT.sideAhead, back = block.maxZ + deckDepth + BEACH_LOT.sideBehind;
    const fence: LotFence = {
      kind: 'fence', x: side > 0 ? block.maxX + BEACH_LOT.boundaryInset : block.minX - BEACH_LOT.boundaryInset, y: 0, z: (front + back) / 2, yaw: 0,
      halfWidth: BEACH_LOT.postSize / 2, halfLength: (back - front) / 2, height: fenceHeight,
    };
    const plantX = x - side * span * BEACH_LOT.planterShare, plantZ = block.maxZ + deckDepth + BEACH_LOT.planterOffset;
    const [planterWidth, planterHeight, planterDepth] = BEACH_LOT.planterSize;
    const planter: LotPlanter = {
      kind: 'planter', x: plantX, y: ground(plantX, plantZ), z: plantZ, yaw: 0,
      halfWidth: planterWidth / 2, halfLength: planterDepth / 2, height: planterHeight,
    };
    const [binWidth, binHeight, binDepth] = BEACH_LOT.binSize;
    const bin: LooseProp | null = style === BEACH_LOT.binlessStyle ? null : {
      kind: 'loose', model: 'lot-bin', x: x - side * span * BEACH_LOT.binShare, y: 0, z: block.minZ - binDepth * BEACH_LOT.binAhead, yaw: 0,
      halfWidth: binWidth / 2, halfLength: binDepth / 2, height: binHeight + BEACH_LOT.binLid[1],
    };
    return { block, style, side, fence, planter, bin };
  });
}
