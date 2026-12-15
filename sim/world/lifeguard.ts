import { M } from '../dmath.ts';
import { mulberry32 as seededRandom } from '../rng.ts';
import { onAnyRoad } from './roads.ts';
import { blocksNear, sandStartAt, sandSurfaceHeight, shoreAt, type PlacementWorld } from './world.ts';
import type { BeachAccess } from './beach-access.ts';
import type { DoorInput } from './doors.ts';
import type { LoosePart, LooseProp } from './loose-props.ts';
import type { SurfRackSpot } from './malibu-surf-props.ts';

const between = (random: () => number, low: number, high: number) => low + (high - low) * random();

export const LIFEGUARD_PROPS = {
  modelUrl: 'models/malibu-lifeguard-stand.glb',
  shoreSetback: 26,
  minSpacing: 85,
  drawReach: 320,
  refreshMetres: 14,
  maxInstances: 14,
  sinkIntoSand: 0.05,
  seed: 9173,
  halfWidth: 2.1, offset: 0.71, halfLength: 1.625, height: 4.32,
  posts: [-1.05, 1.05], rows: [-1.05, 1.15],
  stairs: 7, rise: 0.255, tread: 0.21, foot: 2.64, stairsZ: -1.04,
} as const;

export interface LifeguardSpot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly prop: LooseProp;
}

function stand(x: number, y: number, z: number, yaw: number, scale: number): LooseProp {
  const p = LIFEGUARD_PROPS;
  const parts: LoosePart[] = [];
  const add = (u: number, h: number, v: number, width: number, height: number, depth: number) => {
    parts.push({ x: (u - p.offset) * scale, y: (h - p.height / 2) * scale, z: v * scale, size: [width * scale, height * scale, depth * scale] });
  };
  for (const u of p.posts) {
    for (const v of p.rows) add(u, 0.85, v, 0.16, 1.7, 0.16);
    add(u, 0.93, 0.05, 0.09, 1.03, 1.99);
  }
  add(0, 0.93, 1.15, 1.91, 1.03, 0.09);
  add(0, 1.68, -0.04, 2.64, 0.22, 2.94);
  add(0, 2.79, 1.21, 2.09, 2.02, 0.14);
  add(-0.98, 2.79, 0.32, 0.14, 2.02, 1.76);
  add(0.98, 2.79, 0.32, 0.14, 2.02, 1.76);
  add(-0.69, 2.79, -0.57, 0.72, 2.02, 0.14);
  add(0.69, 2.79, -0.57, 0.72, 2.02, 0.14);
  add(0, 3.66, -0.57, 0.68, 0.28, 0.14);
  add(0, 4.01, 0, 2.78, 0.62, 3.2);
  add(0, 2.23, -1.48, 2.56, 0.88, 0.17);
  for (let i = 0; i < p.stairs; i++) {
    const top = (i + 1) * p.rise;
    add(p.foot - i * p.tread, top - p.rise / 2, p.stairsZ, 0.25, p.rise, 0.72);
  }
  return { kind: 'loose', model: 'lifeguard', parts, yaw, y, height: p.height * scale,
    x: x + p.offset * scale * M.cos(yaw), z: z - p.offset * scale * M.sin(yaw),
    halfWidth: p.halfWidth * scale, halfLength: p.halfLength * scale };
}

