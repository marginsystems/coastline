import { clamp } from '../../sim/math.ts';
import type { Surface } from '../../sim/world/world.ts';
import { SFX_PACE } from './sfx-variation.ts';
import { BACKFIRES, BOOST_ENDS, BOOST_STARTS, GEAR_SHIFTS, TURBO_BLOWOFFS, type ShotSound } from './sounds.ts';

export const DRIVE_ACOUSTICS = {
  curbMinStrike: 0.35,
  curbMaxStrike: 6.5,
  curbIntensityMin: 0.15,
  curbIntensityMax: 0.75,
  landMinSpeed: 1.1,
  landHardSpeed: 5.2,
  landMaxSpeed: 12,
  landIntensityMin: 0.2,
  thumpCooldownSeconds: 0.11,
  landChirpVolume: 0.28,
  curbShakeMin: 0.03,
  curbShakeMax: 0.18,
  upshiftVolume: 0.36,
  upshiftCrackleMinRpm: 0.8,
  upshiftCrackleMinThrottle: 0.82,
  upshiftCrackleVolume: 0.38,
  downshiftMinPrevGear: 1,
  downshiftMinSpeed: 12,
  downshiftMinRpm: 0.42,
  downshiftBurbleVolume: 0.25,
  downshiftCooldownSeconds: 0.9,
  waterSplashMinSpeed: 5,
  waterSplashVolume: 0.48,
  waterSplashCooldownSeconds: 0.55,
  wetnessSplashThreshold: 0.15,
  wetRoadSplashMinSpeed: 10,
  roadSnapMinSpeed: 14,
  roadSnapChirpVolume: 0.24,
  boostStartVolume: 0.65,
  boostEndVolume: 0.42,
  blowoffMinThrottle: 0.7,
  blowoffReleaseThrottle: 0.2,
  blowoffMinRpm: 0.65,
  blowoffMinSpeed: 20,
  blowoffVolume: 0.38,
  backfireVolume: 0.42,
} as const;

export interface SuspensionCue {
  readonly intensity: number;
  readonly hardLanding: boolean;
  readonly shake: number;
}

export type ShiftAcousticKind = 'none' | 'upshift' | 'upshift-crackle' | 'downshift-burble';

export function evaluateSuspensionCue(curbStrike: number, landed: number): SuspensionCue | null {
  const safeCurb = Number.isFinite(curbStrike) && curbStrike >= DRIVE_ACOUSTICS.curbMinStrike ? curbStrike : 0;
  const safeLand = Number.isFinite(landed) && landed >= DRIVE_ACOUSTICS.landMinSpeed ? landed : 0;
  if (safeCurb <= 0 && safeLand <= 0) return null;
  const curbNorm = safeCurb > 0
    ? clamp(
        (safeCurb - DRIVE_ACOUSTICS.curbMinStrike) / (DRIVE_ACOUSTICS.curbMaxStrike - DRIVE_ACOUSTICS.curbMinStrike),
        DRIVE_ACOUSTICS.curbIntensityMin,
        DRIVE_ACOUSTICS.curbIntensityMax,
      )
    : 0;
  const landNorm = safeLand > 0
    ? clamp(
        (safeLand - DRIVE_ACOUSTICS.landMinSpeed) / (DRIVE_ACOUSTICS.landMaxSpeed - DRIVE_ACOUSTICS.landMinSpeed),
        DRIVE_ACOUSTICS.landIntensityMin,
        1,
      )
    : 0;
  const intensity = Math.max(curbNorm, landNorm);
  const hardLanding = safeLand >= DRIVE_ACOUSTICS.landHardSpeed;
  const shake = clamp(
    DRIVE_ACOUSTICS.curbShakeMin + intensity * (DRIVE_ACOUSTICS.curbShakeMax - DRIVE_ACOUSTICS.curbShakeMin),
    DRIVE_ACOUSTICS.curbShakeMin,
    DRIVE_ACOUSTICS.curbShakeMax,
  );
  return { intensity, hardLanding, shake };
}

export function classifyShiftAcoustic(
  gearBefore: number,
  gearAfter: number,
  rpm: number,
  throttle: number,
  speed: number,
  boosting: boolean,
  reversing = false,
): ShiftAcousticKind {
  if (reversing) return 'none';
  if (gearAfter > gearBefore && gearBefore >= 0) {
    const hotShift = boosting || (rpm >= DRIVE_ACOUSTICS.upshiftCrackleMinRpm && throttle >= DRIVE_ACOUSTICS.upshiftCrackleMinThrottle);
    return hotShift ? 'upshift-crackle' : 'upshift';
  }
  if (
    gearAfter < gearBefore &&
    gearBefore >= DRIVE_ACOUSTICS.downshiftMinPrevGear &&
    gearAfter >= 0 &&
    speed >= DRIVE_ACOUSTICS.downshiftMinSpeed &&
    rpm >= DRIVE_ACOUSTICS.downshiftMinRpm
  ) {
    return 'downshift-burble';
  }
  return 'none';
}

export interface DriveAcousticsStep {
  readonly gearBefore: number;
  readonly gearAfter: number;
  readonly rpm: number;
  readonly throttle: number;
  readonly speed: number;
  readonly reversing?: boolean;
  readonly boosting: boolean;
  readonly onRoad: boolean;
  readonly surface: Surface;
  readonly wetness: number;
  readonly curbStrike: number;
  readonly landed: number;
  readonly hadCrashImpact: boolean;
  readonly dt: number;
}

export interface DriveAcousticsHooks {
  playVaried(group: string, pool: readonly ShotSound[], cooldown: number, baseVolume: number): boolean;
  playSound(name: ShotSound, volume: number): void;
  playSuspensionThump(intensity: number, hardLanding: boolean): void;
  onShift(): void;
  shakeCar(amount: number): void;
  random?: () => number;
}

