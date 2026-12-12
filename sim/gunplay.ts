import { M } from './dmath.ts';
import { clamp } from './math.ts';
import { WEAPONS, type WeaponId } from './weapons.ts';

export type WeaponFireMode = 'auto' | 'burst' | 'semi';

export type ActiveReloadResult = 'perfect' | 'jam' | 'ignored';

export interface WeaponGunplayProfile {
  readonly bloomPerShot: number;
  readonly maxBloom: number;
  readonly bloomRecoveryPerSec: number;
  readonly adsSpreadMult: number;
  readonly recoilPitchBase: number;
  readonly recoilPitchClimbPerShot: number;
  readonly recoilPitchCapMult: number;
  readonly recoilPitchJitterShare: number;
  readonly recoilYawRightPull: number;
  readonly recoilYawPullStartShot: number;
  readonly recoilYawPullRampShots: number;
  readonly recoilYawJitter: number;
  readonly recoilZigzagAmp: number;
}

export const GUNPLAY_TUNE = {
  crouchSpreadMult: 0.72,
  airSpreadMult: 1.45,
  adsBloomScale: 0.62,
  crouchRecoilMult: 0.78,
  adsRecoilMult: 0.82,
  burstCount: 3,
  burstIntervalSec: 0.068,
  burstCooldownBonusSec: 0.14,
  burstBloomMult: 0.72,
  semiBloomMult: 0.56,
  burstSpreadMult: 0.88,
  semiSpreadMult: 0.8,
  burstRecoilMult: 0.88,
  semiRecoilMult: 0.84,
  shotIndexResetSec: 0.42,
  timerEps: 1e-9,
  swayFreqPitchHz: 1.42,
  swayFreqYawHz: 0.74,
  swayPitchPrimaryWeight: 0.72,
  swayPitchSecondaryWeight: 0.28,
  swayAmpPitchRad: 0.0068,
  swayAmpYawRad: 0.0096,
  swayBreathDamping: 0.12,
  swayExhaustedScale: 1.38,
  breathDrainPerSec: 1 / 3.8,
  breathRecoverPerSec: 0.52,
  breathExhaustedThreshold: 0.3,
  weapons: {
    ar: {
      bloomPerShot: 0.004,
      maxBloom: 0.044,
      bloomRecoveryPerSec: 0.088,
      adsSpreadMult: 0.32,
      recoilPitchBase: 0.014,
      recoilPitchClimbPerShot: 0.0018,
      recoilPitchCapMult: 1.75,
      recoilPitchJitterShare: 0.06,
      recoilYawRightPull: 0.0064,
      recoilYawPullStartShot: 3,
      recoilYawPullRampShots: 4,
      recoilYawJitter: 0.0014,
      recoilZigzagAmp: 0,
    },
    smg: {
      bloomPerShot: 0.0032,
      maxBloom: 0.052,
      bloomRecoveryPerSec: 0.115,
      adsSpreadMult: 0.54,
      recoilPitchBase: 0.0085,
      recoilPitchClimbPerShot: 0.00045,
      recoilPitchCapMult: 1.3,
      recoilPitchJitterShare: 0.06,
      recoilYawRightPull: 0,
      recoilYawPullStartShot: 0,
      recoilYawPullRampShots: 1,
      recoilYawJitter: 0.0015,
      recoilZigzagAmp: 0.0066,
    },
    shotgun: {
      bloomPerShot: 0.012,
      maxBloom: 0.036,
      bloomRecoveryPerSec: 0.075,
      adsSpreadMult: 0.76,
      recoilPitchBase: 0.076,
      recoilPitchClimbPerShot: 0.004,
      recoilPitchCapMult: 1.2,
      recoilPitchJitterShare: 0.06,
      recoilYawRightPull: 0,
      recoilYawPullStartShot: 0,
      recoilYawPullRampShots: 1,
      recoilYawJitter: 0.0085,
      recoilZigzagAmp: 0,
    },
    sniper: {
      bloomPerShot: 0.016,
      maxBloom: 0.04,
      bloomRecoveryPerSec: 0.068,
      adsSpreadMult: 0.04,
      recoilPitchBase: 0.112,
      recoilPitchClimbPerShot: 0.003,
      recoilPitchCapMult: 1.12,
      recoilPitchJitterShare: 0.04,
      recoilYawRightPull: 0,
      recoilYawPullStartShot: 0,
      recoilYawPullRampShots: 1,
      recoilYawJitter: 0.0042,
      recoilZigzagAmp: 0,
    },
  },
} as const satisfies {
  readonly crouchSpreadMult: number;
  readonly airSpreadMult: number;
  readonly adsBloomScale: number;
  readonly crouchRecoilMult: number;
  readonly adsRecoilMult: number;
  readonly burstCount: number;
  readonly burstIntervalSec: number;
  readonly burstCooldownBonusSec: number;
  readonly burstBloomMult: number;
  readonly semiBloomMult: number;
  readonly burstSpreadMult: number;
  readonly semiSpreadMult: number;
  readonly burstRecoilMult: number;
  readonly semiRecoilMult: number;
  readonly shotIndexResetSec: number;
  readonly timerEps: number;
  readonly swayFreqPitchHz: number;
  readonly swayFreqYawHz: number;
  readonly swayPitchPrimaryWeight: number;
  readonly swayPitchSecondaryWeight: number;
  readonly swayAmpPitchRad: number;
  readonly swayAmpYawRad: number;
  readonly swayBreathDamping: number;
  readonly swayExhaustedScale: number;
  readonly breathDrainPerSec: number;
  readonly breathRecoverPerSec: number;
  readonly breathExhaustedThreshold: number;
  readonly weapons: Readonly<Record<WeaponId, WeaponGunplayProfile>>;
};

