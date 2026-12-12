import { clamp } from '../../sim/math.ts';
import type { WeaponId } from '../../sim/weapons.ts';
import type { Surface } from '../../sim/world/world.ts';
import { VAPOUR_TILE } from './vehicle-vapour.ts';

export type BulletSurface = 'concrete' | 'metal' | 'sand' | 'grass' | 'water' | 'wood' | 'shield' | 'flesh';

export const BALLISTIC_FX = {
  maxTracers: 48,
  maxShells: 48,
  maxRipples: 10,
  dustCapacity: 520,
  sparkCapacity: 640,
  surfaceGroundMaxHeight: 0.65,
  muzzleLightColor: 0xffcb74,
  muzzleLightDistance: 12,
  muzzleLightDuration: 0.055,
  muzzleLightDecay: 2,
  shellRadius: 0.011,
  shellLength: 0.044,
  shellSegments: 6,
  shellLife: 1.55,
  shellGravity: 9.8,
  shellBounce: 0.36,
  shellFloorOffset: 0.016,
  shellFriction: 0.58,
  shellRightSpeedMin: 1.35,
  shellRightSpeedSpan: 1.05,
  shellUpSpeedMin: 1.55,
  shellUpSpeedSpan: 0.95,
  shellForwardJitter: 0.45,
  shellSpinRate: 18,
  shellBrassColor: 0xe6bd5c,
  shellShotgunColor: 0xc8322c,
  shellEjectRightOffset: 0.08,
  shellEjectBackOffset: 0.14,
  shellEjectUpOffset: 0.03,
  shellBounceMinSpeed: 0.45,
  shellSettleLinearDamp: 0.8,
  shellSettleSpinDamp: 0.5,
  shellFadeOutSeconds: 0.25,
  rippleInner: 0.16,
  rippleOuter: 0.28,
  rippleSegments: 24,
  rippleLift: 0.04,
  rippleDuration: 0.55,
  rippleStartScale: 0.6,
  rippleEndScale: 4.1,
  rippleOpacity: 0.72,
  muzzleBloomStartSize: 0.62,
  muzzleBloomEndSize: 0.14,
  muzzleBloomRise: 0.25,
  muzzleBloomAlpha: 0.82,
  impactIntenseCountMult: 1.65,
  impactIntenseDustStartMult: 1.25,
  impactIntenseDustEndMult: 1.35,
  impactIntenseSparkStartMult: 1.3,
  impactDustBackOffset: 0.06,
  impactDustUpOffset: 0.04,
  impactSparkBackOffset: 0.04,
  impactSparkUpOffset: 0.03,
  sparkMinSpeed: 2.5,
  sparkSpeedSpan: 5.5,
  sparkMinLift: 1.5,
  sparkLiftSpan: 4.2,
  sparkMinLife: 0.22,
  sparkLifeSpan: 0.18,
  sparkStartSize: 0.16,
  sparkEndSize: 0.025,
  sparkAlpha: 0.96,
  tracerInitialLeadShare: 0.18,
  tracerHeadFinishShare: 0.58,
  tracerTailCatchStart: 0.52,
  tracerMinSegLength: 0.06,
  dustGravity: 0.45,
  dustDrag: 2.1,
  sparkGravity: 13.5,
  sparkDrag: 1.35,
} as const;

export const SHELL_SCALE: Readonly<Record<WeaponId, number>> = {
  ar: 1,
  smg: 0.84,
  shotgun: 1.32,
  sniper: 1.25,
};

export const EXPLOSION_BURST = {
  dustCount: 14,
  dustLiftOffset: 0.25,
  dustMinSpeed: 2.8,
  dustSpeedSpan: 7.2,
  dustMinRise: 2.5,
  dustRiseSpan: 5.5,
  dustMinLife: 0.8,
  dustLifeSpan: 0.5,
  dustStartSize: 0.85,
  dustEndSize: 3.1,
  dustAlpha: 0.65,
  dustColour: [0.22, 0.21, 0.2] as readonly [number, number, number],
  sparkCount: 20,
  sparkLiftOffset: 0.2,
  sparkMinSpeed: 4.2,
  sparkSpeedSpan: 9.5,
  sparkMinRise: 3.2,
  sparkRiseSpan: 7.8,
  sparkMinLife: 0.55,
  sparkLifeSpan: 0.45,
  sparkStartSize: 0.48,
  sparkEndSize: 0.08,
  sparkColourA: [1.0, 0.62, 0.16] as readonly [number, number, number],
  sparkColourB: [1.0, 0.88, 0.42] as readonly [number, number, number],
} as const;

export const MUZZLE_LIGHT_PEAK: Readonly<Record<WeaponId, number>> = {
  ar: 15,
  smg: 11,
  shotgun: 24,
  sniper: 26,
};

export const MUZZLE_FLASH_SCALE: Readonly<Record<WeaponId, number>> = {
  ar: 0.95,
  smg: 0.72,
  shotgun: 1.42,
  sniper: 1.35,
};

