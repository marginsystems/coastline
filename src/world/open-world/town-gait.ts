import { lerp, mod, smoothstep } from '../../../sim/math.ts';

export const GAIT = {
  stride: 1.44,
  stanceShare: 0.62,
  ankleMetres: 0.068,
  stepLift: 0.082,
  halfTravel: 0.245,
  hipHeight: 0.895,
  femur: 0.427,
  shin: 0.418,
  bounce: 0.015,
  stopDamping: 12,
} as const;

export interface FootPose { kneeY: number; kneeZ: number; y: number; z: number }
export const footPose = (): FootPose => ({ kneeY: 0, kneeZ: 0, y: 0, z: 0 });

export function walkingFoot(distance: number, side: number, movement: number, bob: number, out: FootPose): FootPose {
  const phase = mod(distance / GAIT.stride + (side > 0 ? 0.5 : 0), 1);
  const stance = phase <= GAIT.stanceShare;
  const step = stance ? phase / GAIT.stanceShare : (phase - GAIT.stanceShare) / (1 - GAIT.stanceShare);
  const advance = stance ? lerp(GAIT.halfTravel, -GAIT.halfTravel, step) : lerp(-GAIT.halfTravel, GAIT.halfTravel, smoothstep(0, 1, step));
  const lift = stance ? 0 : Math.sin(step * Math.PI) * GAIT.stepLift;
  const standStride = (1 - movement) * side * 0.025;
  const y = GAIT.ankleMetres - GAIT.hipHeight + lift * movement - bob;
  const z = advance * movement + standStride;
  const maxReach = GAIT.femur + GAIT.shin - 0.0005;
  const length = Math.min(Math.hypot(y, z), maxReach);
  const angle = Math.atan2(z, -y);
  const centreY = -Math.cos(angle), centreZ = Math.sin(angle);
  const thighAlong = (GAIT.femur ** 2 - GAIT.shin ** 2 + length ** 2) / (2 * length);
  const knee = Math.sqrt(Math.max(0, GAIT.femur ** 2 - thighAlong ** 2));
  out.kneeY = centreY * thighAlong + centreZ * knee;
  out.kneeZ = centreZ * thighAlong - centreY * knee;
  out.y = centreY * length;
  out.z = centreZ * length;
  return out;
}
