import { maneuver } from './traffic-maneuver.ts';
import type { TrafficContext } from './road-users.ts';
import { M } from '../dmath.ts';
import { clamp } from '../math.ts';
import {
  CITIZEN_DRIVE,
  computeRouteDriveCommand,
  type CitizenDriveBody,
  type CitizenDriveCommand,
} from './citizen-drive.ts';
import { CITIZEN_DRIVER_WEIGHTS } from './citizen-driver-weights.ts';
import {
  CITIZEN_OBS_SIZE,
  CITIZEN_SENSOR,
  type CitizenObserveAgent,
  type CitizenVehicleObservation,
} from './citizen-sensors.ts';
import { CITIZEN_TRAFFIC } from './citizen-traffic.ts';
import { CITIZENS, type RoutePolyline } from './citizens.ts';

export const DRIVER_MLP = {
  inSize: CITIZEN_OBS_SIZE,
  h1: 48,
  h2: 32,
  outSize: 4,
  totalWeights: CITIZEN_OBS_SIZE * 48 + 48 + 48 * 32 + 32 + 32 * 4 + 4,
  steerResidualScale: 0.24,
  laneShiftScale: CITIZEN_TRAFFIC.bypassShiftMetres,
  laneShiftDeadzone: 0.35,
  bypassHoldThreshold: 0.35,
  bypassWreckSpeedScale: 0.62,
  bypassStalledSpeedScale: 0.58,
  bypassCloseGapMetres: 8.5,
  bypassCloseSpeedMin: 3.0,
  bypassCloseSpeedSlope: 0.65,
  leadLookaheadExtra: 16.0,
  earlyShiftGapMargin: 13.5,
  blockedLeadMargin: 2.0,
  blockedSlowSpeedFloor: 1.5,
  blockedSlowSpeedRatio: 0.35,
  activationClamp: 10,
  brakeEngageThreshold: 0.45,
  cornerOverspeedMargin: 1.4,
  stopDecelScale: 0.68,
  pedSafetyMargin: 1.1,
  pedStopFloor: 0.35,
  pedBlockGap: 3.2,
  stopGapFloor: 0.2,
  paceOverspeedMargin: 1.6,
  brakeGainDivisor: 3.0,
  pedBrakeGainDivisor: 2.5,
  minShieldBrake: 0.48,
  minPedBrake: 0.55,
} as const;

const W1_END = DRIVER_MLP.inSize * DRIVER_MLP.h1;
const B1_END = W1_END + DRIVER_MLP.h1;
const W2_END = B1_END + DRIVER_MLP.h1 * DRIVER_MLP.h2;
const B2_END = W2_END + DRIVER_MLP.h2;
const W3_END = B2_END + DRIVER_MLP.h2 * DRIVER_MLP.outSize;

const scratchH1 = new Float32Array(DRIVER_MLP.h1);
const scratchH2 = new Float32Array(DRIVER_MLP.h2);
const scratchOut = new Float32Array(DRIVER_MLP.outSize);

export function fastTanh(x: number): number {
  const c = clamp(x, -DRIVER_MLP.activationClamp, DRIVER_MLP.activationClamp);
  const e = M.exp(-2 * c);
  return (1 - e) / (1 + e);
}

export function fastSigmoid(x: number): number {
  const c = clamp(x, -DRIVER_MLP.activationClamp, DRIVER_MLP.activationClamp);
  return 1 / (1 + M.exp(-c));
}

export interface RawDriverMlpOutput {
  readonly throttle: number;
  readonly brake: number;
  readonly steerResidual: number;
  readonly laneShift: number;
}

export function forwardDriverMlp(
  features: Float32Array,
  weights: Float32Array = CITIZEN_DRIVER_WEIGHTS,
): RawDriverMlpOutput {
  const inSize = DRIVER_MLP.inSize;
  const h1 = DRIVER_MLP.h1;
  const h2 = DRIVER_MLP.h2;
  const outSize = DRIVER_MLP.outSize;

  for (let i = 0; i < h1; i++) {
    let sum = weights[W1_END + i] ?? 0;
    const row = i * inSize;
    for (let j = 0; j < inSize; j++) {
      sum += (weights[row + j] ?? 0) * (features[j] ?? 0);
    }
    scratchH1[i] = fastTanh(sum);
  }

  for (let i = 0; i < h2; i++) {
    let sum = weights[W2_END + i] ?? 0;
    const row = B1_END + i * h1;
    for (let j = 0; j < h1; j++) {
      sum += (weights[row + j] ?? 0) * (scratchH1[j] ?? 0);
    }
    scratchH2[i] = fastTanh(sum);
  }

  for (let i = 0; i < outSize; i++) {
    let sum = weights[W3_END + i] ?? 0;
    const row = B2_END + i * h2;
    for (let j = 0; j < h2; j++) {
      sum += (weights[row + j] ?? 0) * (scratchH2[j] ?? 0);
    }
    scratchOut[i] = sum;
  }

  return {
    throttle: fastSigmoid(scratchOut[0] ?? 0),
    brake: fastSigmoid(scratchOut[1] ?? 0),
    steerResidual: fastTanh(scratchOut[2] ?? 0) * DRIVER_MLP.steerResidualScale,
    laneShift: fastTanh(scratchOut[3] ?? 0) * DRIVER_MLP.laneShiftScale,
  };
}