export interface DriveAcousticsTracker {
  step(sample: DriveAcousticsStep): void;
  reset(): void;
}

export function createDriveAcousticsTracker(hooks: DriveAcousticsHooks): DriveAcousticsTracker {
  const random = hooks.random ?? Math.random;
  let lastThrottle = 0;
  let throttleHeld = 0;
  let boostHeld = 0;
  let wasBoosting = false;
  let wasOnRoad = true;
  let wasInWater = false;
  let thumpCooldown = 0;
  let downshiftCooldown = 0;
  let splashCooldown = 0;

  return {
    reset() {
      lastThrottle = 0;
      throttleHeld = 0;
      boostHeld = 0;
      wasBoosting = false;
      wasOnRoad = true;
      wasInWater = false;
      thumpCooldown = 0;
      downshiftCooldown = 0;
      splashCooldown = 0;
    },
    step(s) {
      thumpCooldown = Math.max(0, thumpCooldown - s.dt);
      downshiftCooldown = Math.max(0, downshiftCooldown - s.dt);
      splashCooldown = Math.max(0, splashCooldown - s.dt);

      const susp = evaluateSuspensionCue(s.curbStrike, s.landed);
      if (susp && thumpCooldown <= 0) {
        thumpCooldown = DRIVE_ACOUSTICS.thumpCooldownSeconds;
        hooks.playSuspensionThump(susp.intensity, susp.hardLanding);
        if (!s.hadCrashImpact) hooks.shakeCar(susp.shake);
        if (susp.hardLanding && s.onRoad) {
          hooks.playVaried('chirp', ['tyre-chirp'], SFX_PACE.chirpCooldown, DRIVE_ACOUSTICS.landChirpVolume);
        }
      }

      const shiftKind = classifyShiftAcoustic(s.gearBefore, s.gearAfter, s.rpm, s.throttle, s.speed, s.boosting, s.reversing);
      if (shiftKind === 'upshift' || shiftKind === 'upshift-crackle') {
        hooks.playVaried('gear', GEAR_SHIFTS, SFX_PACE.gearShiftCooldown, DRIVE_ACOUSTICS.upshiftVolume);
        hooks.onShift();
        if (shiftKind === 'upshift-crackle') {
          hooks.playVaried('backfire', BACKFIRES, SFX_PACE.backfireCooldown, DRIVE_ACOUSTICS.upshiftCrackleVolume);
        }
      } else if (shiftKind === 'downshift-burble' && downshiftCooldown <= 0) {
        downshiftCooldown = DRIVE_ACOUSTICS.downshiftCooldownSeconds;
        hooks.playVaried('backfire', BACKFIRES, SFX_PACE.backfireCooldown, DRIVE_ACOUSTICS.downshiftBurbleVolume);
        hooks.onShift();
      }

      if (s.boosting && !wasBoosting) {
        hooks.playVaried('boost-start', BOOST_STARTS, SFX_PACE.boostStartCooldown, DRIVE_ACOUSTICS.boostStartVolume);
        boostHeld = 0;
      }
      if (s.boosting) boostHeld += s.dt;
      if (!s.boosting && wasBoosting && boostHeld >= SFX_PACE.boostEndMinHold) {
        hooks.playVaried('boost-end', BOOST_ENDS, SFX_PACE.boostEndCooldown, DRIVE_ACOUSTICS.boostEndVolume);
      }
      wasBoosting = s.boosting;

      if (s.throttle > DRIVE_ACOUSTICS.blowoffMinThrottle) throttleHeld += s.dt;
      if (
        lastThrottle > DRIVE_ACOUSTICS.blowoffMinThrottle &&
        s.throttle < DRIVE_ACOUSTICS.blowoffReleaseThrottle &&
        throttleHeld >= SFX_PACE.blowoffMinHold &&
        s.rpm > DRIVE_ACOUSTICS.blowoffMinRpm &&
        s.speed > DRIVE_ACOUSTICS.blowoffMinSpeed
      ) {
        hooks.playVaried('blowoff', TURBO_BLOWOFFS, SFX_PACE.blowoffCooldown, DRIVE_ACOUSTICS.blowoffVolume);
        if (random() < SFX_PACE.backfireChance) {
          hooks.playVaried('backfire', BACKFIRES, SFX_PACE.backfireCooldown, DRIVE_ACOUSTICS.backfireVolume);
        }
      }
      if (s.throttle <= DRIVE_ACOUSTICS.blowoffMinThrottle) throttleHeld = 0;
      lastThrottle = s.throttle;

      const inWater = s.surface === 'water';
      const wetRoadSnap = s.onRoad && !wasOnRoad && s.wetness >= DRIVE_ACOUSTICS.wetnessSplashThreshold && s.speed >= DRIVE_ACOUSTICS.wetRoadSplashMinSpeed;
      if (((inWater && !wasInWater && s.speed >= DRIVE_ACOUSTICS.waterSplashMinSpeed) || wetRoadSnap) && splashCooldown <= 0) {
        splashCooldown = DRIVE_ACOUSTICS.waterSplashCooldownSeconds;
        hooks.playSound('splash', DRIVE_ACOUSTICS.waterSplashVolume);
      } else if (s.onRoad && !wasOnRoad && !wasInWater && s.wetness < DRIVE_ACOUSTICS.wetnessSplashThreshold && s.speed >= DRIVE_ACOUSTICS.roadSnapMinSpeed) {
        hooks.playVaried('chirp', ['tyre-chirp'], SFX_PACE.chirpCooldown, DRIVE_ACOUSTICS.roadSnapChirpVolume);
      }
      wasInWater = inWater;
      wasOnRoad = s.onRoad;
    },
  };
}
