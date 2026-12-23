import type { Release } from './detached.ts';
import { M } from '../dmath.ts';
import { clamp } from '../math.ts';
import { orientedBox, type OrientedBox, type Rotation } from './oriented-box.ts';
import { WALK_HEAD } from './street-dimensions.ts';
import { hullReach } from './vehicle-contact.ts';

export const LOOSE_PROPS = {
  knockSpeed: 1.2,
  nudgeSpeed: 0.15,
  lightMass: 130,
  postMass: 30,
  glance: 0.35,
  restitution: 0.15,
  tangentShare: 0.3,
  maxLaunch: 44,
  friction: 7.5,
  tumbleDrag: 0.026,
  maxSlide: 40,
  rollingResistance: 1.35,
  cartTip: 4.3,
  cabinTip: 10.5,
  sedanTip: 26, planterTip: 17, wheelStopTip: 6.8,
  heavySpin: 0.17,
  spinPerSpeed: 0.55,
  maxSpin: 9,
  spinDecay: 2.4,
  toppleSpeed: 2.6,
  slenderTip: 0.1,
  slenderAspect: 6,
  toppleSeconds: 0.34,
  unstableAspect: 1.25,
  reach: 48,
  indexPadding: 3,
  carMass: 1380,
  thudShare: 0.12,
  thudLimit: 2.8,
  masses: {
    'parked-sedan': 1260, 'wheel-stop': 34, 'concrete-planter': 860,
    lifeguard: 980, 'fallen-log': 83,
    guardrail: 62, 'pier-rail': 66, 'pier-light': 85,
    'beach-panel': 61, 'cedar-planter': 92, 'picnic-table': 71, 'picnic-bench': 27,
    gondola: 156, 'produce-stand': 96, checkout: 142, 'ice-chest': 146, 'water-pallet': 360, 'wood-pallet': 210,
    'cart-bay': 490, 'cart-return': 109, trolley: 22, 'lot-light': 132, 'market-sign': 155,
    'parking-meter': 34, mailbox: 58, 'street-sign': 14, 'pedestrian-sign': 13, flagpole: 46, bench: 55,
    'utility-box': 94, newsbox: 28, 'menu-board': 6, 'fence-panel': 24, 'surf-rack': 37, 'flower-pot': 31,
    delineator: 4, 'awning-post': 23, 'walk-signal': 32, 'timing-post': 31, 'speed-camera': 47, bollard: 36, 'guide-sign': 105,
    'beach-umbrella': 7, 'beach-chair': 4, 'beach-cooler': 12, 'beach-board': 5, 'beach-net': 38,
    'delivery-box': 9, 'refuse-bin': 22, 'service-bin': 38, 'cafe-chair': 6, 'cafe-table': 17, 'lot-bin': 20,
  },
} as const;

export const RELEASE_MASSES = { 'street-lamp': 143, 'signal-mast': 247, 'beach-barrel': 27, hydrant: 85, 'beach-sign': 19 } as const;
const MASSES = { ...LOOSE_PROPS.masses, ...RELEASE_MASSES };
export type LooseModel = keyof typeof MASSES;

export interface LoosePart {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly size: readonly [number, number, number];
}

export interface LooseProp {
  readonly release?: Release;
  readonly sweepRadius?: number;
  readonly parts?: readonly LoosePart[];
  readonly kind: 'loose';
  readonly model: LooseModel;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly halfWidth: number;
  readonly halfLength: number;
  readonly height: number;
}

export interface ServiceBin {
  readonly kind: 'bin';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly halfWidth: number;
  readonly halfLength: number;
  readonly height: number;
}

export type Knockable = LooseProp | ServiceBin;

export interface LooseMotion {
  readonly replicated?: boolean;
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  spin: number;
  fallX: number;
  fallZ: number;
  readonly topples: boolean;
  elapsed: number;
  grade?: number;
  readonly revision: number;
  readonly duration?: number;
}

export const looseMass = (prop: Knockable): number =>
  prop.kind === 'bin' ? LOOSE_PROPS.masses['service-bin'] : MASSES[prop.model];

const TIP: Partial<Record<LooseModel, number>> = {
  'parked-sedan': LOOSE_PROPS.sedanTip, 'concrete-planter': LOOSE_PROPS.planterTip, 'wheel-stop': LOOSE_PROPS.wheelStopTip,
  lifeguard: LOOSE_PROPS.cabinTip, trolley: LOOSE_PROPS.cartTip,
} as const;

