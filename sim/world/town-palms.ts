import { M } from '../dmath.ts';
import { mulberry32 as seededRandom } from '../rng.ts';
import { NEIGHBORHOOD, onHousePaving } from './neighborhoods.ts';
import { cityLotPaved } from './city-lots.ts';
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

const MAIN_GROVE = {
  map: 'malibu',
  minCurb: 1.5,
  minSeparation: 10,
  outerRow: 370,
  neighborRadius: 29,
  rootDepth: 0.08,
  sites: [
    { x: -10.87, z: 181.9, yaw: 2.51, leanX: 0.038, leanZ: 0.078, scale: 0.87 },
    { x: 10.74, z: 187.7, yaw: -0.78, leanX: 0.045, leanZ: 0.079, scale: 0.91 },
    { x: -10.81, z: 158.55, yaw: 3.39, leanX: -0.055, leanZ: 0.084, scale: 1 },
    { x: 10.94, z: 168.2, yaw: 0.27, leanX: -0.021, leanZ: 0.081, scale: 0.8 },
    { x: -10.76, z: 141.7, yaw: 4.31, leanX: -0.044, leanZ: 0.083, scale: 0.8 },
    { x: 10.85, z: 145.2, yaw: 1.15, leanX: -0.05, leanZ: 0.081, scale: 0.98 },
  ],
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
  readonly bed?: { readonly x: number; readonly z: number };
}

function regroupPalms(world: World, spots: PalmSpot[], blocked: (x: number, z: number, clearance: number) => boolean) {
  if (world.map.id !== MAIN_GROVE.map) return spots;
  const separation = MAIN_GROVE.minSeparation ** 2;
  const reach = MAIN_GROVE.neighborRadius ** 2;
  function density(spot: PalmSpot) {
    if (Math.abs(spot.x) < MAIN_GROVE.outerRow) return 0;
    let count = 0;
    for (const other of spots) {
      if (other !== spot && (spot.x - other.x) ** 2 + (spot.z - other.z) ** 2 < reach) count++;
    }
    return count;
  }
  for (const site of MAIN_GROVE.sites) {
    if (blocked(site.x, site.z, MAIN_GROVE.minCurb)) continue;
    if (spots.some(p => (p.x - site.x) ** 2 + (p.z - site.z) ** 2 < separation)) continue;
    let best = 1, slot = -1;
    spots.forEach((spot, i) => {
      const neighbors = density(spot);
      if (neighbors <= best) return;
      best = neighbors;
      slot = i;
    });
    const donor = spots[slot];
    if (!donor) break;
    spots[slot] = { ...site, bed: { x: donor.x, z: donor.z }, tint: donor.tint, y: groundHeight(world, site.x, site.z) - MAIN_GROVE.rootDepth };
  }
  return spots;
}

function avenuePalms(world: World): PalmSpot[] {
  const random = seededRandom(world.map.seed ^ NEIGHBORHOOD.seed);
  const spots: PalmSpot[] = [];
  for (const road of world.roads) {
    if (!road.residential) continue;
    const step = Math.round(NEIGHBORHOOD.palmSpacing / road.spacing);
    for (let i = Math.floor(step / 2); i < road.samples.length - 2; i += step) {
      const sample = roadSample(road, i);
      if (Math.abs(sample.tz) < Math.abs(sample.tx)) continue;
      for (const side of [-1, 1] as const) {
        const lateral = side * (road.halfWidth + NEIGHBORHOOD.sidewalk + NEIGHBORHOOD.palmSetback);
        const x = sample.x + sample.nx * lateral, z = sample.z + sample.nz * lateral, scale = between(random, ...TOWN_PALMS.scaleRange);
        const yaw = random() * M.PI * 2, leanX = between(random, -TOWN_PALMS.leanMax, TOWN_PALMS.leanMax) / 2, tint = between(random, 0.88, 1.08);
        if (onAnyRoad(world.index, x, z, NEIGHBORHOOD.sidewalk - 0.6) || onHousePaving(world.houseLots, x, z, NEIGHBORHOOD.palmPadClearance - NEIGHBORHOOD.driveWidth / 2)) continue;
        spots.push({ x, y: groundHeight(world, x, z) - MAIN_GROVE.rootDepth, z, yaw, leanX, leanZ: -leanX, scale, tint });
      }
    }
  }
  return spots;
}

export const planPalmSpots = (world: World): PalmSpot[] => [...planDowntownPalms(world), ...avenuePalms(world)];

function planDowntownPalms(world: World): PalmSpot[] {
  const random = seededRandom(world.map.seed ^ TOWN_PALMS.seed);
  const spots: PalmSpot[] = [];
  const placed = (x: number, z: number, minGap: number): boolean =>
    spots.some((other) => (other.x - x) ** 2 + (other.z - z) ** 2 < minGap * minGap);
  const blocked = (x: number, z: number, clearance = TOWN.sidewalkWidth + 0.8): boolean => {
    if (onAnyRoad(world.index, x, z, clearance)) return true;
    for (const idx of blocksNear(world, x, z, 2.2)) {
      const block = world.blocks[idx];
      if (block && x >= block.minX - 1.9 && x <= block.maxX + 1.9 && z >= block.minZ - 1.9 && z <= block.maxZ + 1.9) return true;
    }
    for (const garage of world.garages) {
      if ((garage.x - x) ** 2 + (garage.z - z) ** 2 < 14 * 14) return true;
    }
    if (world.grocery && insideRect(world.grocery.lot, x, z, 2)) return true;
    if (cityLotPaved(world.cityLots, x, z, 1)) return true;
    return false;
  };
  for (const road of world.roads) {
    if (road.kind !== 'street' || road.residential) continue;
    const step = Math.max(1, Math.round(TOWN_PALMS.spacing / road.spacing));
    for (let i = Math.floor(step * 0.45); i < road.samples.length - 2; i += step) {
      const sample = roadSample(road, i);
      for (const side of [-1, 1] as const) {
        const extra = between(random, ...TOWN_PALMS.lotDepth);
        const lateral = side * (road.halfWidth + TOWN.sidewalkWidth + TOWN_PALMS.setback + extra * (random() < 0.65 ? 0.25 : 1));
        const x = sample.x + sample.nx * lateral + sample.tx * between(random, -3.5, 3.5);
        const z = sample.z + sample.nz * lateral + sample.tz * between(random, -3.5, 3.5);
        if (blocked(x, z) || placed(x, z, 11)) continue;
        const y = groundHeight(world, x, z) - MAIN_GROVE.rootDepth;
        if (y < -0.15) continue;
        spots.push({
          x, y, z,
          yaw: random() * M.PI * 2,
          leanX: between(random, -TOWN_PALMS.leanMax, TOWN_PALMS.leanMax),
          leanZ: between(random, -TOWN_PALMS.leanMax, TOWN_PALMS.leanMax),
          scale: between(random, ...TOWN_PALMS.scaleRange),
          tint: between(random, 0.88, 1.08),
        });
        if (spots.length >= TOWN_PALMS.maxInstances) return regroupPalms(world, spots, blocked);
      }
    }
  }
  return regroupPalms(world, spots, blocked);
}
