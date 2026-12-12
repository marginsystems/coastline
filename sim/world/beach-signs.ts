import { M } from '../dmath.ts';
import { createRng } from '../rng.ts';
import type { Vec3 } from '../vec.ts';
import { onAnyRoad } from './roads.ts';
import { sandStartAt, sandSurfaceHeight, shoreAt, type WorldLayout } from './world.ts';

export const BEACH_SIGNS = {
  seed: 1747,
  spacing: [170, 320],
  fromVerge: [1.6, 3.4],
  minBeach: 30,
  houseClearance: 12,
  pairShare: 0.45,
  pairGap: [1.1, 1.6],
  pairZJitter: 0.3,
  variants: [0, 1],
  roadMargin: 1.2,
  blockMargin: 1.5,
  yawJitter: 0.22,
  lean: 0.035,
  sink: 0.02,
  shaft: { halfX: 0.025, halfZ: 0.025, top: 2.65 },
  board: { centreZ: 0.0285, halfZ: 0.0015 },
  panels: [
    [{ width: 0.61, bottom: 1.98, top: 2.59 }, { width: 0.46, bottom: 1.32, top: 1.93 }],
    [{ width: 0.61, bottom: 2.13, top: 2.59 }, { width: 0.46, bottom: 1.62, top: 2.08 }],
  ],
} as const;

export const SIGN_FALL = {
  breakSpeed: 7.5,
  retainedSpeed: 0.4,
  impactDamage: 0.22,
  seconds: 0.34,
  reach: 3,
} as const;

type Variant = typeof BEACH_SIGNS.variants[number];

export interface BeachSign {
  readonly kind: 'beach-sign';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly height: number;
  readonly yaw: number;
  readonly leanX: number;
  readonly leanZ: number;
  readonly variant: Variant;
}

export interface BeachSignFall {
  readonly slide?: import('./detached.ts').Slide;
  readonly x: number;
  readonly z: number;
  elapsed: number;
}

interface Rotation extends Vec3 {
  readonly w: number;
}

interface SignPart {
  readonly halfX: number;
  readonly halfY: number;
  readonly halfZ: number;
  readonly y: number;
  readonly z: number;
}

const signParts = BEACH_SIGNS.panels.map((variant) => [
  { halfX: BEACH_SIGNS.shaft.halfX, halfY: BEACH_SIGNS.shaft.top / 2, halfZ: BEACH_SIGNS.shaft.halfZ, y: BEACH_SIGNS.shaft.top / 2, z: 0 },
  ...variant.map(({ width, bottom, top }) => ({
    halfX: width / 2, halfY: (top - bottom) / 2, halfZ: BEACH_SIGNS.board.halfZ, y: (bottom + top) / 2, z: BEACH_SIGNS.board.centreZ,
  })),
] satisfies SignPart[]);

export function planBeachSigns(world: WorldLayout): BeachSign[] {
  const random = createRng(world.map.seed + BEACH_SIGNS.seed);
  const { minX, maxX } = world.map.bounds;
  const signs: BeachSign[] = [];
  let variant: Variant = 0;
  const openBeach = (x: number, verge: number, shore: number): boolean => {
    const margin = BEACH_SIGNS.houseClearance;
    return !world.blocks.some((block) => x > block.minX - margin && x < block.maxX + margin && block.maxZ > verge - margin && block.minZ < shore);
  };
  const place = (x: number, z: number, member: Variant): void => {
    if (onAnyRoad(world.index, x, z, BEACH_SIGNS.roadMargin)) return;
    const margin = BEACH_SIGNS.blockMargin;
    if (world.blocks.some((block) => x > block.minX - margin && x < block.maxX + margin && z > block.minZ - margin && z < block.maxZ + margin)) return;
    signs.push({
      kind: 'beach-sign', x, z, variant: member, y: sandSurfaceHeight(world, x, z) - BEACH_SIGNS.sink, height: BEACH_SIGNS.shaft.top,
      yaw: M.PI + random.range(-BEACH_SIGNS.yawJitter, BEACH_SIGNS.yawJitter),
      leanX: random.range(-BEACH_SIGNS.lean, BEACH_SIGNS.lean),
      leanZ: random.range(-BEACH_SIGNS.lean, BEACH_SIGNS.lean),
    });
  };
  for (let x = minX + random.range(...BEACH_SIGNS.spacing) / 2; x < maxX; x += random.range(...BEACH_SIGNS.spacing)) {
    const verge = sandStartAt(world, x), shore = shoreAt(world.map, x);
    if (shore - verge < BEACH_SIGNS.minBeach || !openBeach(x, verge, shore)) continue;
    const z = verge + random.range(...BEACH_SIGNS.fromVerge);
    place(x, z, variant);
    variant = variant === 0 ? 1 : 0;
    if (random.next() < BEACH_SIGNS.pairShare) {
      const pairX = x + random.range(...BEACH_SIGNS.pairGap);
      const pairZ = z + random.range(-BEACH_SIGNS.pairZJitter, BEACH_SIGNS.pairZJitter);
      if (openBeach(pairX, verge, shore)) place(pairX, pairZ, variant);
    }
  }
  return signs;
}

