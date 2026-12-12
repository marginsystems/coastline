import { CAR, type CarState } from './car.ts';
import { M } from './dmath.ts';
import { clamp, lerp } from './math.ts';

export const TRANSMISSION_TUNE = {
  gearCount: CAR.gearTopSpeeds.length,
  shiftCooldownSeconds: 0.14,
  revMatchDuration: 0.24,
  revMatchRpmBoost: 0.16,
  overrevLimiterRpm: 0.99,
  overrevAccelScale: 0.2,
  downshiftSafeRatio: 1.0,
  perfectShiftMinRpm: 0.84,
  perfectShiftMaxRpm: 0.96,
  shiftPromptRpm: 0.86,
  rpmFloor: 0.2,
  rpmIdle: 0.28,
  rpmSpan: 0.72,
  gearLowOverlap: 0.55,
  lugAccelMin: 0.72,
  launchMaxSpeed: 1.8,
  launchReleaseMaxSpeed: 2.6,
  launchThrottleMin: 0.65,
  launchBrakeMin: 0.5,
  launchStagingRpm: 0.68,
  launchWindowMin: 0.58,
  launchWindowMax: 0.82,
  launchChargeRate: 1.35,
  launchDecayRate: 2.2,
  launchReadyCharge: 0.35,
  launchBoostDuration: 1.15,
  launchAccelBonus: 1.38,
  launchStagingAccelScale: 0,
  radToDeg: 180 / M.PI,
  slipMaxDeg: 75,
  slipMinSpeed: 1.5,
  tyreWarnPressure: 0.65,
  tyreFlatPressure: 0.15,
} as const;

export type TransmissionMode = 'auto' | 'manual';

export type ShiftQuality = 'none' | 'perfect' | 'rev-match' | 'launch';

export interface ManualDriveState {
  mode: TransmissionMode;
  gear: number;
  shiftCooldown: number;
  revMatchTimer: number;
  launchArmed: boolean;
  launchCharge: number;
  launchBoostTimer: number;
  lastShiftQuality: ShiftQuality;
}

export interface ManualDriveInput {
  readonly speed: number;
  readonly forwardSpeed: number;
  readonly throttle: number;
  readonly brake: number;
  readonly handbrake: boolean;
  readonly airborne: boolean;
  readonly dt: number;
}

export interface ManualDriveStep {
  readonly overrideGear: number | null;
  readonly overrideRpm: number | null;
  readonly accelScale: number;
  readonly revMatchBlip: boolean;
  readonly launchStaging: boolean;
  readonly launchCharge: number;
  readonly launchFired: boolean;
}

export interface UpshiftResult {
  readonly shifted: boolean;
  readonly perfect: boolean;
}

export interface DownshiftResult {
  readonly shifted: boolean;
  readonly overrevBlocked: boolean;
}

export interface TyreTelemetry {
  readonly fl: number;
  readonly fr: number;
  readonly rl: number;
  readonly rr: number;
  readonly anyFlat: boolean;
  readonly slipDeg: number;
}

function clampGear(gear: number): number {
  const finite = Number.isFinite(gear) ? Math.round(gear) : 0;
  return clamp(finite, 0, TRANSMISSION_TUNE.gearCount - 1);
}

export function createManualDriveState(mode: TransmissionMode = 'auto'): ManualDriveState {
  return {
    mode,
    gear: 0,
    shiftCooldown: 0,
    revMatchTimer: 0,
    launchArmed: false,
    launchCharge: 0,
    launchBoostTimer: 0,
    lastShiftQuality: 'none',
  };
}

export function resetManualTransient(state: ManualDriveState, syncGear?: number): void {
  if (syncGear !== undefined) state.gear = clampGear(syncGear);
  state.shiftCooldown = 0;
  state.revMatchTimer = 0;
  state.launchArmed = false;
  state.launchCharge = 0;
  state.launchBoostTimer = 0;
  state.lastShiftQuality = 'none';
}

export function toggleTransmissionMode(state: ManualDriveState, currentAutoGear: number): TransmissionMode {
  state.mode = state.mode === 'auto' ? 'manual' : 'auto';
  state.gear = clampGear(currentAutoGear);
  state.shiftCooldown = 0;
  state.revMatchTimer = 0;
  state.lastShiftQuality = 'none';
  return state.mode;
}

