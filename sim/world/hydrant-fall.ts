import { M } from '../dmath.ts';
import type { Vec3 } from '../vec.ts';
import type { Hydrant } from './street-scenery.ts';

export const HYDRANT_FALL = {
  breakSpeed: 5.5,
  retainedSpeed: 0.86,
  impactDamage: 0.35,
  seconds: 0.42,
  reach: 1.3,
} as const;

export interface HydrantFall {
  readonly slide?: import('./detached.ts').Slide;
  readonly x: number;
  readonly z: number;
  elapsed: number;
}

export function fallenHydrantPose(hydrant: Hydrant, fall: HydrantFall) {
  const t = fall.elapsed / HYDRANT_FALL.seconds;
  const angle = M.PI * 0.5 * t * (2 - t);
  const sin = M.sin(angle), cos = M.cos(angle);
  const halfSin = M.sin(angle / 2), halfCos = M.cos(angle / 2);
  const yawSin = M.sin(hydrant.yaw / 2), yawCos = M.cos(hydrant.yaw / 2);
  const lift = sin * (
    Math.abs(M.cos(hydrant.yaw) * fall.x - M.sin(hydrant.yaw) * fall.z) * hydrant.halfWidth
    + Math.abs(M.sin(hydrant.yaw) * fall.x + M.cos(hydrant.yaw) * fall.z) * hydrant.halfLength
  );
  const pivot: Vec3 = { x: fall.slide?.x ?? hydrant.x, y: (fall.slide?.y ?? hydrant.y) + lift, z: fall.slide?.z ?? hydrant.z };
  const halfHeight = hydrant.height / 2;
  const centre: Vec3 = {
    x: pivot.x + fall.x * sin * halfHeight,
    y: pivot.y + cos * halfHeight,
    z: pivot.z + fall.z * sin * halfHeight,
  };
  const rotation = {
    x: halfSin * (fall.z * yawCos + fall.x * yawSin),
    y: halfCos * yawSin,
    z: halfSin * (fall.z * yawSin - fall.x * yawCos),
    w: halfCos * yawCos,
  };
  return { pivot, centre, rotation };
}

export function fallenHydrantBounds(hydrant: Hydrant, fall: HydrantFall) {
  const { centre, rotation: { x, y, z, w } } = fallenHydrantPose(hydrant, fall);
  const { halfWidth, halfLength } = hydrant;
  const halfHeight = hydrant.height / 2;
  const hx = Math.abs(1 - 2 * (y * y + z * z)) * halfWidth
    + Math.abs(2 * (x * y - z * w)) * halfHeight + Math.abs(2 * (x * z + y * w)) * halfLength;
  const hy = Math.abs(2 * (x * y + z * w)) * halfWidth
    + Math.abs(1 - 2 * (x * x + z * z)) * halfHeight + Math.abs(2 * (y * z - x * w)) * halfLength;
  const hz = Math.abs(2 * (x * z - y * w)) * halfWidth
    + Math.abs(2 * (y * z + x * w)) * halfHeight + Math.abs(1 - 2 * (x * x + y * y)) * halfLength;
  return {
    minX: centre.x - hx, maxX: centre.x + hx,
    minY: centre.y - hy, maxY: centre.y + hy,
    minZ: centre.z - hz, maxZ: centre.z + hz,
  };
}
