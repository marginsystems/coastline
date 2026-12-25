import { M } from '../dmath.ts';
import { lerp } from '../math.ts';
import { mulberry32 as seededRandom } from '../rng.ts';
import { cityLotPaved } from './city-lots.ts';
import { insideRect } from './grocery.ts';
import { hillsHeightAt } from './mound-height.ts';
import type { Bounds } from './neighborhoods.ts';
import { onParkPath } from './park-paths.ts';
import { onParkGround, PARK_GROUNDS } from './park-grounds.ts';
import { onAnyRoad } from './roads.ts';
import type { TreeSpot } from './town-planting.ts';
import { blockCellKey, WORLD_CELL_METRES } from './world-grid.ts';
import type { WorldLayout } from './world.ts';

export const TOWN_GROVES = {
  seedSalt: 90173,
  land: { minX: -392, maxX: 1372, minZ: -628, maxZ: 516 },
  courts: [{ minX: 2, maxX: 96, minZ: 122, maxZ: 222 }],
  spacing: 27,
  wander: 8,
  share: 0.8,
  trees: [3, 7],
  spread: 11.5,
  size: [0.78, 1.28],
  canopy: [3.6, 6],
  trunkGap: 6.4,
  canopyOverlap: 0.74,
  roadGap: 14.5,
  wallGap: 6.5,
  yardGap: 1.6,
  pavingGap: 2.6,
  apronGap: 5,
  trailGap: 2.4,
  solidGap: 2.2,
  meadow: 25,
  sink: 0.06,
} as const;

const G = TOWN_GROVES;
const between = (random: () => number, [low, high]: readonly [number, number]): number => lerp(low, high, random());

export const inside = ({ minX, maxX, minZ, maxZ }: Bounds, x: number, z: number, gap: number): boolean => x > minX - gap && x < maxX + gap && z > minZ - gap && z < maxZ + gap;

const cellOf = (metres: number): number => Math.floor(metres / WORLD_CELL_METRES);

export function gathered<T>(items: readonly T[], gap: number, bounds: (item: T) => Bounds): (x: number, z: number) => readonly T[] {
  const cells = new Map<number, T[]>();
  for (const item of items) {
    const { minX, maxX, minZ, maxZ } = bounds(item);
    for (let i = cellOf(minX - gap); i <= cellOf(maxX + gap); i++) for (let j = cellOf(minZ - gap); j <= cellOf(maxZ + gap); j++) {
      const key = blockCellKey(i, j), held = cells.get(key);
      if (held) held.push(item);
      else cells.set(key, [item]);
    }
  }
  return (x, z) => cells.get(blockCellKey(cellOf(x), cellOf(z))) ?? [];
}

export const spotBounds = ({ x, z }: TreeSpot): Bounds => ({ minX: x, maxX: x, minZ: z, maxZ: z });

function openLand(world: WorldLayout, x: number, z: number): boolean {
  if (!inside(G.land, x, z, 0) || G.courts.some((court) => inside(court, x, z, 0)) || onAnyRoad(world.index, x, z, G.roadGap)) return false;
  if (world.map.parks.some(([cx, cz]) => M.hypot(x - cx, z - cz) < G.meadow)) return false;
  if (onParkPath(world.trails, x, z, G.trailGap) || onParkGround(world.parkGrounds, x, z, PARK_GROUNDS.treeGap) || cityLotPaved(world.cityLots, x, z, G.pavingGap)) return false;
  if (world.grocery && insideRect(world.grocery.site, x, z, G.pavingGap)) return false;
  return true;
}

export function plantTownGroves(world: WorldLayout, standing: readonly TreeSpot[], solids: readonly Bounds[], reserved: (x: number, z: number) => boolean): TreeSpot[] {
  const trees: TreeSpot[] = [], random = seededRandom(world.map.seed + G.seedSalt);
  const near = gathered(standing, G.canopy[1] * 2, spotBounds), solid = gathered(solids, G.solidGap, (bounds) => bounds), yards = gathered(world.houseLots, G.yardGap, ({ yard }) => yard), walls = gathered(world.blocks, G.wallGap, (block) => block);
  for (let gx = G.land.minX + G.spacing / 2; gx < G.land.maxX; gx += G.spacing) {
    for (let gz = G.land.minZ + G.spacing / 2; gz < G.land.maxZ; gz += G.spacing) {
      const cx = gx + (random() * 2 - 1) * G.wander, cz = gz + (random() * 2 - 1) * G.wander;
      const planted = random() < G.share, count = Math.round(between(random, G.trees));
      for (let i = 0; i < count; i++) {
        const angle = random() * M.PI * 2, reach = Math.sqrt(random()) * G.spread;
        const x = cx + M.sin(angle) * reach, z = cz + M.cos(angle) * reach;
        const size = between(random, G.size), canopyRadius = between(random, G.canopy), kind = random() < 0.5 ? 'broadleaf' : 'broadleaf-compact';
        const crowded = (other: TreeSpot): boolean => M.hypot(other.x - x, other.z - z) < Math.max(G.trunkGap, ((other.canopyRadius ?? 0) + canopyRadius) * G.canopyOverlap);
        if (!planted || near(x, z).some(crowded) || yards(x, z).some(({ yard }) => inside(yard, x, z, G.yardGap))) continue;
        if (solid(x, z).some((bounds) => inside(bounds, x, z, G.solidGap)) || walls(x, z).some((block) => inside(block, x, z, G.wallGap)) || reserved(x, z) || trees.some(crowded) || !openLand(world, x, z)) continue;
        trees.push({ x, z, y: hillsHeightAt(world.mounds, x, z) - G.sink, size, kind, canopyRadius });
      }
    }
  }
  return trees;
}
