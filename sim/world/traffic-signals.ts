import { M } from '../dmath.ts';
import { wrapAngle } from '../math.ts';
import { createLampFall, lampFallAngle, type LampFall } from './lamp-fall.ts';
import { orientedBox, rotationAxes, type Rotation } from './oriented-box.ts';
import { crossingPoint, TOWN, type Crossing } from './town.ts';

export const SIGNAL_MAST = {
  height: 4.75,
  armReach: 5.4,
  widthShare: 0.82,
  verge: 1.05,
  postWidth: 0.18,
  armWidth: 0.16,
  base: [0.34, 0.32, 0.34],
  head: [0.57, 1.41, 0.4],
  headDrop: 0.48,
  lensDrop: 0.08,
  lensSpacing: 0.39,
  lensInset: 0.212,
  lenses: [0, 1, 2],
  fallReach: 8,
  twistFraction: 0.72,
  breakSpeed: 9.5,
  retainedSpeed: 0.72,
  impactDamage: 0.5,
} as const;

export interface SignalPiece {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly size: readonly [number, number, number];
}

export interface SignalMast {
  readonly kind: 'signal-mast';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly height: number;
  readonly base: SignalPiece;
  readonly post: SignalPiece;
  readonly arm: SignalPiece;
  readonly head: SignalPiece;
  readonly lenses: readonly SignalPiece[];
}

export interface SignalFall extends LampFall {
  readonly twist: number;
}

export function planSignalMasts(crossing: Crossing): readonly SignalMast[] {
  const { height, base, armWidth, postWidth } = SIGNAL_MAST;
  const yaw = M.atan2(crossing.tx, crossing.tz);
  const arm = Math.min(SIGNAL_MAST.armReach, crossing.road.halfWidth * SIGNAL_MAST.widthShare);
  return ([-1, 1] as const).map((side) => {
    const verge = -(crossing.road.halfWidth + SIGNAL_MAST.verge) * side;
    const stop = side * TOWN.stopOffset;
    const tip = verge + arm * side;
    const piece = (lateral: number, y: number, size: SignalPiece['size']): SignalPiece =>
      ({ ...crossingPoint(crossing, lateral, stop), y, yaw, size });
    return {
      kind: 'signal-mast', ...crossingPoint(crossing, verge, stop), y: 0, yaw, height: height - SIGNAL_MAST.headDrop + SIGNAL_MAST.head[1] / 2,
      base: piece(verge, base[1] / 2, base),
      post: piece(verge, height / 2, [postWidth, height, postWidth]),
      arm: piece((verge + tip) / 2, height, [arm, armWidth, armWidth]),
      head: piece(tip, height - SIGNAL_MAST.headDrop, SIGNAL_MAST.head),
      lenses: SIGNAL_MAST.lenses.map((index) => ({
        ...crossingPoint(crossing, tip, stop - side * SIGNAL_MAST.lensInset),
        y: height - SIGNAL_MAST.lensDrop - index * SIGNAL_MAST.lensSpacing,
        yaw: yaw + (side > 0 ? M.PI : 0),
        size: [1, 1, 1],
      })),
    };
  });
}

export function createSignalFall(mast: SignalMast, vx: number, vz: number, closing: number): SignalFall {
  const fall = createLampFall(vx, vz, closing);
  const armYaw = M.atan2(mast.arm.x - mast.x, mast.arm.z - mast.z);
  const across = M.atan2(fall.x, fall.z) + M.PI / 2;
  const twist = wrapAngle(across - armYaw);
  return { ...fall, twist: twist > M.PI / 2 ? twist - M.PI : twist < -M.PI / 2 ? twist + M.PI : twist };
}

function groundLimitedAngle(mast: SignalMast, x: number, z: number): number {
  const right = Math.abs(M.cos(mast.yaw) * x - M.sin(mast.yaw) * z);
  const forward = Math.abs(M.sin(mast.yaw) * x + M.cos(mast.yaw) * z);
  const hingeY = mast.base.size[1];
  let limit = M.PI / 2;
  for (const part of [mast.arm, mast.head]) {
    const [width, height, depth] = part.size;
    const reach = (part.x - mast.x) * x + (part.z - mast.z) * z + (width * right + depth * forward) / 2;
    if (reach <= hingeY) continue;
    const lowest = part.y - hingeY - height / 2;
    const floorGap = M.atan2(hingeY, Math.sqrt(lowest * lowest + reach * reach - hingeY * hingeY));
    limit = Math.min(limit, M.atan2(lowest, reach) + floorGap);
  }
  return limit;
}

function rotateWithYaw(rotation: Rotation, sin: number, cos: number): Rotation {
  return {
    x: rotation.x * cos - rotation.z * sin, y: rotation.w * sin + rotation.y * cos,
    z: rotation.z * cos + rotation.x * sin, w: rotation.w * cos - rotation.y * sin,
  };
}

export function signalFallTransform(mast: SignalMast, fall: SignalFall) {
  const t = Math.min(1, fall.seconds / (fall.contactTime * SIGNAL_MAST.twistFraction));
  const twist = fall.twist * t * (2 - t);
  const sinTwist = M.sin(twist), cosTwist = M.cos(twist);
  const limit = groundLimitedAngle(mast, fall.x * cosTwist - fall.z * sinTwist, fall.x * sinTwist + fall.z * cosTwist);
  const halfAngle = Math.min(lampFallAngle(fall), limit) / 2;
  const sin = M.sin(halfAngle);
  const tilt = { x: fall.z * sin, y: 0, z: -fall.x * sin, w: M.cos(halfAngle) };
  const height = mast.base.size[1];
  const drop = fall.slide ? (height - mast.head.size[2] / 2) * M.sin(halfAngle * 2) : 0;
  return {
    pivot: { x: fall.slide?.x ?? mast.x, y: height + (fall.slide?.y ?? 0) - drop, z: fall.slide?.z ?? mast.z },
    rotation: rotateWithYaw(tilt, M.sin(twist / 2), M.cos(twist / 2)),
  };
}

export function signalBoxes(mast: SignalMast, fall?: SignalFall) {
  const transform = fall && signalFallTransform(mast, fall);
  const axes = transform && rotationAxes(transform.rotation);
  const yawSin = M.sin(mast.yaw / 2), yawCos = M.cos(mast.yaw / 2);
  const standing = { x: 0, y: yawSin, z: 0, w: yawCos };
  return [mast.base, mast.post, mast.arm, mast.head].map((part) => {
    const [width, height, depth] = part.size;
    if (!transform || !axes || part === mast.base) return orientedBox(part, standing, width / 2, height / 2, depth / 2);
    const { pivot, rotation: tilt } = transform;
    const x = part.x - mast.x, y = part.y - mast.base.size[1], z = part.z - mast.z;
    const { right, up, forward } = axes;
    const centre = {
      x: pivot.x + right.x * x + up.x * y + forward.x * z,
      y: pivot.y + right.y * x + up.y * y + forward.y * z,
      z: pivot.z + right.z * x + up.z * y + forward.z * z,
    };
    const rotation = rotateWithYaw(tilt, yawSin, yawCos);
    return orientedBox(centre, rotation, width / 2, height / 2, depth / 2);
  });
}