export interface PolicyDriveDecision {
  readonly cmd: CitizenDriveCommand;
  readonly paceLimit: number;
  readonly shortLookahead?: boolean;
  readonly wantBypass: number;
  readonly blocked: boolean;
  readonly byPlayerOrDynamic: boolean;
  readonly emergencyStop: boolean;
}

export function applyDriverSafetyShield(
  agent: CitizenObserveAgent,
  obs: CitizenVehicleObservation,
  baseCmd: CitizenDriveCommand,
  raw: RawDriverMlpOutput,
  desiredSpeed: number,
  cornerLimit: number,
  followGap: number,
  vehicleBrake: number,
  allowStalledShift = true,
): PolicyDriveDecision {
  const maxSpeed = Math.max(CITIZENS.cruiseSpeedMs * 1.4, desiredSpeed, 1);
  const stopDecel = vehicleBrake * DRIVER_MLP.stopDecelScale;
  const speedCap = Math.min(desiredSpeed, cornerLimit);

  let paceLimit = speedCap;
  let throttle = clamp(raw.throttle, 0, speedCap / maxSpeed);
  let brake = clamp(raw.brake, 0, 1);
  let steer = clamp(baseCmd.steer + raw.steerResidual, -CITIZEN_DRIVE.maxSteer, CITIZEN_DRIVE.maxSteer);
  let wantBypass = 0;
  let blocked = false;

  const holdingLeftBypass = agent.bypassOffset < -DRIVER_MLP.bypassHoldThreshold && !obs.rightLaneClear;
  const holdingRightBypass = agent.bypassOffset > DRIVER_MLP.bypassHoldThreshold && !obs.leftLaneClear;
  if (!obs.redLightStop && (holdingLeftBypass || holdingRightBypass)) {
    wantBypass = holdingLeftBypass ? -CITIZEN_TRAFFIC.bypassShiftMetres : CITIZEN_TRAFFIC.bypassShiftMetres;
    paceLimit = Math.min(paceLimit, desiredSpeed * DRIVER_MLP.bypassWreckSpeedScale);
    throttle = Math.min(throttle, paceLimit / maxSpeed);
  }

  let initiatingBypass = false;
  if (obs.centerGap < followGap + DRIVER_MLP.leadLookaheadExtra) {
    const wantsWreckBypass =
      !obs.byPlayerOrDynamic && obs.leadWrecked && agent.blockedSeconds >= CITIZEN_TRAFFIC.wreckBypassAfterSeconds;
    const wantsStalledBypass =
      !obs.byPlayerOrDynamic && obs.leadStopped && agent.blockedSeconds >= CITIZEN_TRAFFIC.stalledBypassAfterSeconds;
    const mlWantsShift = Math.abs(raw.laneShift) >= DRIVER_MLP.laneShiftDeadzone;

    if (
      !obs.redLightStop
      && !obs.byPlayerOrDynamic
      && (wantsWreckBypass || (allowStalledShift && (wantsStalledBypass || (obs.leadStopped && mlWantsShift && obs.centerGap < followGap + DRIVER_MLP.earlyShiftGapMargin))))
    ) {
      const preferLeft = raw.laneShift < -DRIVER_MLP.laneShiftDeadzone
        ? true
        : raw.laneShift > DRIVER_MLP.laneShiftDeadzone
          ? false
          : obs.leadSignedSide >= 0;
      let chosenBypass = 0;
      if (preferLeft && obs.leftLaneClear) {
        chosenBypass = -CITIZEN_TRAFFIC.bypassShiftMetres;
      } else if (!preferLeft && obs.rightLaneClear) {
        chosenBypass = CITIZEN_TRAFFIC.bypassShiftMetres;
      } else if (obs.leftLaneClear) {
        chosenBypass = -CITIZEN_TRAFFIC.bypassShiftMetres;
      } else if (obs.rightLaneClear) {
        chosenBypass = CITIZEN_TRAFFIC.bypassShiftMetres;
      }
      if (chosenBypass !== 0) {
        wantBypass = chosenBypass;
        initiatingBypass = true;
        let cap = desiredSpeed * (wantsWreckBypass ? DRIVER_MLP.bypassWreckSpeedScale : DRIVER_MLP.bypassStalledSpeedScale);
        if (obs.centerGap < DRIVER_MLP.bypassCloseGapMetres) {
          cap = Math.min(cap, Math.max(DRIVER_MLP.bypassCloseSpeedMin, obs.centerGap * DRIVER_MLP.bypassCloseSpeedSlope));
        }
        paceLimit = Math.min(paceLimit, cap);
        throttle = Math.min(throttle, paceLimit / maxSpeed);
        if (agent.speed > cap + DRIVER_MLP.paceOverspeedMargin) {
          throttle = 0;
          brake = Math.max(brake, clamp((agent.speed - cap) / DRIVER_MLP.brakeGainDivisor, DRIVER_MLP.minShieldBrake, 1));
        }
      }
    }

    if (!initiatingBypass) {
      const brakeV = obs.centerGap <= DRIVER_MLP.stopGapFloor ? 0 : Math.sqrt(2 * stopDecel * obs.centerGap);
      const pace = !obs.byPlayerOrDynamic && obs.leadAligned > 0.45 && obs.leadSpeed > 0.4
        ? Math.min(speedCap, Math.max(0, obs.leadSpeed + (obs.centerGap - Math.max(2, followGap - 4)) * 0.65))
        : brakeV;
      const safeCap = Math.min(speedCap, pace);
      paceLimit = Math.min(paceLimit, safeCap);
      throttle = Math.min(throttle, paceLimit / maxSpeed);
      if (agent.speed > safeCap + DRIVER_MLP.paceOverspeedMargin || safeCap <= 0.1) {
        throttle = 0;
        brake = Math.max(brake, clamp((agent.speed - safeCap) / DRIVER_MLP.brakeGainDivisor, DRIVER_MLP.minShieldBrake, 1));
      }
      if (obs.byPlayerOrDynamic && obs.centerGap < followGap + 1.5) blocked = true;
      else if (
        !obs.redLightStop
        && (
          (obs.centerGap < 2.8 && safeCap < desiredSpeed * 0.45)
          || (obs.leadStopped && obs.centerGap < followGap + DRIVER_MLP.blockedLeadMargin && agent.speed < Math.max(DRIVER_MLP.blockedSlowSpeedFloor, desiredSpeed * DRIVER_MLP.blockedSlowSpeedRatio))
        )
      ) {
        blocked = true;
      }
    }
  }

  if (obs.pedHazardGap < CITIZEN_SENSOR.pedLookaheadMetres) {
    const effPedGap = Math.max(0, obs.pedHazardGap - DRIVER_MLP.pedSafetyMargin);
    const pedStopV = effPedGap <= DRIVER_MLP.pedStopFloor ? 0 : Math.sqrt(2 * stopDecel * effPedGap);
    paceLimit = Math.min(paceLimit, pedStopV);
    throttle = Math.min(throttle, paceLimit / maxSpeed);
    if (agent.speed > pedStopV + 0.25 || pedStopV <= 0.1) {
      throttle = 0;
      brake = Math.max(brake, clamp((agent.speed - pedStopV) / DRIVER_MLP.pedBrakeGainDivisor, DRIVER_MLP.minPedBrake, 1));
    }
    if (obs.pedHazardGap < DRIVER_MLP.pedBlockGap) blocked = true;
  }

  if (agent.speed > cornerLimit + DRIVER_MLP.cornerOverspeedMargin) {
    throttle = 0;
    brake = Math.max(brake, clamp((agent.speed - cornerLimit) / DRIVER_MLP.brakeGainDivisor, DRIVER_MLP.minShieldBrake, 1));
  }

  if (obs.redLightStop || desiredSpeed <= 0.05) {
    throttle = 0;
    brake = 1;
    wantBypass = 0;
  }

  if (obs.emergencyStop) {
    throttle = 0;
    brake = 1;
    steer = baseCmd.steer;
  }

  if (brake >= DRIVER_MLP.brakeEngageThreshold) {
    throttle = 0;
  } else {
    brake = 0;
  }

  return {
    paceLimit,
    cmd: { throttle, brake, steer, gear: 1 },
    wantBypass,
    blocked,
    byPlayerOrDynamic: obs.byPlayerOrDynamic,
    emergencyStop: obs.emergencyStop,
  };
}

