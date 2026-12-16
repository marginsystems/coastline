import type { Surface } from '../../sim/world/world.ts';
import type { WeaponId } from '../../sim/weapons.ts';

export const FOOT_MOTION_TUNE = {
  walkStrideMetres: 1.78,
  sprintStrideMetres: 2.25,
  crouchStrideMetres: 1.38,
  minMoveMetresPerFrame: 0.008,
  maxStepDistMetres: 2.5,
  jumpMinVy: 4.5,
  landMinFallSpeed: 3.2,
  landMaxFallSpeed: 16.0,
  slideFovKick: 3.6,
  mantleFovKick: 1.5,
} as const;

export interface FootMotionSnapshot {
  readonly onFoot: boolean;
  readonly alive: boolean;
  readonly ragdoll: boolean;
  readonly x: number;
  readonly z: number;
  readonly vy: number;
  readonly grounded: boolean;
  readonly sprinting: boolean;
  readonly crouched: boolean;
  readonly sliding: boolean;
  readonly mantling: boolean;
  readonly swimming: boolean;
  readonly surface: Surface;
  readonly sheltered?: boolean;
  readonly activeSlot: number;
  readonly weapon: WeaponId | null;
}

export interface FootMotionHooks {
  onStep(surface: Surface, sprinting: boolean, crouched: boolean, sheltered?: boolean): void;
  onJump(): void;
  onLand(intensity: number): void;
  onSlideStart(): void;
  onMantleStart(): void;
  onWeaponDraw(weapon: WeaponId): void;
}

export interface FootMotionTracker {
  update(snap: FootMotionSnapshot): void;
}

export function createFootMotionTracker(hooks: FootMotionHooks): FootMotionTracker {
  let initialized = false;
  let wasOnFoot = false;
  let prevX = 0;
  let prevZ = 0;
  let prevVy = 0;
  let prevGrounded = true;
  let prevSliding = false;
  let prevMantling = false;
  let peakFallSpeed = 0;
  let strideAccum = 0;
  let prevWeaponKey = '';

  const resetMotion = (snap: FootMotionSnapshot): void => {
    prevX = snap.x;
    prevZ = snap.z;
    prevVy = snap.vy;
    prevGrounded = snap.grounded;
    prevSliding = snap.sliding;
    prevMantling = snap.mantling;
    peakFallSpeed = 0;
    strideAccum = 0;
    prevWeaponKey = snap.weapon ? `${snap.activeSlot}:${snap.weapon}` : '';
  };

  return {
    update(snap) {
      const active = snap.onFoot && snap.alive && !snap.ragdoll;
      if (!initialized) {
        initialized = true;
        wasOnFoot = active;
        resetMotion(snap);
        return;
      }
      if (!active) {
        wasOnFoot = false;
        resetMotion(snap);
        return;
      }
      if (!wasOnFoot) {
        wasOnFoot = true;
        resetMotion(snap);
        return;
      }

      const weaponKey = snap.weapon ? `${snap.activeSlot}:${snap.weapon}` : '';
      if (snap.weapon && weaponKey !== prevWeaponKey) {
        hooks.onWeaponDraw(snap.weapon);
      }
      prevWeaponKey = weaponKey;

      if (snap.sliding && !prevSliding) hooks.onSlideStart();
      if (snap.mantling && !prevMantling) hooks.onMantleStart();

      const jumped =
        !snap.grounded &&
        !snap.swimming &&
        !snap.mantling &&
        snap.vy >= FOOT_MOTION_TUNE.jumpMinVy &&
        (prevGrounded || prevVy < FOOT_MOTION_TUNE.jumpMinVy * 0.5);
      if (jumped) {
        peakFallSpeed = 0;
        hooks.onJump();
      }
      if (snap.mantling || snap.swimming) {
        peakFallSpeed = 0;
      } else if (!snap.grounded) {
        if (-snap.vy > peakFallSpeed) peakFallSpeed = -snap.vy;
      }
      if (!prevGrounded && snap.grounded && !snap.swimming) {
        if (peakFallSpeed >= FOOT_MOTION_TUNE.landMinFallSpeed) {
          const span = FOOT_MOTION_TUNE.landMaxFallSpeed - FOOT_MOTION_TUNE.landMinFallSpeed;
          const intensity = Math.max(0.15, Math.min(1, (peakFallSpeed - FOOT_MOTION_TUNE.landMinFallSpeed) / span));
          hooks.onLand(intensity);
        }
        peakFallSpeed = 0;
        strideAccum = 0;
      }

      const travel = Math.hypot(snap.x - prevX, snap.z - prevZ);
      if (
        snap.grounded &&
        !snap.sliding &&
        !snap.mantling &&
        !snap.swimming &&
        travel >= FOOT_MOTION_TUNE.minMoveMetresPerFrame &&
        travel <= FOOT_MOTION_TUNE.maxStepDistMetres
      ) {
        strideAccum += travel;
        const stride = snap.sprinting
          ? FOOT_MOTION_TUNE.sprintStrideMetres
          : snap.crouched
            ? FOOT_MOTION_TUNE.crouchStrideMetres
            : FOOT_MOTION_TUNE.walkStrideMetres;
        if (strideAccum >= stride) {
          strideAccum %= stride;
          hooks.onStep(snap.surface, snap.sprinting, snap.crouched, Boolean(snap.sheltered));
        }
      } else if (!snap.grounded || snap.sliding || snap.mantling || snap.swimming || travel > FOOT_MOTION_TUNE.maxStepDistMetres) {
        strideAccum = 0;
      }

      prevX = snap.x;
      prevZ = snap.z;
      prevVy = snap.vy;
      prevGrounded = snap.grounded;
      prevSliding = snap.sliding;
      prevMantling = snap.mantling;
    },
  };
}
