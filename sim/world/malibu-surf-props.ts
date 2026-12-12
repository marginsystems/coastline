import { M } from '../dmath.ts';
import { mulberry32 as seededRandom } from '../rng.ts';
import { insideRect } from './grocery.ts';
import { onAnyRoad, ROADS } from './roads.ts';
import { faceToWorld, planShopStreet } from './shopfronts.ts';
import { curbHeightAt } from './street-edge.ts';
import { townCrossings } from './town.ts';
import { blocksNear, sandStartAt, sandSurfaceHeight, shoreAt, type PlacementWorld as World } from './world.ts';
import type { PlanterSpot } from './coastal-props.ts';

const between = (random: () => number, low: number, high: number): number => low + (high - low) * random();

export const SURF_RACK_PROPS = {
  modelUrl: 'models/malibu-surf-rack.glb',
  outset: 1.45,
  tightOutset: 1.28,
  halfWidth: 0.94,
  halfDepth: 0.33,
  minSpacing: 13,
  surfShopSpacing: 5.5,
  beachSpacing: 24,
  scaleRange: [0.96, 1.08],
  drawReach: 165,
  refreshMetres: 10,
  maxInstances: 115,
  seed: 7321,
} as const;

const COASTAL_SHOP_TYPES = new Set([
  'surf', 'boutique', 'bikes', 'cafe', 'icecream', 'gallery', 'deli',
]);

export interface SurfRackSpot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly tint: number;
}

export function planMalibuSurfRacks(world: World, planters: readonly PlanterSpot[]): SurfRackSpot[] {
  const random = seededRandom(world.map.seed ^ SURF_RACK_PROPS.seed);
  const street = planShopStreet(world);
  const crossings = townCrossings(world);
  const spots: SurfRackSpot[] = [];

  const nearExisting = (x: number, z: number, minGap: number): boolean =>
    spots.some((other) => (other.x - x) ** 2 + (other.z - z) ** 2 < minGap * minGap);

  const footprintBlocked = (x: number, z: number, faceYaw: number, scale: number): boolean => {
    const nx = M.sin(faceYaw);
    const nz = M.cos(faceYaw);
    const tx = M.cos(faceYaw);
    const tz = -M.sin(faceYaw);
    const hw = SURF_RACK_PROPS.halfWidth * scale;
    const hd = SURF_RACK_PROPS.halfDepth * scale;
    const probes: readonly [number, number][] = [
      [x, z],
      [x - tx * hw - nx * hd, z - tz * hw - nz * hd],
      [x + tx * hw - nx * hd, z + tz * hw - nz * hd],
      [x - tx * hw + nx * hd, z - tz * hw + nz * hd],
      [x + tx * hw + nx * hd, z + tz * hw + nz * hd],
    ];
    for (const [px, pz] of probes) {
      if (onAnyRoad(world.index, px, pz, -ROADS.kerbWidth + 0.45)) return true;
      for (const idx of blocksNear(world, px, pz, 1.4)) {
        const block = world.blocks[idx];
        if (block && px >= block.minX - 0.06 && px <= block.maxX + 0.06 && pz >= block.minZ - 0.06 && pz <= block.maxZ + 0.06) {
          return true;
        }
      }
    }
    for (const garage of world.garages) {
      if ((garage.x - x) ** 2 + (garage.z - z) ** 2 < 11 * 11) return true;
    }
    if (world.grocery && insideRect(world.grocery.lot, x, z, 2.2)) return true;
    for (const crossing of crossings) {
      if ((crossing.x - x) ** 2 + (crossing.z - z) ** 2 < 5.2 * 5.2) return true;
    }
    for (const tree of world.scenery.trees) {
      if ((tree.x - x) ** 2 + (tree.z - z) ** 2 < 1.95 * 1.95) return true;
    }
    return false;
  };

  const nearStreetObstacle = (x: number, z: number): boolean => {
    if (street.doors.some((door) => (door.x - x) ** 2 + (door.z - z) ** 2 < 1.75 * 1.75)) return true;
    if (street.patio.some((item) => (item.part.x - x) ** 2 + (item.part.z - z) ** 2 < 1.95 * 1.95)) return true;
    if (planters.some((planter) => (planter.x - x) ** 2 + (planter.z - z) ** 2 < 1.65 * 1.65)) return true;
    return false;
  };

  const tryPlace = (x: number, y: number, z: number, faceYaw: number, minGap: number): boolean => {
    if (spots.length >= SURF_RACK_PROPS.maxInstances) return false;
    const scale = between(random, ...SURF_RACK_PROPS.scaleRange);
    if (nearExisting(x, z, minGap)) return false;
    if (footprintBlocked(x, z, faceYaw, scale)) return false;
    if (nearStreetObstacle(x, z)) return false;
    spots.push({
      x,
      y,
      z,
      yaw: faceYaw + M.PI,
      scale,
      tint: between(random, 0.92, 1.07),
    });
    return true;
  };

  const downtown = world.garages.find((garage) => garage.id === 'downtown') ?? world.garages[0];
  const beachGarage = world.garages.find((garage) => garage.id === 'beach');
  const focalX = downtown ? downtown.x + 15 : 0;
  const focalZ = downtown ? downtown.z - 30 : 190;
  const focalDistance = (x: number, z: number): number => {
    const mainDist = (x - focalX) ** 2 + (z - focalZ) ** 2;
    if (!beachGarage) return mainDist;
    const beachDist = (x - beachGarage.x) ** 2 + (z - beachGarage.z) ** 2;
    return Math.min(mainDist, beachDist);
  };
  const rankedUnits = [...street.units]
    .filter((unit) => COASTAL_SHOP_TYPES.has(unit.type))
    .sort((a, b) => {
      const surfDelta = Number(b.type === 'surf') - Number(a.type === 'surf');
      if (surfDelta !== 0) return surfDelta;
      return focalDistance(a.face.x, a.face.z) - focalDistance(b.face.x, b.face.z);
    });

  for (const unit of rankedUnits) {
    if (spots.length >= SURF_RACK_PROPS.maxInstances - 14) break;
    const minGap = unit.type === 'surf' ? SURF_RACK_PROPS.surfShopSpacing : SURF_RACK_PROPS.minSpacing;
    const displayBays = unit.bays.filter((bay) => bay.role === 'display' && bay.width >= 2.1);
    const candidates = displayBays.length > 0
      ? displayBays.map((bay) => bay.u)
      : unit.width >= 4.2 ? [unit.u - unit.width * 0.28, unit.u + unit.width * 0.28] : [];
    let placed = false;
    for (const outset of [SURF_RACK_PROPS.outset, SURF_RACK_PROPS.tightOutset]) {
      for (const u of candidates) {
        const point = faceToWorld(unit.face, u, outset);
        const y = Math.max(0.055, curbHeightAt(world, point.x, point.z));
        if (tryPlace(point.x, y, point.z, unit.face.yaw, minGap)) {
          placed = true;
          if (unit.type !== 'surf') break;
        }
      }
      if (placed) break;
    }
  }

  for (let x = -180; x <= 180; x += 26) {
    if (spots.length >= SURF_RACK_PROPS.maxInstances) break;
    const z = shoreAt(world.map, x) - 24;
    if (z <= sandStartAt(world, x) + 4) continue;
    if (onAnyRoad(world.index, x, z, 2.5)) continue;
    const y = sandSurfaceHeight(world, x, z);
    if (y < -0.08) continue;
    const beachYaw = M.PI + between(random, -0.22, 0.22);
    tryPlace(x, y - 0.01, z, beachYaw, SURF_RACK_PROPS.beachSpacing);
  }

  return spots;
}
