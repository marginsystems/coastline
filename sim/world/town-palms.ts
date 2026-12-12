import { M } from '../dmath.ts';
import { mulberry32 as seededRandom } from '../rng.ts';
import { insideRect } from './grocery.ts';
import { onAnyRoad, roadSample } from './roads.ts';
import { TOWN } from './town.ts';
import { blocksNear, groundHeight, type PlacementWorld as World } from './world.ts';

const between = (random: () => number, low: number, high: number): number => low + (high - low) * random();

export const TOWN_PALMS = {
  url: 'models/malibu-palm.glb',
  spacing: 24,
  setback: 2.35,
  lotDepth: [4.2, 11.5],
  scaleRange: [0.88, 1.34],
  leanMax: 0.085,
  drawReach: 280,
  refreshMetres: 14,
  maxInstances: 160,
  swayAmplitude: 0.22,
  swayFrequency: 1.55,
  seed: 917,
} as const;

export interface PalmSpot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly leanX: number;
  readonly leanZ: number;
  readonly scale: number;
  readonly tint: number;
}

export function planPalmSpots(world: World): PalmSpot[] {
  const random = seededRandom(world.map.seed ^ TOWN_PALMS.seed);
  const spots: PalmSpot[] = [];
  const placed = (x: number, z: number, minGap: number): boolean =>
    spots.some((other) => (other.x - x) ** 2 + (other.z - z) ** 2 < minGap * minGap);
  const blocked = (x: number, z: number): boolean => {
    if (onAnyRoad(world.index, x, z, TOWN.sidewalkWidth + 0.8)) return true;
    for (const idx of blocksNear(world, x, z, 2.2)) {
      const block = world.blocks[idx];
      if (block && x >= block.minX - 1.9 && x <= block.maxX + 1.9 && z >= block.minZ - 1.9 && z <= block.maxZ + 1.9) return true;
    }
    for (const garage of world.garages) {
      if ((garage.x - x) ** 2 + (garage.z - z) ** 2 < 14 * 14) return true;
    }
    if (world.grocery && insideRect(world.grocery.lot, x, z, 2)) return true;
    return false;
  };
  for (const road of world.roads) {
    if (road.kind !== 'street') continue;
    const step = Math.max(1, Math.round(TOWN_PALMS.spacing / road.spacing));
    for (let i = Math.floor(step * 0.45); i < road.samples.length - 2; i += step) {
      const sample = roadSample(road, i);
      for (const side of [-1, 1] as const) {
        const extra = between(random, ...TOWN_PALMS.lotDepth);
        const lateral = side * (road.halfWidth + TOWN.sidewalkWidth + TOWN_PALMS.setback + extra * (random() < 0.65 ? 0.25 : 1));
        const x = sample.x + sample.nx * lateral + sample.tx * between(random, -3.5, 3.5);
        const z = sample.z + sample.nz * lateral + sample.tz * between(random, -3.5, 3.5);
        if (blocked(x, z) || placed(x, z, 11)) continue;
        const y = groundHeight(world, x, z) - 0.08;
        if (y < -0.15) continue;
        spots.push({
          x, y, z,
          yaw: random() * M.PI * 2,
          leanX: between(random, -TOWN_PALMS.leanMax, TOWN_PALMS.leanMax),
          leanZ: between(random, -TOWN_PALMS.leanMax, TOWN_PALMS.leanMax),
          scale: between(random, ...TOWN_PALMS.scaleRange),
          tint: between(random, 0.88, 1.08),
        });
        if (spots.length >= TOWN_PALMS.maxInstances) return spots;
      }
    }
  }
  return spots;
}