export interface TracerStyle {
  readonly width: number;
  readonly trailLength: number;
  readonly speed: number;
  readonly minDuration: number;
  readonly maxDuration: number;
  readonly color: number;
  readonly opacity: number;
}

const TRACER_STYLES: Readonly<Record<WeaponId, TracerStyle>> = {
  ar: { width: 0.036, trailLength: 6.5, speed: 260, minDuration: 0.075, maxDuration: 0.16, color: 0xfef08a, opacity: 0.9 },
  smg: { width: 0.026, trailLength: 4.8, speed: 240, minDuration: 0.065, maxDuration: 0.13, color: 0xfff3b0, opacity: 0.82 },
  shotgun: { width: 0.03, trailLength: 3.4, speed: 195, minDuration: 0.06, maxDuration: 0.11, color: 0xffba5a, opacity: 0.88 },
  sniper: { width: 0.058, trailLength: 13.5, speed: 420, minDuration: 0.12, maxDuration: 0.24, color: 0xfff9db, opacity: 0.98 },
};

const HEADSHOT_TRACER_COLOR = 0xffae2b;

export function tracerStyle(weapon: WeaponId = 'ar', headshot = false): TracerStyle {
  const base = TRACER_STYLES[weapon];
  if (!headshot) return base;
  return { ...base, width: base.width * 1.25, color: HEADSHOT_TRACER_COLOR, opacity: 0.98 };
}

export interface TracerSegment {
  readonly tail: number;
  readonly head: number;
  readonly opacity: number;
}

export function tracerSegment(
  age: number,
  duration: number,
  length: number,
  trailLength: number,
  baseOpacity: number,
): TracerSegment {
  const safeDuration = Math.max(0.001, duration);
  const safeLength = Math.max(BALLISTIC_FX.tracerMinSegLength, length);
  const u = clamp(age / safeDuration, 0, 1);
  const headU = clamp(
    BALLISTIC_FX.tracerInitialLeadShare + (u / BALLISTIC_FX.tracerHeadFinishShare) * (1 - BALLISTIC_FX.tracerInitialLeadShare),
    0,
    1,
  );
  const head = safeLength * headU;
  const catchU = clamp(
    (u - BALLISTIC_FX.tracerTailCatchStart) / (1 - BALLISTIC_FX.tracerTailCatchStart),
    0,
    1,
  );
  const effectiveTrail = Math.min(safeLength, trailLength) * (1 - catchU);
  const tail = clamp(head - effectiveTrail, 0, head);
  return { tail, head, opacity: baseOpacity * (1 - u * u) };
}

export interface BulletImpactQuery {
  readonly impact: 'actor' | 'vehicle' | 'world' | 'range' | 'remote';
  readonly surface: Surface;
  readonly deepWater: boolean;
  readonly heightAboveGround: number;
  readonly shieldHit?: boolean;
  readonly shieldBroken?: boolean;
}

export function waterSurfaceHit(
  ox: number,
  oy: number,
  oz: number,
  tx: number,
  ty: number,
  tz: number,
  seaLevel: number,
): { readonly x: number; readonly y: number; readonly z: number } | null {
  if (oy <= seaLevel || ty >= seaLevel) return null;
  const dy = ty - oy;
  if (Math.abs(dy) < 1e-6) return null;
  const t = (seaLevel - oy) / dy;
  if (t <= 0 || t >= 1) return null;
  return { x: ox + (tx - ox) * t, y: seaLevel, z: oz + (tz - oz) * t };
}

export function classifyBulletImpact(query: BulletImpactQuery): BulletSurface {
  if (query.impact === 'vehicle') return 'metal';
  if (query.impact === 'actor') return query.shieldHit || query.shieldBroken ? 'shield' : 'flesh';
  if (query.heightAboveGround <= BALLISTIC_FX.surfaceGroundMaxHeight) {
    if (query.deepWater || query.surface === 'water') return 'water';
    if (query.surface === 'sand') return 'sand';
    if (query.surface === 'grass') return 'grass';
  }
  return 'concrete';
}

export interface ImpactProfile {
  readonly dustCount: number;
  readonly dustColour: readonly [number, number, number];
  readonly dustAlpha: number;
  readonly dustStartSize: number;
  readonly dustEndSize: number;
  readonly dustSpeed: number;
  readonly dustLift: number;
  readonly dustLife: number;
  readonly dustTile: number;
  readonly sparkCount: number;
  readonly sparkColour: readonly [number, number, number];
  readonly sparkAltColour: readonly [number, number, number];
  readonly sparkStartSize: number;
  readonly sparkEndSize: number;
  readonly sparkSpeed: number;
  readonly sparkLift: number;
  readonly sparkLife: number;
  readonly ripple: boolean;
}

