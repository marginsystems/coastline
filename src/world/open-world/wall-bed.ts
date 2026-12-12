import * as THREE from 'three';
import { buildingFaces, buildingFrontage, inLoadingLane, isProceduralBuilding } from '../../../sim/world/building-facade.ts';
import { faceToWorld, shopUnitsOn } from '../../../sim/world/shopfronts.ts';
import { obstacleBounds } from '../../../sim/world/street-scenery.ts';
import { blocksNear, obstaclesNear, type Block, type World } from '../../../sim/world/world.ts';
import { groundLift } from '../ground-layers.ts';
import { seededRandom } from '../random.ts';
import { softFootprint, type Crown } from './setback-planting.ts';

const WALL = {
  seed: 8241, xHash: 727, zHash: 1381, minSpan: 13, skip: 0.11, broad: 36, middle: 0.23, free: 0.45,
  margin: 0.24, heel: 1.8, endJitter: 2.1, clearance: 0.90, wander: 0.54,
  pitch: 1.37, drift: 0.36, centre: 2.7, maxClump: 7, minClump: 3,
  width: 0.98, spread: 0.60, scale: 0.34, taper: 0.54, reach: 1.05, sink: 0.024,
  leader: 1.45, drop: 0.63, low: 0.47, strip: 1.24, understory: 0.58,
  accent: [3, 0, 2, 0, 1, 2], scatter: 0.52, green: 0.30,
} as const;

export const WALL_REACH = WALL.width + WALL.spread + WALL.clearance + WALL.wander + WALL.strip;

function room(world: World, x: number, z: number, radius: number) {
  const r = radius + WALL.margin;
  const touches = (b: ReturnType<typeof obstacleBounds>) => x >= b.minX - r && x <= b.maxX + r &&
    z >= b.minZ - r && z <= b.maxZ + r;
  for (const index of blocksNear(world, x, z, r)) {
    const block = world.blocks[index];
    if (block && touches(block)) return false;
  }
  for (const index of obstaclesNear(world, x, z, r)) {
    const item = world.scenery.obstacles[index];
    if (item && touches(obstacleBounds(item))) return false;
  }
  return !inLoadingLane(world.loadingLanes, { x, z }, r) && softFootprint(world, x, z, r);
}

export function plantCrown(world: World, bed: Crown[], x: number, z: number, width: number, height: number, kind: number, yaw: number) {
  const radius = width * WALL.reach;
  if (!room(world, x, z, radius)) return;
  const matrix = new THREE.Matrix4().makeRotationY(yaw);
  matrix.scale(new THREE.Vector3(width, height, width));
  matrix.setPosition(x, groundLift('terrain') - WALL.sink, z);
  bed.push({ matrix, radius, kind });
}

export function wallBed(world: World, block: Block): Crown[] {
  const bed: Crown[] = [];
  if (!isProceduralBuilding(block) || world.hospitals.has(block)) return bed;
  if (block.kind !== 'tower' && block.kind !== 'shop' && block.kind !== 'office') return bed;
  const building = buildingFrontage(world, block);
  const seed = Math.round(building.x * WALL.xHash) ^ Math.round(building.z * WALL.zHash) ^ WALL.seed;
  for (const [quarter, face] of buildingFaces(building).entries()) {
    if (face.face !== 'side' || face.span < WALL.minSpan || shopUnitsOn(world, block, quarter)?.length) continue;
    const rand = seededRandom(seed + quarter);
    const plane = { x: building.x, z: building.z, yaw: face.yaw };
    const plant = (u: number, d: number, width: number, height: number, kind: number) => {
      const { x, z } = faceToWorld(plane, u, d + face.depth / 2);
      plantCrown(world, bed, x, z, width, height, kind, rand() * Math.PI * 2);
    };
    if (face.span >= WALL.broad && rand() > WALL.free) {
      const start = (rand() - 0.5) * face.span * WALL.middle;
      const n = WALL.minClump + Math.floor(WALL.minClump * rand());
      for (let k = 0; k < n; k++) {
        const width = WALL.width + WALL.spread * rand();
        const u = start + (k - (n - 1) / 2) * WALL.pitch;
        plant(u, width + WALL.clearance + WALL.wander * rand(), width, WALL.leader + WALL.drop * rand(), k % 2 ? 3 : 0);
      }
    }
    for (const side of [-1, 1]) {
      if (rand() < WALL.skip) continue;
      const kind = WALL.accent[Math.floor(rand() * WALL.accent.length)] ?? 0;
      const count = WALL.minClump + Math.floor(rand() * (WALL.maxClump - WALL.minClump + 1));
      const start = face.span / 2 - WALL.heel - rand() * WALL.endJitter;
      for (let i = 0; i < count; i++) {
        const u = start - i * WALL.pitch - WALL.drift * rand();
        if (u < WALL.centre) break;
        const profile = Math.sin(Math.PI * (i + 1) / (count + 1));
        const width = WALL.width + WALL.spread * rand();
        const d = width + WALL.clearance + WALL.wander * rand();
        const height = WALL.leader * profile + WALL.drop * rand();
        plant(side * u, d, width, height, rand() < WALL.green ? 0 : kind);
        if (rand() < WALL.scatter) {
          const foot = WALL.taper + WALL.scale * rand();
          plant(side * (u - foot), d + WALL.strip, foot, WALL.low + rand() * WALL.understory, 0);
        }
      }
    }
  }
  return bed;
}
