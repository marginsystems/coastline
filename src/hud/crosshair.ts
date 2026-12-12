import { computeShotSpread } from '../../sim/combat.ts';
import type { WeaponId } from '../../sim/weapons.ts';
import { stepSpring } from '../ui-spring.ts';

const RETICLE = {
  hip: 5, aimed: 2.5, limit: 52, impulse: 29, spring: { response: 1 / 5.5, dampingFraction: 0.6 },
} as const;

export function spreadRadius(weapon: WeaponId, bloom: number, speed: number, ads: boolean, crouch: boolean, slide: boolean, grounded: boolean, fov: number, height: number): number {
  const angle = computeShotSpread(weapon, bloom, speed, ads, crouch, slide, grounded);
  const radius = height * 0.5 * Math.tan(angle) / Math.tan(fov * Math.PI / 360);
  return Math.max(ads ? RETICLE.aimed : RETICLE.hip, Math.min(RETICLE.limit, radius));
}

export function createReticle() {
  const radius = { x: Number(RETICLE.hip), v: 0 };
  return {
    kick(px: number) { radius.v += px * RETICLE.impulse; },
    update(dt: number, target: number): number {
      stepSpring(radius, target, RETICLE.spring, dt);
      return Math.min(RETICLE.limit, Math.max(RETICLE.aimed, radius.x));
    },
  };
}