export const IMPACT_PROFILES: Readonly<Record<BulletSurface, ImpactProfile>> = {
  concrete: {
    dustCount: 5, dustColour: [0.68, 0.66, 0.63], dustAlpha: 0.44, dustStartSize: 0.16, dustEndSize: 0.72,
    dustSpeed: 2.1, dustLift: 1.15, dustLife: 0.52, dustTile: VAPOUR_TILE.dust,
    sparkCount: 4, sparkColour: [1.0, 0.84, 0.48], sparkAltColour: [0.85, 0.72, 0.55], sparkStartSize: 0.12,
    sparkEndSize: 0.02, sparkSpeed: 6.2, sparkLift: 2.2, sparkLife: 0.24, ripple: false,
  },
  metal: {
    dustCount: 2, dustColour: [0.24, 0.24, 0.26], dustAlpha: 0.3, dustStartSize: 0.12, dustEndSize: 0.48,
    dustSpeed: 1.4, dustLift: 0.8, dustLife: 0.36, dustTile: VAPOUR_TILE.exhaust,
    sparkCount: 11, sparkColour: [1.0, 0.72, 0.22], sparkAltColour: [1.0, 0.94, 0.68], sparkStartSize: 0.15,
    sparkEndSize: 0.025, sparkSpeed: 8.8, sparkLift: 3.1, sparkLife: 0.34, ripple: false,
  },
  sand: {
    dustCount: 6, dustColour: [0.78, 0.69, 0.52], dustAlpha: 0.48, dustStartSize: 0.18, dustEndSize: 0.86,
    dustSpeed: 2.4, dustLift: 1.9, dustLife: 0.62, dustTile: VAPOUR_TILE.dust,
    sparkCount: 4, sparkColour: [0.92, 0.82, 0.6], sparkAltColour: [0.78, 0.68, 0.48], sparkStartSize: 0.09,
    sparkEndSize: 0.02, sparkSpeed: 4.8, sparkLift: 3.4, sparkLife: 0.32, ripple: false,
  },
  grass: {
    dustCount: 5, dustColour: [0.38, 0.34, 0.22], dustAlpha: 0.42, dustStartSize: 0.16, dustEndSize: 0.7,
    dustSpeed: 2.0, dustLift: 1.65, dustLife: 0.54, dustTile: VAPOUR_TILE.dust,
    sparkCount: 4, sparkColour: [0.46, 0.58, 0.28], sparkAltColour: [0.42, 0.32, 0.2], sparkStartSize: 0.1,
    sparkEndSize: 0.02, sparkSpeed: 4.6, sparkLift: 3.2, sparkLife: 0.3, ripple: false,
  },
  water: {
    dustCount: 6, dustColour: [0.85, 0.93, 0.99], dustAlpha: 0.5, dustStartSize: 0.2, dustEndSize: 0.96,
    dustSpeed: 2.0, dustLift: 3.4, dustLife: 0.52, dustTile: VAPOUR_TILE.spray,
    sparkCount: 8, sparkColour: [0.88, 0.96, 1.0], sparkAltColour: [0.68, 0.88, 0.98], sparkStartSize: 0.13,
    sparkEndSize: 0.03, sparkSpeed: 4.5, sparkLift: 5.2, sparkLife: 0.42, ripple: true,
  },
  wood: {
    dustCount: 4, dustColour: [0.66, 0.48, 0.29], dustAlpha: 0.44, dustStartSize: 0.14, dustEndSize: 0.64,
    dustSpeed: 2.2, dustLift: 1.3, dustLife: 0.48, dustTile: VAPOUR_TILE.dust,
    sparkCount: 7, sparkColour: [0.88, 0.65, 0.36], sparkAltColour: [0.74, 0.48, 0.22], sparkStartSize: 0.13,
    sparkEndSize: 0.03, sparkSpeed: 6.4, sparkLift: 2.6, sparkLife: 0.32, ripple: false,
  },
  shield: {
    dustCount: 2, dustColour: [0.35, 0.82, 1.0], dustAlpha: 0.32, dustStartSize: 0.16, dustEndSize: 0.62,
    dustSpeed: 2.2, dustLift: 1.0, dustLife: 0.3, dustTile: VAPOUR_TILE.spray,
    sparkCount: 10, sparkColour: [0.3, 0.88, 1.0], sparkAltColour: [0.8, 0.97, 1.0], sparkStartSize: 0.16,
    sparkEndSize: 0.03, sparkSpeed: 7.4, sparkLift: 2.4, sparkLife: 0.3, ripple: false,
  },
  flesh: {
    dustCount: 2, dustColour: [0.72, 0.22, 0.18], dustAlpha: 0.34, dustStartSize: 0.12, dustEndSize: 0.46,
    dustSpeed: 1.6, dustLift: 0.9, dustLife: 0.28, dustTile: VAPOUR_TILE.dust,
    sparkCount: 6, sparkColour: [1.0, 0.42, 0.34], sparkAltColour: [1.0, 0.72, 0.44], sparkStartSize: 0.13,
    sparkEndSize: 0.025, sparkSpeed: 5.5, sparkLift: 2.1, sparkLife: 0.24, ripple: false,
  },
};
