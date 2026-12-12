import { M } from '../dmath.ts';
import { createRng } from '../rng.ts';
import { onAnyRoad } from './roads.ts';
import { sandStartAt, sandSurfaceHeight, shoreAt, type WorldLayout } from './world.ts';

const BARREL = {
  seed: 1409,
  spacing: [48, 82],
  fromVerge: [4, 10],
  minBeach: 28,
  swash: 12,
  pairShare: 0.3,
  pairGap: [0.8, 1.0],
  placementRadius: 0.32,
  radius: 0.323,
  height: 0.892,
  roadMargin: 2.5,
  blockMargin: 1.5,
  houseClearance: 14,
  sink: 0.05,
  lean: 0.05,
  tint: [0.82, 1.05],
} as const;

export const BARREL_FALL = {
  seconds: 0.4,
  breakSpeed: 6.8,
  retainedSpeed: 0.8,
  impactDamage: 0.18,
  skid: 0.52,
  reach: 1.5,
} as const;

export interface BeachBarrel {
  readonly kind: 'beach-barrel';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly height: number;
  readonly yaw: number;
  readonly leanX: number;
  readonly leanZ: number;
  readonly tint: number;
}

export interface BarrelFall {
  readonly slide?: import('./detached.ts').Slide;
  readonly x: number;
  readonly z: number;
  elapsed: number;
}

export function planBeachBarrels(world: WorldLayout): BeachBarrel[] {
  const random = createRng(world.map.seed + BARREL.seed);
  const { minX, maxX } = world.map.bounds;
  const barrels: BeachBarrel[] = [];
  const openBeach = (x: number, verge: number, shore: number): boolean => {
    const margin = BARREL.houseClearance;
    return !world.blocks.some((block) => x > block.minX - margin && x < block.maxX + margin && block.maxZ > verge - margin && block.minZ < shore);
  };
  const place = (x: number, z: number): void => {
    if (onAnyRoad(world.index, x, z, BARREL.roadMargin + BARREL.placementRadius) || z >= shoreAt(world.map, x) - BARREL.swash) return;
    const margin = BARREL.blockMargin + BARREL.placementRadius;
    if (world.blocks.some((block) => x > block.minX - margin && x < block.maxX + margin && z > block.minZ - margin && z < block.maxZ + margin)) return;
    barrels.push({
      kind: 'beach-barrel', x, z, y: sandSurfaceHeight(world, x, z) - BARREL.sink,
      radius: BARREL.radius, height: BARREL.height, yaw: random.range(0, M.PI * 2),
      leanX: random.range(-BARREL.lean, BARREL.lean), leanZ: random.range(-BARREL.lean, BARREL.lean), tint: random.range(...BARREL.tint),
    });
  };
  for (let x = minX + random.range(...BARREL.spacing); x < maxX; x += random.range(...BARREL.spacing)) {
    const verge = sandStartAt(world, x), shore = shoreAt(world.map, x);
    if (shore - verge < BARREL.minBeach || !openBeach(x, verge, shore)) continue;
    const z = verge + random.range(...BARREL.fromVerge);
    place(x, z);
    if (random.next() < BARREL.pairShare) {
      const angle = random.range(0, M.PI * 2), gap = random.range(...BARREL.pairGap);
      const memberX = x + M.cos(angle) * gap;
      if (openBeach(memberX, sandStartAt(world, memberX), shoreAt(world.map, memberX))) place(memberX, z + M.sin(angle) * gap);
    }
  }
  return barrels;
}

export function fallenBarrelPose(barrel: BeachBarrel, fall: BarrelFall) {
  const t = fall.elapsed / BARREL_FALL.seconds;
  const progress = t * (2 - t);
  const angle = M.PI * 0.5 * progress;
  const sin = M.sin(angle), cos = M.cos(angle);
  const halfSin = M.sin(angle / 2), halfCos = M.cos(angle / 2);
  const yawSin = M.sin(barrel.yaw / 2), yawCos = M.cos(barrel.yaw / 2);
  const axis = { x: fall.x * sin, y: cos, z: fall.z * sin };
  const slide = fall.slide ? 0 : BARREL_FALL.skid * progress;
  const pivot = { x: fall.slide?.x ?? barrel.x + fall.x * slide, y: (fall.slide?.y ?? barrel.y) + barrel.radius * sin, z: fall.slide?.z ?? barrel.z + fall.z * slide };
  const halfHeight = barrel.height / 2;
  const centre = { x: pivot.x + axis.x * halfHeight, y: pivot.y + axis.y * halfHeight, z: pivot.z + axis.z * halfHeight };
  const rotation = {
    x: halfSin * (fall.z * yawCos + fall.x * yawSin),
    y: halfCos * yawSin,
    z: halfSin * (fall.z * yawSin - fall.x * yawCos),
    w: halfCos * yawCos,
  };
  return { pivot, centre, rotation, axis };
}

export function fallenBarrelBounds(barrel: BeachBarrel, fall: BarrelFall) {
  const { centre, axis } = fallenBarrelPose(barrel, fall);
  const extent = (component: number): number =>
    Math.abs(component) * barrel.height / 2 + Math.sqrt(Math.max(0, 1 - component * component)) * barrel.radius;
  const hx = extent(axis.x), hy = extent(axis.y), hz = extent(axis.z);
  return { minX: centre.x - hx, maxX: centre.x + hx, minY: centre.y - hy, maxY: centre.y + hy, minZ: centre.z - hz, maxZ: centre.z + hz };
}
