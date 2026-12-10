import type { Vec3 } from './vec.ts';
import type { World } from './world.ts';

export const FOOT_VIEW = {
  boom: 3.65,
  adsBoom: 1.75,
  shoulder: 0.65,
  eyeHeight: 1.56,
  crouchEyeHeight: 1.08,
  sideClearance: 0.28,
  rearClearance: 0.18,
} as const;

export function footViewPivot(
  world: Pick<World, 'shotRayDist'>, eye: Vec3, sinYaw: number, cosYaw: number, shoulder: number,
): Vec3 {
  const sign = Math.sign(shoulder);
  const side = { x: -cosYaw * sign, y: 0, z: sinYaw * sign };
  const reach = Math.abs(shoulder) * FOOT_VIEW.shoulder;
  if (reach === 0) return eye;
  const distance = world.shotRayDist(eye, side, reach + FOOT_VIEW.sideClearance);
  const offset = Math.min(reach, Math.max(0, distance - FOOT_VIEW.sideClearance));
  return { x: eye.x + side.x * offset, y: eye.y, z: eye.z + side.z * offset };
}
