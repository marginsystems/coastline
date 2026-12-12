import { mulberry32 as seededRandom } from '../rng.ts';
import { insideRect } from './grocery.ts';
import { onAnyRoad, ROADS } from './roads.ts';
import { faceToWorld, planShopStreet } from './shopfronts.ts';
import { TOWN } from './town.ts';
import { blocksNear, type PlacementWorld as World } from './world.ts';

const between = (random: () => number, low: number, high: number): number => low + (high - low) * random();

export const COASTAL_PROPS = {
  planterUrl: 'models/malibu-planters.glb',
  minSpacing: 3.4,
  outset: 1.22,
  scaleRange: [0.88, 1.12],
  drawReach: 145,
  refreshMetres: 10,
  maxInstances: 280,
  swayAmplitude: 0.022,
  swayFrequency: 2.3,
  seed: 5113,
} as const;

export interface PlanterSpot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly tint: number;
}

export function planCoastalPlanters(world: World): PlanterSpot[] {
  const random = seededRandom(world.map.seed ^ COASTAL_PROPS.seed);
  const spots: PlanterSpot[] = [];
  const nearExisting = (x: number, z: number): boolean =>
    spots.some((other) => (other.x - x) ** 2 + (other.z - z) ** 2 < COASTAL_PROPS.minSpacing * COASTAL_PROPS.minSpacing);
  const blocked = (x: number, z: number): boolean => {
    if (onAnyRoad(world.index, x, z, -ROADS.kerbWidth + 0.45)) return true;
    for (const idx of blocksNear(world, x, z, 1.2)) {
      const block = world.blocks[idx];
      if (block && x >= block.minX - 0.32 && x <= block.maxX + 0.32 && z >= block.minZ - 0.32 && z <= block.maxZ + 0.32) return true;
    }
    for (const garage of world.garages) {
      if ((garage.x - x) ** 2 + (garage.z - z) ** 2 < 10.5 * 10.5) return true;
    }
    if (world.grocery && insideRect(world.grocery.lot, x, z, 1.8)) return true;
    return false;
  };
  const tryPush = (x: number, z: number, yaw: number): void => {
    if (spots.length >= COASTAL_PROPS.maxInstances) return;
    if (blocked(x, z) || nearExisting(x, z)) return;
    const onWalk = Boolean(onAnyRoad(world.index, x, z, TOWN.sidewalkWidth - ROADS.kerbWidth + 0.1));
    const y = onWalk ? TOWN.curbHeight : 0.055;
    spots.push({
      x, y, z,
      yaw: yaw + between(random, -0.4, 0.4),
      scale: between(random, ...COASTAL_PROPS.scaleRange),
      tint: between(random, 0.90, 1.08),
    });
  };

  const street = planShopStreet(world);
  const units = [...street.units].sort(
    (a, b) => ((a.face.x) ** 2 + (a.face.z + 30) ** 2) - ((b.face.x) ** 2 + (b.face.z + 30) ** 2),
  );
  for (const unit of units) {
    const halfSpan = unit.width / 2 - 0.48;
    if (halfSpan < 1.1) continue;
    for (const side of [-1, 1] as const) {
      const u = unit.u + side * halfSpan;
      const point = faceToWorld(unit.face, u, COASTAL_PROPS.outset);
      const nearPatio = street.patio.some((item) => (item.part.x - point.x) ** 2 + (item.part.z - point.z) ** 2 < 1.35 * 1.35);
      if (nearPatio) continue;
      tryPush(point.x, point.z, unit.face.yaw);
    }
  }
  return spots;
}
