import { M } from '../dmath.ts';
import { lerp } from '../math.ts';
import { mulberry32 as seededRandom } from '../rng.ts';
import { cityLotPaved } from './city-lots.ts';
import { insideRect } from './grocery.ts';
import { hillsHeightAt } from './mound-height.ts';
import type { Bounds } from './neighborhoods.ts';
import { onParkPath } from './park-paths.ts';
import { onAnyRoad } from './roads.ts';
import { gathered, inside, spotBounds } from './town-groves.ts';
import type { TreeSpot } from './town-planting.ts';
import type { WorldLayout } from './world.ts';

export const LAWN_TREES = {
  seedSalt: 51407,
  spacing: 9,
  tries: 4,
  share: 0.65,
  size: [0.6, 0.92],
  canopy: [2.2, 3.4],
  trunkGap: 6.4,
  canopyOverlap: 0.8,
  roadGap: 6.2,
  yardGap: 1.7,
  yardReach: 13,
  wallGap: 5,
  pavingGap: 2.6,
  trailGap: 2.4,
  solidGap: 1.8,
  steepest: 0.4,
  sink: 0.06,
} as const;

const L = LAWN_TREES;

export function plantLawnTrees(world: WorldLayout, standing: readonly TreeSpot[], solids: readonly Bounds[], reserved: (x: number, z: number) => boolean): TreeSpot[] {
  const yards = world.houseLots.map(({ yard }) => yard), trees: TreeSpot[] = [];
  if (yards.length === 0) return trees;
  const random = seededRandom(world.map.seed + L.seedSalt);
  const homes = gathered(yards, L.yardReach, (yard) => yard), walls = gathered(world.blocks, L.wallGap, (block) => block);
  const near = gathered(standing, L.canopy[1] * 3, spotBounds), solid = gathered(solids, L.solidGap, (bounds) => bounds);
  const land = yards.reduce((all, yard) => ({ minX: Math.min(all.minX, yard.minX), maxX: Math.max(all.maxX, yard.maxX), minZ: Math.min(all.minZ, yard.minZ), maxZ: Math.max(all.maxZ, yard.maxZ) }));
  const fits = (x: number, z: number, canopyRadius: number): boolean => {
    const around = homes(x, z), crowded = (other: TreeSpot): boolean => M.hypot(other.x - x, other.z - z) < Math.max(L.trunkGap, ((other.canopyRadius ?? 0) + canopyRadius) * L.canopyOverlap);
    if (!around.some((yard) => inside(yard, x, z, L.yardReach)) || around.some((yard) => inside(yard, x, z, L.yardGap))) return false;
    if (onAnyRoad(world.index, x, z, L.roadGap) || near(x, z).some(crowded) || trees.some(crowded) || reserved(x, z)) return false;
    if (solid(x, z).some((bounds) => inside(bounds, x, z, L.solidGap)) || walls(x, z).some((block) => inside(block, x, z, L.wallGap))) return false;
    if (onParkPath(world.trails, x, z, L.trailGap) || cityLotPaved(world.cityLots, x, z, L.pavingGap) || (world.grocery && insideRect(world.grocery.site, x, z, L.pavingGap))) return false;
    return hillsHeightAt(world.mounds, x, z) <= L.steepest;
  };
  for (let gx = land.minX - L.yardReach; gx < land.maxX + L.yardReach; gx += L.spacing) {
    for (let gz = land.minZ - L.yardReach; gz < land.maxZ + L.yardReach; gz += L.spacing) {
      if (random() >= L.share) continue;
      const size = lerp(...L.size, random()), canopyRadius = lerp(...L.canopy, random()), kind = random() < 0.5 ? 'broadleaf' : 'broadleaf-compact';
      for (let i = 0; i < L.tries; i++) {
        const x = gx + (random() - 0.5) * L.spacing, z = gz + (random() - 0.5) * L.spacing;
        if (!fits(x, z, canopyRadius)) continue;
        trees.push({ x, z, y: hillsHeightAt(world.mounds, x, z) - L.sink, size, kind, canopyRadius });
        break;
      }
    }
  }
  return trees;
}