export function evaluateCitizenDriverPolicy(
  agent: CitizenObserveAgent & CitizenDriveBody,
  route: RoutePolyline,
  obs: CitizenVehicleObservation,
  desiredSpeed: number,
  cornerLimit: number,
  followGap: number,
  vehicleBrake: number,
  weights: Float32Array = CITIZEN_DRIVER_WEIGHTS,
  traffic?: TrafficContext,
): PolicyDriveDecision {
  const maxSpeed = Math.max(CITIZENS.cruiseSpeedMs * 1.4, desiredSpeed, 1);
  let canShift = traffic === undefined;
  if (traffic && desiredSpeed > 0) {
    const plan = maneuver(agent, route, obs, traffic, Math.min(desiredSpeed, cornerLimit), maxSpeed, vehicleBrake);
    if (plan && 'queueLimit' in plan) {
      cornerLimit = Math.min(cornerLimit, plan.queueLimit);
    } else if (plan && 'shortRoute' in plan) canShift = true;
    else if (plan) return plan;
  }
  const baseCmd = computeRouteDriveCommand(agent, route, Math.min(desiredSpeed, cornerLimit), maxSpeed);
  const raw = forwardDriverMlp(obs.features, weights);
  return applyDriverSafetyShield(agent, obs, baseCmd, raw, desiredSpeed, cornerLimit, followGap, vehicleBrake, canShift);
}
