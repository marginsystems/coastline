import { wrapAngle } from '../../sim/math.ts';

export const LEGS_FOLLOW = {
  holdWhileChestTurnsRadians: 0.6,
  settledWithinRadians: 0.05,
  catchUpRate: 12,
  followWhileMovingRate: 16,
  trackingRate: 72,
  trackingAngle: 0.12,
  trailChestAtMostRadians: 0.97,
} as const;

export interface LegsFollow {
  yaw: number;
  catchingUp: boolean;
}

const approach = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

export const createLegsFollow = (yaw: number): LegsFollow => ({ yaw, catchingUp: false });

export function chestTwist(legs: LegsFollow, chestYaw: number): number {
  return wrapAngle(chestYaw - legs.yaw);
}

export function snapLegs(legs: LegsFollow, yaw: number): void {
  legs.yaw = wrapAngle(yaw);
  legs.catchingUp = false;
}

export function stepLegsFollow(legs: LegsFollow, chestYaw: number, moving: boolean, dt: number, towardYaw = chestYaw): void {
  const F = LEGS_FOLLOW;
  const legsRel = wrapAngle(legs.yaw - chestYaw);
  const targetRel = wrapAngle(towardYaw - chestYaw);
  const off = targetRel - legsRel;
  if (moving || Math.abs(off) > F.holdWhileChestTurnsRadians) legs.catchingUp = true;
  let rel = legsRel;
  if (legs.catchingUp) {
    const tracking = Math.max(0, 1 - Math.abs(off) / F.trackingAngle);
    const rate = F.followWhileMovingRate + (F.trackingRate - F.followWhileMovingRate) * tracking;
    rel += off * approach(moving ? rate : F.catchUpRate, dt);
    if (!moving && Math.abs(targetRel - rel) < F.settledWithinRadians) legs.catchingUp = false;
  }
  rel = Math.max(-F.trailChestAtMostRadians, Math.min(F.trailChestAtMostRadians, rel));
  legs.yaw = wrapAngle(chestYaw + rel);
}