export const toppleSpeed = (prop: Knockable): number =>
  (prop.kind === 'loose' && TIP[prop.model])
  || (prop.height > 2 * LOOSE_PROPS.slenderAspect * Math.max(prop.halfWidth, prop.halfLength) ? LOOSE_PROPS.slenderTip : LOOSE_PROPS.toppleSpeed);

export function knockLoose(prop: Knockable, carVx: number, carVz: number, nx: number, nz: number, closing: number, from?: LooseMotion, strikerMass: number = LOOSE_PROPS.carMass): LooseMotion {
  const share = strikerMass / (strikerMass + looseMass(prop));
  const away = closing * (1 + LOOSE_PROPS.restitution) * share;
  const along = (carVx - (from?.vx ?? 0)) * nz - (carVz - (from?.vz ?? 0)) * nx;
  const tangent = along * LOOSE_PROPS.tangentShare;
  let vx = (from?.vx ?? 0) - nx * away + nz * tangent;
  let vz = (from?.vz ?? 0) - nz * away - nx * tangent;
  const speed = M.hypot(vx, vz);
  if (speed > LOOSE_PROPS.maxLaunch) {
    vx *= LOOSE_PROPS.maxLaunch / speed;
    vz *= LOOSE_PROPS.maxLaunch / speed;
  }
  const launched = Math.min(speed, LOOSE_PROPS.maxLaunch) || 1;
  const heavy = prop.kind === 'loose' && (prop.model === 'parked-sedan' || prop.model === 'concrete-planter');
  const spin = heavy ? along * LOOSE_PROPS.heavySpin : Math.sign(along || 1) * launched * LOOSE_PROPS.spinPerSpeed;
  return {
    x: from?.x ?? prop.x, z: from?.z ?? prop.z, yaw: from?.yaw ?? prop.yaw, vx, vz,
    spin: clamp(spin, -LOOSE_PROPS.maxSpin, LOOSE_PROPS.maxSpin),
    fallX: from?.topples ? from.fallX : vx / launched, fallZ: from?.topples ? from.fallZ : vz / launched,
    topples: (from?.topples ?? false) || closing >= toppleSpeed(prop),
    duration: prop.kind === 'loose' ? prop.release?.duration : undefined,
    revision: (from?.revision ?? 0) + 1, grade: from?.grade,
    elapsed: from?.topples ? from.elapsed : 0,
  };
}

function spinFlat(prop: Knockable, motion: LooseMotion, turn: number): void {
  const before = looseBox(prop, motion).centre;
  const sin = M.sin(turn), cos = M.cos(turn);
  const { fallX, fallZ } = motion;
  motion.fallX = fallX * cos + fallZ * sin;
  motion.fallZ = fallZ * cos - fallX * sin;
  motion.yaw += turn;
  const after = looseBox(prop, motion).centre;
  motion.x += before.x - after.x;
  motion.z += before.z - after.z;
}

export function stepLooseMotion(prop: Knockable, motion: LooseMotion, dt: number): void {
  if (looseResting(motion)) return;
  motion.elapsed += dt;
  const speed = M.hypot(motion.vx, motion.vz);
  if (speed > 0) {
    const rolling = !motion.topples && prop.kind === 'loose' && prop.model === 'trolley';
    const drag = rolling ? LOOSE_PROPS.rollingResistance : LOOSE_PROPS.friction;
    const keep = Math.max(0, speed - (drag + LOOSE_PROPS.tumbleDrag * speed * speed) * dt) / speed;
    motion.vx *= keep;
    motion.vz *= keep;
  }
  motion.x += motion.vx * dt;
  motion.z += motion.vz * dt;
  if (prop.kind === 'loose' && prop.release) return;
  motion.spin *= M.exp(-LOOSE_PROPS.spinDecay * dt);
  if (motion.vx === 0 && motion.vz === 0) motion.spin = 0;
  const tiltShare = motion.topples ? Math.min(1, motion.elapsed / LOOSE_PROPS.toppleSeconds) : 0;
  motion.yaw += motion.spin * dt * (1 - tiltShare);
  if (tiltShare === 1 && motion.spin !== 0) spinFlat(prop, motion, motion.spin * dt);
  if (tiltShare > 0) {
    const long = Math.max(prop.halfLength, prop.halfWidth);
    const short = Math.min(prop.halfLength, prop.halfWidth);
    const guide = prop.kind === 'loose' && prop.model === 'guide-sign';
    const walk = prop.kind === 'loose' && prop.model === 'walk-signal';
    const broad = guide || walk || long * 2 > prop.height * LOOSE_PROPS.unstableAspect && long > short * LOOSE_PROPS.unstableAspect;
    const turn = broad ? M.PI : M.PI / 2;
    const offset = walk || (!guide && broad && long === prop.halfLength) ? M.PI / 2 : 0;
    const angle = M.atan2(motion.fallX, motion.fallZ) - motion.yaw - offset;
    const settle = dt / Math.max(dt, LOOSE_PROPS.toppleSeconds - motion.elapsed + dt);
    motion.yaw += (angle - Math.round(angle / turn) * turn) * settle;
  }
}

