import { M } from '../dmath.ts';
import { lerp } from '../math.ts';
import { mulberry32 as seededRandom } from '../rng.ts';
import { hillsHeightAt } from './mound-height.ts';
import { onAnyRoad } from './roads.ts';
import type { WorldLayout } from './world.ts';
import type { TreeSpot } from './town-planting.ts';

export const NORTH_GROVES = {
  seedSalt: 4817,
  west: -780,
  east: 960,
  spacing: 46,
  wander: 17,
  rows: [
    { near: -668, far: -694, share: 0.42, trees: [1, 3], spread: 7 },
    { near: -706, far: -748, share: 0.78, trees: [3, 8], spread: 15 },
    { near: -772, far: -838, share: 0.92, trees: [4, 9], spread: 20 },
  ],
  size: [0.72, 1.22],
  canopy: [3.4, 5.8],
  trunkGap: 6.2,
  canopyOverlap: 0.72,
  roadGap: 13,
  blockGap: 10,
  sink: 0.06,
} as const;

const between = (random: () => number, [low, high]: readonly [number, number]): number => lerp(low, high, random());

export function plantNorthGroves(world: WorldLayout): TreeSpot[] {
  const trees: TreeSpot[] = [];
  const random = seededRandom(world.map.seed + NORTH_GROVES.seedSalt);
  const gap = NORTH_GROVES.blockGap, buildings = world.blocks.filter(({ minZ }) => minZ < NORTH_GROVES.rows[0].near + NORTH_GROVES.rows[0].spread + gap);
  for (const row of NORTH_GROVES.rows) {
    for (let at = NORTH_GROVES.west; at <= NORTH_GROVES.east; at += NORTH_GROVES.spacing) {
      const cx = at + (random() * 2 - 1) * NORTH_GROVES.wander, cz = lerp(row.near, row.far, random());
      const planted = random() < row.share, count = Math.round(between(random, row.trees));
      for (let i = 0; i < count; i++) {
        const angle = random() * M.PI * 2, reach = Math.sqrt(random()) * row.spread;
        const x = cx + M.sin(angle) * reach * 1.4, z = cz + M.cos(angle) * reach;
        const size = between(random, NORTH_GROVES.size), canopyRadius = between(random, NORTH_GROVES.canopy);
        const kind = random() < 0.5 ? 'broadleaf' : 'broadleaf-compact';
        if (!planted || onAnyRoad(world.index, x, z, NORTH_GROVES.roadGap)) continue;
        if (buildings.some((block) => x > block.minX - gap && x < block.maxX + gap && z > block.minZ - gap && z < block.maxZ + gap)) continue;
        if (trees.some((other) => M.hypot(other.x - x, other.z - z)
          < Math.max(NORTH_GROVES.trunkGap, ((other.canopyRadius ?? 0) + canopyRadius) * NORTH_GROVES.canopyOverlap))) continue;
        trees.push({ x, z, y: hillsHeightAt(world.mounds, x, z) - NORTH_GROVES.sink, size, kind, canopyRadius });
      }
    }
  }
  return trees;
}