export const ACTIVE_RELOAD = {
  windowStart: 0.48,
  windowEnd: 0.66,
  perfectRemainScale: 0.15,
  jamPenaltySec: 0.45,
} as const;

export const SHELL_RELOAD = {
  firstShellSec: 0.52,
  perShellSec: 0.36,
} as const;

const WEAPON_FIRE_MODES: Readonly<Record<WeaponId, readonly WeaponFireMode[]>> = {
  ar: ['auto', 'burst', 'semi'],
  smg: ['auto', 'burst'],
  shotgun: ['semi'],
  sniper: ['semi'],
};

const FIRE_MODE_LABELS: Readonly<Record<WeaponFireMode, string>> = {
  auto: 'AUTO',
  burst: 'BURST',
  semi: 'SEMI',
};

export interface GunplayState {
  weaponId: WeaponId;
  fireMode: WeaponFireMode;
  bloom: number;
  shotIndex: number;
  timeSinceShot: number;
  swayPhase: number;
  breathStamina: number;
  breathExhausted: boolean;
  burstRemaining: number;
  burstTimer: number;
}

export interface GunplayStepResult {
  readonly swayPitch: number;
  readonly swayYaw: number;
  readonly breathStamina: number;
  readonly breathActive: boolean;
  readonly breathExhausted: boolean;
}

export interface ShotBallisticsOptions {
  readonly ads: boolean;
  readonly moving: boolean;
  readonly crouched: boolean;
  readonly airborne: boolean;
  readonly fireMode: WeaponFireMode;
}

export interface ShotBallistics {
  readonly spreadRad: number;
  readonly kickPitch: number;
  readonly kickYaw: number;
}

export interface ShellReloadStep {
  readonly timer: number;
  readonly shellsLoaded: number;
  readonly done: boolean;
}

export function availableFireModes(weaponId: WeaponId): readonly WeaponFireMode[] {
  return WEAPON_FIRE_MODES[weaponId];
}

export function defaultFireMode(weaponId: WeaponId): WeaponFireMode {
  return WEAPON_FIRE_MODES[weaponId][0] ?? 'semi';
}

export function cycleFireMode(weaponId: WeaponId, current: WeaponFireMode): WeaponFireMode {
  const modes = WEAPON_FIRE_MODES[weaponId];
  const index = modes.indexOf(current);
  if (index < 0) return defaultFireMode(weaponId);
  return modes[(index + 1) % modes.length] ?? defaultFireMode(weaponId);
}

export function fireModeLabel(mode: WeaponFireMode): string {
  return FIRE_MODE_LABELS[mode];
}

export function createGunplayState(weaponId: WeaponId = 'ar'): GunplayState {
  return {
    weaponId,
    fireMode: defaultFireMode(weaponId),
    bloom: 0,
    shotIndex: 0,
    timeSinceShot: 0,
    swayPhase: 0,
    breathStamina: 1,
    breathExhausted: false,
    burstRemaining: 0,
    burstTimer: 0,
  };
}