export const looseResting = (motion: LooseMotion): boolean =>
  motion.vx === 0 && motion.vz === 0 && (!motion.topples || motion.elapsed >= (motion.duration ?? LOOSE_PROPS.toppleSeconds));

export function looseTilt(motion: LooseMotion): number {
  if (!motion.topples) return 0;
  const t = clamp(motion.elapsed / LOOSE_PROPS.toppleSeconds, 0, 1);
  return M.PI / 2 * t * t;
}

function multiply(a: Rotation, b: Rotation): Rotation {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

export function looseBox(prop: Knockable, motion?: LooseMotion): OrientedBox {
  let tilt = motion ? looseTilt(motion) : 0;
  const yaw = motion?.yaw ?? prop.yaw;
  const halfHeight = prop.height / 2;
  const spin: Rotation = { x: 0, y: M.sin(yaw / 2), z: 0, w: M.cos(yaw / 2) };
  if (!motion) return orientedBox({ x: prop.x, y: prop.y + halfHeight, z: prop.z }, spin, prop.halfWidth, halfHeight, prop.halfLength);
  let reach = hullReach({ yaw, halfWidth: prop.halfWidth, halfLength: prop.halfLength }, motion.fallX, motion.fallZ);
  if (prop.kind === 'loose' && prop.model === 'walk-signal' && prop.parts && tilt > 0) {
    const dx = M.cos(yaw) * motion.fallX - M.sin(yaw) * motion.fallZ;
    const dz = M.sin(yaw) * motion.fallX + M.cos(yaw) * motion.fallZ;
    reach = WALK_HEAD.foot * (Math.abs(dx) + Math.abs(dz));
    for (const { x, y, z, size } of prop.parts) {
      const overhang = x * dx + z * dz + (Math.abs(dx) * size[0] + Math.abs(dz) * size[2]) / 2 - reach;
      const bottom = halfHeight + y - size[1] / 2;
      if (overhang > 0 && bottom > WALK_HEAD.footing) tilt = Math.min(tilt, M.atan2(bottom, overhang));
    }
  }
  const along = reach - reach * M.cos(tilt) + halfHeight * M.sin(tilt);
  let up = reach * M.sin(tilt) + halfHeight * M.cos(tilt);
  if (prop.kind === 'loose' && prop.model === 'guide-sign' && prop.parts) {
    const dx = M.cos(yaw) * motion.fallX - M.sin(yaw) * motion.fallZ;
    const dz = M.sin(yaw) * motion.fallX + M.cos(yaw) * motion.fallZ;
    for (const { x, y, z, size } of prop.parts) {
      const lateral = x * dx + z * dz + (Math.abs(dx) * size[0] + Math.abs(dz) * size[2]) / 2;
      up = Math.max(up, lateral * M.sin(tilt) + (size[1] / 2 - y) * M.cos(tilt));
    }
  }
  const half = M.sin(tilt / 2);
  const lean: Rotation = { x: motion.fallZ * half, y: 0, z: -motion.fallX * half, w: M.cos(tilt / 2) };
  return orientedBox(
    { x: motion.x + motion.fallX * along, y: (motion.grade ?? prop.y) + up, z: motion.z + motion.fallZ * along },
    multiply(lean, spin), prop.halfWidth, halfHeight, prop.halfLength,
  );
}

export function looseShapes(prop: Knockable, motion?: LooseMotion) {
  if (prop.kind === 'loose' && prop.release) return prop.release.shapes();
  const box = looseBox(prop, motion);
  if (prop.kind !== 'loose' || !prop.parts?.length) return [box];
  const { centre, right, up, forward, rotation } = box;
  return prop.parts.map(({ x, y, z, size }) => {
    const at = (axis: 'x' | 'y' | 'z') => centre[axis] + x * right[axis] + y * up[axis] + z * forward[axis];
    return orientedBox({ x: at('x'), y: at('y'), z: at('z') }, rotation, size[0] / 2, size[1] / 2, size[2] / 2);
  });
}