export function manualRpmFor(forwardSpeed: number, gear: number): number {
  const tops = CAR.gearTopSpeeds;
  const index = clampGear(gear);
  const low = index === 0 ? 0 : (tops[index - 1] ?? 0) * TRANSMISSION_TUNE.gearLowOverlap;
  const high = tops[index] ?? CAR.boostTopSpeed;
  const span = Math.max(1, high - low);
  const raw = TRANSMISSION_TUNE.rpmIdle + TRANSMISSION_TUNE.rpmSpan * (Math.abs(forwardSpeed) - low) / span;
  return clamp(raw, TRANSMISSION_TUNE.rpmFloor, TRANSMISSION_TUNE.overrevLimiterRpm);
}

export function requestUpshift(state: ManualDriveState, currentRpm: number): UpshiftResult {
  if (state.mode !== 'manual' || state.shiftCooldown > 0 || state.gear >= TRANSMISSION_TUNE.gearCount - 1) {
    return { shifted: false, perfect: false };
  }
  state.gear = clampGear(state.gear + 1);
  state.shiftCooldown = TRANSMISSION_TUNE.shiftCooldownSeconds;
  state.revMatchTimer = 0;
  const perfect = Number.isFinite(currentRpm)
    && currentRpm >= TRANSMISSION_TUNE.perfectShiftMinRpm
    && currentRpm <= TRANSMISSION_TUNE.perfectShiftMaxRpm;
  state.lastShiftQuality = perfect ? 'perfect' : 'none';
  return { shifted: true, perfect };
}

export function requestDownshift(state: ManualDriveState, currentSpeed: number): DownshiftResult {
  if (state.mode !== 'manual' || state.shiftCooldown > 0 || state.gear <= 0) {
    return { shifted: false, overrevBlocked: false };
  }
  const targetGear = state.gear - 1;
  const targetTop = CAR.gearTopSpeeds[targetGear] ?? CAR.topSpeed;
  const safeMaxSpeed = targetTop * TRANSMISSION_TUNE.downshiftSafeRatio;
  if (Math.abs(currentSpeed) > safeMaxSpeed) {
    return { shifted: false, overrevBlocked: true };
  }
  state.gear = targetGear;
  state.shiftCooldown = TRANSMISSION_TUNE.shiftCooldownSeconds;
  state.revMatchTimer = TRANSMISSION_TUNE.revMatchDuration;
  state.lastShiftQuality = 'rev-match';
  return { shifted: true, overrevBlocked: false };
}

function stagingRpmFor(charge: number): number {
  const ramp = clamp(charge / TRANSMISSION_TUNE.launchReadyCharge, 0, 1);
  return lerp(TRANSMISSION_TUNE.launchWindowMin, TRANSMISSION_TUNE.launchStagingRpm, ramp);
}

function manualGearAccelScale(forwardSpeed: number, gear: number): number {
  const tops = CAR.gearTopSpeeds;
  const index = clampGear(gear);
  const absSpeed = Math.abs(forwardSpeed);
  const top = tops[index] ?? CAR.boostTopSpeed;
  if (index < TRANSMISSION_TUNE.gearCount - 1 && absSpeed >= top) {
    return TRANSMISSION_TUNE.overrevAccelScale;
  }
  if (index > 0) {
    const lugLimit = (tops[index - 1] ?? 0) * TRANSMISSION_TUNE.gearLowOverlap;
    if (lugLimit > 0 && absSpeed < lugLimit) {
      return lerp(TRANSMISSION_TUNE.lugAccelMin, 1, clamp(absSpeed / lugLimit, 0, 1));
    }
  }
  return 1;
}