export function resetGunplayForWeapon(state: GunplayState, weaponId: WeaponId): void {
  state.weaponId = weaponId;
  state.fireMode = defaultFireMode(weaponId);
  state.bloom = 0;
  state.shotIndex = 0;
  state.timeSinceShot = 0;
  state.swayPhase = 0;
  state.burstRemaining = 0;
  state.burstTimer = 0;
}

export function stepGunplay(
  state: GunplayState,
  weaponId: WeaponId,
  dt: number,
  ads: boolean,
  holdingBreath: boolean,
  firing: boolean,
): GunplayStepResult {
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const profile = GUNPLAY_TUNE.weapons[weaponId];

  if (firing) {
    state.timeSinceShot = 0;
  } else {
    state.timeSinceShot += safeDt;
    state.bloom = Math.max(0, state.bloom - profile.bloomRecoveryPerSec * safeDt);
    if (state.timeSinceShot >= GUNPLAY_TUNE.shotIndexResetSec || state.bloom <= 0) {
      state.shotIndex = 0;
    }
  }

  if (state.burstTimer > 0) {
    state.burstTimer = Math.max(0, state.burstTimer - safeDt);
  }

  const scopedSniper = weaponId === 'sniper' && ads;
  const wantsHold = scopedSniper && holdingBreath && !state.breathExhausted && state.breathStamina > 0;
  if (wantsHold) {
    state.breathStamina = clamp(state.breathStamina - GUNPLAY_TUNE.breathDrainPerSec * safeDt, 0, 1);
    if (state.breathStamina <= 0) {
      state.breathExhausted = true;
    }
  } else {
    state.breathStamina = clamp(state.breathStamina + GUNPLAY_TUNE.breathRecoverPerSec * safeDt, 0, 1);
    if (
      state.breathExhausted
      && (((!holdingBreath || !scopedSniper) && state.breathStamina >= GUNPLAY_TUNE.breathExhaustedThreshold) || state.breathStamina >= 1)
    ) {
      state.breathExhausted = false;
    }
  }

  const breathActive = wantsHold && state.breathStamina > 0;
  if (!scopedSniper) {
    return {
      swayPitch: 0,
      swayYaw: 0,
      breathStamina: state.breathStamina,
      breathActive: false,
      breathExhausted: state.breathExhausted,
    };
  }

  state.swayPhase += safeDt;
  const damping = breathActive
    ? GUNPLAY_TUNE.swayBreathDamping
    : state.breathExhausted
      ? GUNPLAY_TUNE.swayExhaustedScale
      : 1;
  const twoPi = M.PI * 2;
  const yawAngle = state.swayPhase * GUNPLAY_TUNE.swayFreqYawHz * twoPi;
  const pitchAngle = state.swayPhase * GUNPLAY_TUNE.swayFreqPitchHz * twoPi;
  const swayYaw = M.sin(yawAngle) * GUNPLAY_TUNE.swayAmpYawRad * damping;
  const swayPitch = (
    M.sin(pitchAngle) * GUNPLAY_TUNE.swayPitchPrimaryWeight
    + M.cos(yawAngle) * GUNPLAY_TUNE.swayPitchSecondaryWeight
  ) * GUNPLAY_TUNE.swayAmpPitchRad * damping;

  return {
    swayPitch,
    swayYaw,
    breathStamina: state.breathStamina,
    breathActive,
    breathExhausted: state.breathExhausted,
  };
}