export function planLifeguardTowers(world: PlacementWorld, access: readonly BeachAccess[], surfRacks: readonly SurfRackSpot[]): LifeguardSpot[] {
  const random = seededRandom(world.map.seed ^ LIFEGUARD_PROPS.seed);
  const spots: LifeguardSpot[] = [];

  const blocked = (x: number, z: number): boolean => {
    if (spots.some((other) => (other.x - x) ** 2 + (other.z - z) ** 2 < LIFEGUARD_PROPS.minSpacing ** 2)) return true;
    if (onAnyRoad(world.index, x, z, 10)) return true;
    for (const idx of blocksNear(world, x, z, 7.5)) {
      const block = world.blocks[idx];
      if (block && x >= block.minX - 5.5 && x <= block.maxX + 5.5 && z >= block.minZ - 5.5 && z <= block.maxZ + 5.5) {
        return true;
      }
    }
    if (access.some((route) => Math.abs(x - route.x) < route.width / 2 + 6.5 && z > route.from - 4 && z < route.to + 4)) {
      return true;
    }
    for (const { deck } of world.scenery.cafePatios) {
      if (x >= deck.minX - 7 && x <= deck.maxX + 7 && z >= deck.minZ - 7 && z <= deck.maxZ + 7) return true;
    }
    for (const mound of world.mounds) {
      if (M.hypot(x - mound.x, z - mound.z) < Math.max(mound.rx, mound.rz) + 4.5) return true;
    }
    for (const tree of world.scenery.trees) {
      if ((tree.x - x) ** 2 + (tree.z - z) ** 2 < 4.5 * 4.5) return true;
    }
    for (const sign of world.scenery.beachSigns) {
      if ((sign.x - x) ** 2 + (sign.z - z) ** 2 < 5.5 * 5.5) return true;
    }
    for (const barrel of world.scenery.beachBarrels) {
      if ((barrel.x - x) ** 2 + (barrel.z - z) ** 2 < 5.5 * 5.5) return true;
    }
    if (surfRacks.some((rack) => (rack.x - x) ** 2 + (rack.z - z) ** 2 < 6.5 * 6.5)) return true;
    return false;
  };

  const candidatesX: number[] = [];
  for (const [centre] of world.map.shoreBays ?? []) candidatesX.push(centre);
  for (let x = world.map.bounds.minX + 70; x <= world.map.bounds.maxX - 70; x += 105) candidatesX.push(x);

  for (const x of candidatesX) {
    if (spots.length >= LIFEGUARD_PROPS.maxInstances) break;
    const shore = shoreAt(world.map, x);
    const sandStart = sandStartAt(world, x);
    for (const setback of [LIFEGUARD_PROPS.shoreSetback, 18, 34]) {
      const z = shore - setback;
      if (z <= sandStart + 6 || z >= shore - 12) continue;
      if (blocked(x, z)) continue;
      const yaw = M.PI + between(random, -0.14, 0.14);
      const scale = between(random, 0.96, 1.05);
      const cos = M.cos(yaw);
      const sin = M.sin(yaw);
      const toWorld = (lx: number, lz: number): readonly [number, number] => [
        x + (lx * cos + lz * sin) * scale,
        z + (-lx * sin + lz * cos) * scale,
      ];
      const stairFoot = toWorld(2.85, -1.04);
      if (blocked(stairFoot[0], stairFoot[1])) continue;
      const corners: readonly (readonly [number, number])[] = [
        [x, z],
        toWorld(-1.05, -1.05),
        toWorld(1.05, -1.05),
        toWorld(-1.05, 1.15),
        toWorld(1.05, 1.15),
        stairFoot,
      ];
      let minSand = Infinity;
      for (const [cx, cz] of corners) minSand = Math.min(minSand, sandSurfaceHeight(world, cx, cz));
      if (minSand < -0.15) continue;
      const y = minSand - LIFEGUARD_PROPS.sinkIntoSand;
      spots.push({ x, y, z, yaw, scale, prop: stand(x, y, z, yaw, scale) });
      break;
    }
  }
  return spots;
}

export function lifeguardCabinDoors(spots: readonly LifeguardSpot[]): DoorInput[] {
  return spots.map((spot, idx): DoorInput => {
    const c = M.cos(spot.yaw);
    const s = M.sin(spot.yaw);
    const localZ = -0.57 * spot.scale;
    return {
      tag: `lifeguard:${idx}`,
      ownerProp: spot.prop,
      kind: 'hinged',
      label: 'Lifeguard Cabin Door',
      x: spot.x + localZ * s,
      y: spot.y + 1.79 * spot.scale,
      z: spot.z + localZ * c,
      yaw: spot.yaw + M.PI,
      width: 0.68 * spot.scale,
      height: 1.72 * spot.scale,
      thickness: 0.07,
      hingeSide: -1,
      swingDir: 1,
      interactRadius: 2.2,
      style: 'wood',
      color: 0x3b7290,
      trimColor: 0xf1ede0,
    };
  });
}
