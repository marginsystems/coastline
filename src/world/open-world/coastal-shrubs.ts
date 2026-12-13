import * as THREE from 'three';
import { plantedBorder } from './garden-border.ts';
import { gardenShrubs } from './garden-shrubs.ts';
import { setbackFoliage } from './setback-foliage.ts';
import { softFootprint } from './setback-planting.ts';
import { insideRect } from '../../../sim/world/grocery.ts';
import { onAnyRoad, roadSample, ROADS } from '../../../sim/world/roads.ts';
import { TOWN } from '../../../sim/world/town.ts';
import { blocksNear, groundHeight, type World } from '../../../sim/world/world.ts';
import { between, seededRandom } from '../random.ts';
import { planPalmSpots } from './town-palms.ts';

export const COASTAL_SHRUBS = {
  spacing: 10,
  setback: 1.05,
  scaleRange: [0.80, 1.32],
  maxInstances: 300,
  width: 0.80, minWidth: 0.47, height: 0.92, heightLimit: 1.45, flowerTint: 0.94, silverTint: 1.05,
  seed: 3341,
} as const;

export interface ShrubSpot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly tint: number;
}

export function planCoastalShrubs(world: World): ShrubSpot[] {
  const random = seededRandom(world.map.seed ^ COASTAL_SHRUBS.seed);
  const spots: ShrubSpot[] = [];
  const nearExisting = (x: number, z: number, gap: number): boolean =>
    spots.some((other) => (other.x - x) ** 2 + (other.z - z) ** 2 < gap * gap);
  const blocked = (x: number, z: number): boolean => {
    if (onAnyRoad(world.index, x, z, TOWN.sidewalkWidth - ROADS.kerbWidth + 0.4)) return true;
    for (const idx of blocksNear(world, x, z, 2.4)) {
      const block = world.blocks[idx];
      if (block && x >= block.minX - 1.4 && x <= block.maxX + 1.4 && z >= block.minZ - 1.4 && z <= block.maxZ + 1.4) return true;
    }
    for (const garage of world.garages) {
      if ((garage.x - x) ** 2 + (garage.z - z) ** 2 < 11.5 * 11.5) return true;
    }
    if (world.grocery && insideRect(world.grocery.lot, x, z, 1.8)) return true;
    return false;
  };
  const tryPush = (x: number, z: number, minGap: number): void => {
    if (spots.length >= COASTAL_SHRUBS.maxInstances) return;
    if (blocked(x, z) || nearExisting(x, z, minGap)) return;
    const y = groundHeight(world, x, z);
    if (y < -0.08 || y > 1.2) return;
    spots.push({
      x, y: y - 0.04, z,
      yaw: random() * Math.PI * 2,
      scale: between(random, ...COASTAL_SHRUBS.scaleRange),
      tint: between(random, 0.86, 1.12),
    });
  };

  for (const palm of planPalmSpots(world)) {
    const angle = random() * Math.PI * 2;
    const dist = between(random, 1.05, 1.85);
    const bed = palm.bed ?? palm;
    tryPush(bed.x + Math.cos(angle) * dist, bed.z + Math.sin(angle) * dist, 2.8);
  }

  for (const road of world.roads) {
    if (road.kind !== 'street') continue;
    const step = Math.max(1, Math.round(COASTAL_SHRUBS.spacing / road.spacing));
    for (let i = 3; i < road.samples.length - 3; i += step) {
      const sample = roadSample(road, i);
      for (const side of [-1, 1] as const) {
        const lateral = side * (road.halfWidth + TOWN.sidewalkWidth + COASTAL_SHRUBS.setback + between(random, 0.1, 1.8));
        const x = sample.x + sample.nx * lateral + sample.tx * between(random, -2.0, 2.0);
        const z = sample.z + sample.nz * lateral + sample.tz * between(random, -2.0, 2.0);
        tryPush(x, z, 4.2);
      }
    }
  }
  return spots;
}

export function buildCoastalShrubs(world: World) {
  const group = new THREE.Group();
  group.name = 'Malibu sage and bougainvillea';
  const spots = planCoastalShrubs(world);
  const d = COASTAL_SHRUBS;
  const crowns = spots.flatMap(spot => {
    const { x, z, tint, scale } = spot;
    let width = d.width * scale;
    if (!softFootprint(world, x, z, width)) {
      width = d.minWidth;
      if (!softFootprint(world, x, z, width)) return [];
    }
    const matrix = new THREE.Matrix4().makeRotationY(spot.yaw);
    matrix.scale(new THREE.Vector3(width, Math.min(scale * d.height, width * d.heightLimit), width));
    matrix.setPosition(x, spot.y, z);
    const kind = tint < d.flowerTint ? 1 : tint < d.silverTint ? 2 : 3;
    return [{ matrix, radius: width, kind }];
  });
  const beds = setbackFoliage(world, [...crowns, ...gardenShrubs(world)]);
  group.add(beds.mesh);
  const border = plantedBorder(world);
  if (border) group.add(border.mesh);
  return {
    group, spots,
    update(x: number, z: number, seconds: number, density = 1) {
      beds.update(x, z, density, seconds);
      border?.update(x, z, seconds, density);
    },
    dispose() {
      beds.dispose();
      border?.dispose();
    },
  };
}