function tilt(x: number, z: number, angle: number): Rotation {
  const sin = M.sin(angle / 2);
  return { x: z * sin, y: 0, z: -x * sin, w: M.cos(angle / 2) };
}

function multiply(a: Rotation, b: Rotation): Rotation {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

export function beachSignPose(sign: BeachSign, fall?: BeachSignFall) {
  const t = fall ? fall.elapsed / SIGN_FALL.seconds : 0;
  const progress = t * (2 - t);
  const lean = M.hypot(sign.leanX, sign.leanZ);
  const turn = fall?.slide ? M.atan2(fall.x, fall.z) - sign.yaw : 0;
  const roll = turn - Math.round(turn / M.PI) * M.PI;
  const yaw = sign.yaw + roll * progress * progress;
  const spin = { x: 0, y: M.sin(yaw / 2), z: 0, w: M.cos(yaw / 2) };
  const standing = lean ? multiply(tilt(sign.leanX / lean, sign.leanZ / lean, lean * (1 - progress)), spin) : spin;
  const rotation = fall && progress > 0 ? multiply(tilt(fall.x, fall.z, M.PI / 2 * progress), standing) : standing;
  const { x, y, z, w } = rotation;
  const right = { x: 1 - 2 * (y * y + z * z), y: 2 * (x * y + z * w), z: 2 * (x * z - y * w) };
  const up = { x: 2 * (x * y - z * w), y: 1 - 2 * (x * x + z * z), z: 2 * (y * z + x * w) };
  const forward = { x: 2 * (x * z + y * w), y: 2 * (y * z - x * w), z: 1 - 2 * (x * x + y * y) };
  const parts = (signParts[sign.variant] ?? []).map((part) => {
    const extent = (axis: keyof Vec3): number =>
      Math.abs(right[axis]) * part.halfX + Math.abs(up[axis]) * part.halfY + Math.abs(forward[axis]) * part.halfZ;
    return { part, hx: extent('x'), hy: extent('y'), hz: extent('z') };
  });
  const clearance = parts.reduce((lift, { part, hy }) => Math.max(lift, hy - up.y * part.y - forward.y * part.z), 0);
  const pivot = { x: fall?.slide?.x ?? sign.x, y: (fall?.slide?.y ?? sign.y) + clearance * progress, z: fall?.slide?.z ?? sign.z };
  return { pivot, rotation, right, up, forward, parts };
}

export function beachSignBoxes(sign: BeachSign, fall?: BeachSignFall) {
  const { pivot, rotation, right, up, forward, parts } = beachSignPose(sign, fall);
  return parts.map(({ part, hx, hy, hz }) => {
    const { halfX, halfY, halfZ } = part;
    const x = pivot.x + up.x * part.y + forward.x * part.z;
    const y = pivot.y + up.y * part.y + forward.y * part.z;
    const z = pivot.z + up.z * part.y + forward.z * part.z;
    return {
      centre: { x, y, z }, rotation, right, up, forward, halfX, halfY, halfZ,
      bounds: { minX: x - hx, maxX: x + hx, minY: y - hy, maxY: y + hy, minZ: z - hz, maxZ: z + hz },
    };
  });
}

export type BeachSignBox = ReturnType<typeof beachSignBoxes>[number];

export function beachSignFootprint(box: BeachSignBox, yaw: number) {
  const sin = M.sin(yaw), cos = M.cos(yaw);
  const { right, up, forward } = box;
  const extent = (x: number, z: number): number =>
    Math.abs(right.x * x + right.z * z) * box.halfX
    + Math.abs(up.x * x + up.z * z) * box.halfY
    + Math.abs(forward.x * x + forward.z * z) * box.halfZ;
  return { x: box.centre.x, z: box.centre.z, yaw, halfWidth: extent(cos, -sin), halfLength: extent(sin, cos) };
}
