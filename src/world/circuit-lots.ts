import { COMPACT_LENGTH } from './traffic-lamps.ts';
import type { TowerBox } from './skyline.ts';
import type { SceneryPlacement } from './scenery-models.ts';
import type { BoxPlacement } from './coast/ribbon.ts';

const LOT = {
  every: 3, yardShare: 0.67, rearMargin: 0.6, groundY: -0.04, slabHeight: 0.06,
  widthLimit: { 'night-building': 17, 'brick-shop': 12, 'abandoned-building': 15, 'brno-saucer': 7 },
  cycle: ['brick-shop', 'night-building', 'abandoned-building', 'night-building'] as const,
  sculptureIndex: 3, frontMargin: 1.65, parkingLength: COMPACT_LENGTH, parkingOffset: 0.15,
  boxWidth: 0.63, binWidth: 0.63, coneWidth: 0.43, fixtureInset: 0.75,
};

export function circuitLots(blocks: readonly TowerBox[]) {
  const remaining: TowerBox[] = [], paving: BoxPlacement[] = [], placements: SceneryPlacement[] = [];
  blocks.forEach((block, index) => {
    if (index % LOT.every !== 0) {
      remaining.push(block);
      return;
    }
    const lot = index / LOT.every;
    const model = lot === LOT.sculptureIndex ? 'brno-saucer' : LOT.cycle[lot % LOT.cycle.length];
    if (!model) return;
    const width = Math.min(LOT.widthLimit[model], block.depth * LOT.yardShare, block.width - LOT.rearMargin * 2);
    const bottom = LOT.groundY + LOT.slabHeight;
    const place = (name: SceneryPlacement['model'], across: number, forward: number, size: number, turn = 0): void => {
      placements.push({ model: name, x: block.x + across * Math.cos(block.yaw) + forward * Math.sin(block.yaw),
        z: block.z - across * Math.sin(block.yaw) + forward * Math.cos(block.yaw), y: bottom, yaw: block.yaw + turn, width: size });
    };
    paving.push({ x: block.x, z: block.z, y: LOT.groundY + LOT.slabHeight / 2, yaw: block.yaw, size: [block.width, LOT.slabHeight, block.depth] });
    place(model, 0, -block.depth / 2 + width / 2 + LOT.rearMargin, width);
    const forecourt = block.depth / 2 - LOT.frontMargin;
    if (model === 'night-building') place('parked-sedan', block.width * LOT.parkingOffset, forecourt, LOT.parkingLength, Math.PI / 2);
    if (model === 'brick-shop') {
      place('refuse-bin', -width / 2, forecourt, LOT.binWidth);
      place('delivery-box', width / 2, forecourt, LOT.boxWidth);
    }
    if (model === 'abandoned-building') {
      for (const side of [-1, 1]) place('cone', side * (width / 2 - LOT.fixtureInset), forecourt, LOT.coneWidth);
    }
  });
  return { remaining, placements, paving };
}