export function computeShotBallistics(
  state: GunplayState,
  weaponId: WeaponId,
  opts: ShotBallisticsOptions,
  rng: () => number,
): ShotBallistics {
  const def = WEAPONS[weaponId];
  const profile = GUNPLAY_TUNE.weapons[weaponId];
  const shotIdx = state.shotIndex;

  const modeSpreadMult = opts.fireMode === 'semi'
    ? GUNPLAY_TUNE.semiSpreadMult
    : opts.fireMode === 'burst'
      ? GUNPLAY_TUNE.burstSpreadMult
      : 1;
  const modeBloomMult = opts.fireMode === 'semi'
    ? GUNPLAY_TUNE.semiBloomMult
    : opts.fireMode === 'burst'
      ? GUNPLAY_TUNE.burstBloomMult
      : 1;
  const modeRecoilMult = opts.fireMode === 'semi'
    ? GUNPLAY_TUNE.semiRecoilMult
    : opts.fireMode === 'burst'
      ? GUNPLAY_TUNE.burstRecoilMult
      : 1;

  const bloomShare = state.bloom * (opts.ads ? GUNPLAY_TUNE.adsBloomScale : 1);
  const moveAdd = opts.moving ? def.moveSpread : 0;
  const crouchSpreadMult = opts.crouched ? GUNPLAY_TUNE.crouchSpreadMult : 1;
  const adsSpreadMult = opts.ads ? profile.adsSpreadMult : 1;
  const airSpreadMult = opts.airborne ? GUNPLAY_TUNE.airSpreadMult : 1;
  const spreadRad = Math.max(0, (def.spread + bloomShare + moveAdd) * airSpreadMult * crouchSpreadMult * adsSpreadMult * modeSpreadMult);

  state.bloom = clamp(state.bloom + profile.bloomPerShot * modeBloomMult * crouchSpreadMult, 0, profile.maxBloom);
  state.shotIndex = shotIdx + 1;
  state.timeSinceShot = 0;
  state.weaponId = weaponId;
  state.fireMode = opts.fireMode;

  const r1 = clamp(rng(), 0, 1);
  const r2 = clamp(rng(), 0, 1);
  const jitterPitch = r1 * 2 - 1;
  const jitterYaw = r2 * 2 - 1;

  const recoilScale = (opts.crouched ? GUNPLAY_TUNE.crouchRecoilMult : 1)
    * (opts.ads ? GUNPLAY_TUNE.adsRecoilMult : 1)
    * modeRecoilMult;

  const pitchBase = Math.min(
    profile.recoilPitchBase * profile.recoilPitchCapMult,
    profile.recoilPitchBase + shotIdx * profile.recoilPitchClimbPerShot,
  );
  const kickPitch = pitchBase * (1 + jitterPitch * profile.recoilPitchJitterShare) * recoilScale;

  let yawRaw = jitterYaw * profile.recoilYawJitter;
  if (profile.recoilZigzagAmp > 0) {
    const zigSign = shotIdx % 2 === 0 ? 1 : -1;
    yawRaw += zigSign * profile.recoilZigzagAmp;
  } else if (profile.recoilYawRightPull > 0 && shotIdx >= profile.recoilYawPullStartShot) {
    const pullSteps = shotIdx - profile.recoilYawPullStartShot + 1;
    const pullFactor = Math.min(1, pullSteps / profile.recoilYawPullRampShots);
    yawRaw += profile.recoilYawRightPull * pullFactor;
  }
  const kickYaw = yawRaw * recoilScale;

  return { spreadRad, kickPitch, kickYaw };
}

export function evaluateActiveReload(progress01: number, alreadyAttempted: boolean): ActiveReloadResult {
  if (alreadyAttempted || !Number.isFinite(progress01) || progress01 <= 0 || progress01 >= 1) {
    return 'ignored';
  }
  if (progress01 >= ACTIVE_RELOAD.windowStart && progress01 <= ACTIVE_RELOAD.windowEnd) {
    return 'perfect';
  }
  return 'jam';
}

export function stepShellReload(
  timer: number,
  ammoInMag: number,
  magCap: number,
  reserve: number,
  dt: number,
): ShellReloadStep {
  const safeMag = Number.isFinite(ammoInMag) ? Math.max(0, Math.floor(ammoInMag)) : 0;
  const safeCap = Number.isFinite(magCap) ? Math.max(0, Math.floor(magCap)) : 0;
  const safeReserve = Number.isFinite(reserve) ? Math.max(0, Math.floor(reserve)) : 0;
  const maxLoadable = Math.min(Math.max(0, safeCap - safeMag), safeReserve);
  if (maxLoadable <= 0) {
    return { timer: 0, shellsLoaded: 0, done: true };
  }
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const startTimer = Number.isFinite(timer) ? timer : SHELL_RELOAD.firstShellSec;
  if (safeDt <= 0) {
    return { timer: Math.max(0, startTimer), shellsLoaded: 0, done: false };
  }
  let nextTimer = startTimer - safeDt;
  let shellsLoaded = 0;
  while (nextTimer <= GUNPLAY_TUNE.timerEps && shellsLoaded < maxLoadable) {
    if (nextTimer > 0) nextTimer = 0;
    shellsLoaded += 1;
    if (shellsLoaded < maxLoadable) {
      nextTimer += SHELL_RELOAD.perShellSec;
    } else {
      nextTimer = 0;
    }
  }
  const done = shellsLoaded >= maxLoadable;
  return {
    timer: done ? 0 : Math.max(0, nextTimer),
    shellsLoaded,
    done,
  };
}