export function stepManualDrive(state: ManualDriveState, input: ManualDriveInput): ManualDriveStep {
  const dt = Number.isFinite(input.dt) ? Math.max(0, input.dt) : 0;
  const speed = Number.isFinite(input.speed) ? Math.max(0, input.speed) : 0;
  const forwardSpeed = Number.isFinite(input.forwardSpeed) ? input.forwardSpeed : 0;

  state.shiftCooldown = Math.max(0, state.shiftCooldown - dt);
  state.revMatchTimer = Math.max(0, state.revMatchTimer - dt);
  state.launchBoostTimer = Math.max(0, state.launchBoostTimer - dt);

  const brakeHeld = input.brake >= TRANSMISSION_TUNE.launchBrakeMin || input.handbrake;
  const throttleHeld = input.throttle >= TRANSMISSION_TUNE.launchThrottleMin;
  const launchStaging = !input.airborne && speed < TRANSMISSION_TUNE.launchMaxSpeed && throttleHeld && brakeHeld;

  let launchFired = false;
  if (launchStaging) {
    state.launchArmed = true;
    state.launchCharge = clamp(state.launchCharge + TRANSMISSION_TUNE.launchChargeRate * dt, 0, 1);
  } else {
    if (state.launchArmed) {
      const stagedRpm = stagingRpmFor(state.launchCharge);
      const inWindow = stagedRpm >= TRANSMISSION_TUNE.launchWindowMin && stagedRpm <= TRANSMISSION_TUNE.launchWindowMax;
      const releasedClean = !input.airborne
        && throttleHeld
        && !brakeHeld
        && speed < TRANSMISSION_TUNE.launchReleaseMaxSpeed
        && state.launchCharge >= TRANSMISSION_TUNE.launchReadyCharge
        && inWindow;
      if (releasedClean) {
        launchFired = true;
        state.launchBoostTimer = TRANSMISSION_TUNE.launchBoostDuration;
        state.lastShiftQuality = 'launch';
        state.launchCharge = 0;
      } else {
        state.launchCharge = Math.max(0, state.launchCharge - TRANSMISSION_TUNE.launchDecayRate * dt);
      }
      state.launchArmed = false;
    } else {
      state.launchCharge = Math.max(0, state.launchCharge - TRANSMISSION_TUNE.launchDecayRate * dt);
    }
  }

  const revMatchBlip = state.revMatchTimer > 0;
  const launchBoostActive = !input.airborne && state.launchBoostTimer > 0;
  const boostFactor = launchBoostActive ? TRANSMISSION_TUNE.launchAccelBonus : 1;

  if (launchStaging) {
    return {
      overrideGear: state.mode === 'manual' ? state.gear : null,
      overrideRpm: stagingRpmFor(state.launchCharge),
      accelScale: TRANSMISSION_TUNE.launchStagingAccelScale,
      revMatchBlip,
      launchStaging: true,
      launchCharge: state.launchCharge,
      launchFired: false,
    };
  }

  if (state.mode === 'auto') {
    return {
      overrideGear: null,
      overrideRpm: null,
      accelScale: boostFactor,
      revMatchBlip: false,
      launchStaging: false,
      launchCharge: state.launchCharge,
      launchFired,
    };
  }

  let rpm = manualRpmFor(forwardSpeed, state.gear);
  if (revMatchBlip) {
    const blipShare = clamp(state.revMatchTimer / TRANSMISSION_TUNE.revMatchDuration, 0, 1);
    rpm = clamp(rpm + TRANSMISSION_TUNE.revMatchRpmBoost * blipShare, TRANSMISSION_TUNE.rpmFloor, TRANSMISSION_TUNE.overrevLimiterRpm);
  }
  const gearAccel = manualGearAccelScale(forwardSpeed, state.gear);

  return {
    overrideGear: state.gear,
    overrideRpm: rpm,
    accelScale: gearAccel * boostFactor,
    revMatchBlip,
    launchStaging: false,
    launchCharge: state.launchCharge,
    launchFired,
  };
}

export function sampleVehicleTelemetry(car: Pick<CarState, 'slip' | 'speed' | 'structure'>): TyreTelemetry {
  let fl = 1;
  let fr = 1;
  let rl = 1;
  let rr = 1;
  const wheels = car.structure?.wheels;
  if (wheels) {
    for (const wheel of wheels) {
      const pressure = clamp(Number.isFinite(wheel.pressure) ? wheel.pressure : 1, 0, 1);
      if (wheel.z > 0) {
        if (wheel.x > 0) fl = pressure;
        else if (wheel.x < 0) fr = pressure;
      } else if (wheel.z < 0) {
        if (wheel.x > 0) rl = pressure;
        else if (wheel.x < 0) rr = pressure;
      }
    }
  }
  const flatThreshold = TRANSMISSION_TUNE.tyreFlatPressure;
  const anyFlat = fl <= flatThreshold || fr <= flatThreshold || rl <= flatThreshold || rr <= flatThreshold;
  const moving = Number.isFinite(car.speed) && car.speed >= TRANSMISSION_TUNE.slipMinSpeed;
  const rawDeg = moving && Number.isFinite(car.slip) ? Math.abs(car.slip) * TRANSMISSION_TUNE.radToDeg : 0;
  const slipDeg = clamp(rawDeg, 0, TRANSMISSION_TUNE.slipMaxDeg);
  return { fl, fr, rl, rr, anyFlat, slipDeg };
}
