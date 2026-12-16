import { createChassis, strikeBody, type Chassis } from './chassis.ts';
import { DRAFT } from './drafting.ts';
import { clamp, damp, lerp, mod, smoothstep, wrapAngle } from './math.ts';
import { locate, sampleAt, type Track } from './track.ts';
import { CAR_TUNES, type CarTune } from './tuning.ts';

export interface CarHandling {
  readonly handbrakeDecel: number;
  readonly handbrakeGrip: number;
  readonly powerSlideGrip: number;
  readonly slideSpeedKeep: number;
  readonly driftYawRate: number;
  readonly driftLateralLimit: number;
  readonly carveYawRate: number;
  readonly handbrakeYawRate: number;
  readonly handbrakeYawLimit: number;
  readonly steerInRate?: number;
  readonly steerHighSpeedRate?: number;
  readonly steerOutRate?: number;
  readonly yawResponse?: number;
  readonly driftYawResponse?: number;
  readonly handbrakeYawResponse?: number;
  readonly maxYawRate?: number;
  readonly driftEnterSlip?: number;
  readonly driftExitSlip?: number;
  readonly gripLossRate?: number;
  readonly gripRecoveryRate?: number;
  readonly slideCatchRate?: number;
  readonly selfAlign?: number;
  readonly driftThrust?: number;
  readonly loadShiftYawGain?: number;
  readonly loadShiftGripLoss?: number;
  readonly kickThrottle?: number;
  readonly kickSteer?: number;
  readonly kickSeconds?: number;
}

export interface VehicleGrip {
  readonly slideCorneringScale: number;
  readonly tyreAcceleration: number;
  readonly wheelbase: number;
  readonly steerAngle: number;
  readonly rollingAcceleration: number;
  readonly dragFactor: number;
  readonly topSpeed?: number;
  readonly boostTopSpeed?: number;
}

export interface StepCarOptions {
  readonly draft?: number;
  readonly tune?: CarTune;
  readonly roughDrag?: number;
  readonly handling?: CarHandling;
  readonly vehicleGrip?: VehicleGrip;
}

export interface CarDrive {
  readonly boosting: boolean;
  readonly steerCurve: number;
  readonly traction: number;
  readonly draft: number;
}

export const COASTING: CarDrive = { boosting: false, steerCurve: 0, traction: 1, draft: 0 };

export interface CarInput {
  readonly throttle: number;
  readonly brake: number;
  readonly steer: number;
  readonly handbrake: boolean;
  readonly boost: boolean;
  readonly dive?: boolean;
}

export const IDLE_INPUT: CarInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false };

export interface CarState {
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  yawRate: number;
  steer: number;
  wheelAngle: number;
  kick: number;
  powerOverHold: number;
  grip: number;
  drifting: boolean;
  slip: number;
  speed: number;
  forwardSpeed: number;
  boost: number;
  boosting: boolean;
  boostCooldown: number;
  boostRechargeTime: number;
  gear: number;
  rpm: number;
  wheelSpin: number;
  trackIndex: number;
  lateral: number;
  progress: number;
  distance: number;
  onRoad: boolean;
  wallContact: boolean;
  wallNx: number;
  wallNz: number;
  impact: number;
  structure?: Chassis;
  impactNx: number;
  impactNz: number;
  damage: number;
  longAccel: number;
  latAccel: number;
  armorScale?: number;
}

export const CAR = {
  engineAccel: 12,
  boostAccel: 11,
  topSpeed: 52,
  boostTopSpeed: 68,
  reverseAccel: 8,
  reverseTopSpeed: 14,
  brakeDecel: 26,
  handbrakeDecel: 8,
  handbrakeYawRate: 2.9,
  handbrakeYawLimit: 64,
  handbrakeYawResponse: 9,
  carveYawRate: 1.2,
  carveLateralLimit: 36,
  handbrakePull: 2.4,
  engineBrake: 1.6,
  drag: 0.035,
  offRoadDrag: 0.9,
  offRoadGrip: 0.6,
  gripFull: 12.5,
  gripPowerSlide: 1.35,
  gripHandbrake: 0.55,
  gripLossRate: 10.5,
  gripRecoveryRate: 2.2,
  slideCatchRate: 7,
  slideSteerRange: [0.15, 0.45],
  handbrakeCarveSteerRange: [0.15, 0.75],
  slidePedalRange: [0.2, 0.8],
  driftHoldAngle: [0.18, 0.4],
  driftHoldGain: 0.35,
  driftYawReserve: 0.3,
  driftEnterSlip: 0.32,
  driftExitSlip: 0.08,
  driftMinSpeed: 5,
  powerOverMaxSpeed: 6,
  powerOverKickSeconds: 0.22,
  kickThrottle: 0.95,
  kickSteer: 0.98,
  kickMinSpeed: 18,
  kickMaxSpeed: 28,
  kickSeconds: 1.8,
  brakeFlickMinSpeed: 18,
  wheelbase: 2.5,
  maxSteerAngle: 0.62,
  highSpeedWheelAngle: 0.3,
  wheelVisualRate: 24,
  wheelSpeedLow: 14,
  wheelSpeedHigh: 56,
  wheelSlideSlipLow: 0.12,
  wheelSlideSlipHigh: 0.55,
  wheelDriftSlipShare: 0.75,
  wheelDriftSteerShare: 0.55,
  maxYawRate: 2.85,
  lateralAccelLimit: 32,
  gripBlendPower: 4,
  minKinematicYaw: 1e-4,
  slideRollSpeed: 4,
  driftYawRate: 2.15,
  driftLateralLimit: 44,
  selfAlign: 0.55,
  yawResponse: 15,
  driftYawResponse: 7.5,
  steerInRate: 12,
  steerHighSpeedRate: 9.5,
  steerSpeedLow: 14,
  steerSpeedHigh: 52,
  steerOutRate: 15,
  steerLinearShare: 0.92,
  slideSpeedKeep: 0.93,
  sidewaysSpeedKeep: 0.65,
  gripSpeedKeep: 0.97,
  boostDrain: 0.34,
  boostMinToFire: 0.25,
  boostReleaseCooldown: 0.75,
  boostEmptyCooldown: 1.75,
  boostRechargeBase: 0.14,
  boostRechargeSpeedBonus: 0.26,
  boostRechargeMinSpeed: 14,
  boostRechargeSpeedRef: 42,
  boostRechargeRampSeconds: 1.1,
  boostRechargeRampMin: 0.4,
  boostRechargeRampMax: 1.35,
  boostDriftGain: 0.28,
  boostDriftCooldownTrim: 0.6,
  bodyRadius: 1.12,
  halfLength: 2.28,
  halfWidth: 0.98,
  wallCurveSagittaScale: 0.5,
  wallRestitution: 0.22,
  wallScrub: 0.016,
  wallAlign: 0.025,
  wallAlignMaxSnap: 0.4,
  wallSlideAlignRate: 4.5,
  wallAlignMinSpeed: 2,
  wallAlignFullSpeed: 14,
  wallSpinBounce: 0.15,
  wallHardYawKeep: 0.5,
  hardImpact: 2,
  driftThrust: 0.5,
  donutThrust: 0.22,
  donutYawRate: 3.1,
  gearTopSpeeds: [13, 22, 31, 40, 49, 72],
  gridMetresBeforeLine: 14,
  damageFreeImpact: 6,
  damagePerImpactSpeed: 0.0145,
  damagedPullLoss: 0.15,
  launchRevSpeed: 4,
  launchRevBoost: 0.48,
  nearZero: 1e-4,
  loadShiftDecel: 9,
  loadShiftGripLoss: 0.75,
  loadShiftYawGain: 0.6,
  loadShiftSpeedRange: [12, 22],
  loadShiftSteerRange: [0.1, 0.7],
} as const;

export const STOCK_HANDLING: CarHandling = {
  handbrakeDecel: CAR.handbrakeDecel,
  handbrakeGrip: CAR.gripHandbrake,
  powerSlideGrip: CAR.gripPowerSlide,
  slideSpeedKeep: CAR.slideSpeedKeep,
  driftYawRate: CAR.driftYawRate,
  driftLateralLimit: CAR.driftLateralLimit,
  carveYawRate: CAR.carveYawRate,
  handbrakeYawRate: CAR.handbrakeYawRate,
  handbrakeYawLimit: CAR.handbrakeYawLimit,
};

export const BOOST_FULL = 1;
const DOWNSHIFT_MARGIN = 3;

export function carWallReach(yaw: number, nx: number, nz: number, curvature = 0): number {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const lx = fz, lz = -fx;
  const box = CAR.halfLength * Math.abs(fx * nx + fz * nz) + CAR.halfWidth * Math.abs(lx * nx + lz * nz);
  return box + CAR.wallCurveSagittaScale * Math.abs(curvature) * CAR.halfLength * CAR.halfLength;
}

function placeOnTrack(car: CarState, track: Track, index: number): void {
  const sample = sampleAt(track, index);
  car.x = sample.x;
  car.z = sample.z;
  car.yaw = Math.atan2(sample.tx, sample.tz);
  car.vx = 0;
  car.vz = 0;
  car.yawRate = 0;
  car.steer = 0;
  car.wheelAngle = 0;
  car.kick = 0;
  car.powerOverHold = 0;
  car.grip = CAR.gripFull;
  car.drifting = false;
  car.slip = 0;
  car.speed = 0;
  car.forwardSpeed = 0;
  car.boosting = false;
  car.boostCooldown = 0;
  car.boostRechargeTime = 0;
  car.trackIndex = index;
  car.lateral = 0;
  car.progress = sample.s;
  car.impact = 0;
  car.wallContact = false;
  car.wallNx = 0;
  car.wallNz = 0;
  car.onRoad = true;
  car.longAccel = 0;
  car.latAccel = 0;
}

export function createCar(track: Track): CarState {
  const car: CarState = {
    x: 0, z: 0, yaw: 0, vx: 0, vz: 0, yawRate: 0, steer: 0, wheelAngle: 0, kick: 0, powerOverHold: 0, grip: CAR.gripFull, drifting: false, slip: 0, speed: 0, forwardSpeed: 0,
    boost: 0.5, boosting: false, boostCooldown: 0, boostRechargeTime: 0, gear: 0, rpm: 0.2, wheelSpin: 0, trackIndex: 0, lateral: 0, progress: 0, distance: 0,
    onRoad: true, wallContact: false, wallNx: 0, wallNz: 0, impact: 0, impactNx: 0, impactNz: 0, damage: 0, longAccel: 0, latAccel: 0,
  };
  const gridSamples = Math.round(CAR.gridMetresBeforeLine / track.spacing);
  placeOnTrack(car, track, track.samples.length - gridSamples);
  car.distance = -gridSamples * track.spacing;
  return car;
}

export function moveAlongTrack(car: CarState, track: Track, metres: number): void {
  placeOnTrack(car, track, mod(Math.round(metres / track.spacing), track.samples.length));
  car.distance = car.progress - track.length;
}

export function resetToTrack(car: CarState, track: Track): void {
  placeOnTrack(car, track, car.trackIndex);
}

export function repairCar(car: CarState): void {
  car.damage = 0;
  if (car.structure) car.structure = createChassis(car.structure.kind);
}

export function gearFor(forwardSpeed: number, current: number): number {
  const tops = CAR.gearTopSpeeds;
  const speed = Math.abs(forwardSpeed);
  let gear = clamp(current, 0, tops.length - 1);
  while (gear < tops.length - 1 && speed > (tops[gear] ?? 0)) gear++;
  while (gear > 0 && speed < (tops[gear - 1] ?? 0) - DOWNSHIFT_MARGIN) gear--;
  return gear;
}

function rpmFor(forwardSpeed: number, gear: number): number {
  const tops = CAR.gearTopSpeeds;
  const low = gear === 0 ? 0 : (tops[gear - 1] ?? 0) * 0.55;
  const high = tops[gear] ?? CAR.boostTopSpeed;
  return clamp(0.28 + 0.72 * (Math.abs(forwardSpeed) - low) / (high - low), 0.2, 1);
}

function driveAcceleration(
  input: CarInput,
  forwardSpeed: number,
  boosting: boolean,
  thrust: number,
  draft: number,
  accelScale: number,
  handbrakeDecel: number,
  dt: number,
  brakeScale = 1,
  boostScale = 1,
  topSpeed: number = CAR.topSpeed,
  boostTopSpeed: number = CAR.boostTopSpeed,
): number {
  let next = forwardSpeed;
  if (input.throttle > 0) {
    if (next < -0.5) next = Math.min(0, next + CAR.brakeDecel * brakeScale * input.throttle * dt);
    else {
      const boostTopBonus = boostScale > 1 ? 4.5 * (boostScale - 1) : 0;
      const top = (boosting ? boostTopSpeed + boostTopBonus : topSpeed) + draft * DRAFT.topSpeedBonus;
      const pull = (CAR.engineAccel * accelScale * (1 + draft * DRAFT.accelBonus)) + (boosting ? CAR.boostAccel * boostScale : 0);
      next += input.throttle * pull * thrust * Math.max(0, 1 - (Math.max(next, 0) / top) ** 2) * dt;
    }
  }
  if (input.brake > 0) {
    if (next > 0.5) next = Math.max(0, next - CAR.brakeDecel * brakeScale * input.brake * dt);
    else next -= input.brake * CAR.reverseAccel * Math.max(0, 1 - (Math.abs(Math.min(next, 0)) / CAR.reverseTopSpeed) ** 2) * dt;
  }
  if (input.throttle === 0 && input.brake === 0) next -= Math.sign(next) * Math.min(CAR.engineBrake * dt, Math.abs(next));
  if (input.handbrake) next -= Math.sign(next) * Math.min(handbrakeDecel * dt, Math.abs(next));
  return next;
}

export function strikeCar(car: CarState, impact: number, nx: number, nz: number, bias = 0): void {
  if (impact <= car.impact) return;
  strikeBody(car, impact, nx, nz, bias);
  car.impact = impact;
  car.impactNx = nx;
  car.impactNz = nz;
  car.damage = Math.min(1, car.damage + Math.max(0, impact - CAR.damageFreeImpact) * CAR.damagePerImpactSpeed * (car.armorScale ?? 1));
}

function clampCarToWall(car: CarState, sample: ReturnType<typeof sampleAt>, wallOffset: number): number {
  const limit = Math.max(0, wallOffset - carWallReach(car.yaw, sample.nx, sample.nz, sample.curvature));
  const over = Math.abs(car.lateral) - limit;
  if (over <= 0) return 0;
  const side = Math.sign(car.lateral) || 1;
  car.x -= sample.nx * side * over;
  car.z -= sample.nz * side * over;
  car.lateral = side * limit;
  return over;
}

function collideWithWalls(car: CarState, track: Track, dt: number): void {
  const sample = sampleAt(track, car.trackIndex);
  car.impact = 0;
  car.wallContact = false;
  car.wallNx = 0;
  car.wallNz = 0;
  if (clampCarToWall(car, sample, track.wallOffset) <= 0) return;
  const side = Math.sign(car.lateral) || 1;
  const ox = sample.nx * side, oz = sample.nz * side;
  car.wallContact = true;
  car.wallNx = ox;
  car.wallNz = oz;

  const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
  const lx = fz, lz = -fx;
  const sL = fx * ox + fz * oz >= 0 ? CAR.halfLength : -CAR.halfLength;
  const sW = lx * ox + lz * oz >= 0 ? CAR.halfWidth : -CAR.halfWidth;
  const rx = fx * sL + lx * sW, rz = fz * sL + lz * sW;
  if ((rz * ox - rx * oz) * car.yawRate > 0) car.yawRate = -car.yawRate * CAR.wallSpinBounce;

  const outward = car.vx * ox + car.vz * oz;
  if (outward > 0) {
    strikeCar(car, outward, ox, oz);
    car.vx -= ox * outward * (1 + CAR.wallRestitution);
    car.vz -= oz * outward * (1 + CAR.wallRestitution);
    const scrub = clamp(1 - outward * CAR.wallScrub, 0.6, 1);
    car.vx *= scrub;
    car.vz *= scrub;
    if (outward > CAR.hardImpact) car.yawRate *= CAR.wallHardYawKeep;
  }

  const alongSpeed = Math.abs(car.vx * sample.tx + car.vz * sample.tz);
  if (outward > 0 || alongSpeed > CAR.wallAlignMinSpeed) {
    const headingAlong = fx * sample.tx + fz * sample.tz >= 0 ? 1 : -1;
    const wallYaw = Math.atan2(sample.tx * headingAlong, sample.tz * headingAlong);
    const turn = wrapAngle(wallYaw - car.yaw);
    const snap = outward > 0 ? clamp(outward * CAR.wallAlign, 0, CAR.wallAlignMaxSnap) : 0;
    const slide = (1 - Math.exp(-CAR.wallSlideAlignRate * dt)) * smoothstep(CAR.wallAlignMinSpeed, CAR.wallAlignFullSpeed, alongSpeed);
    car.yaw = wrapAngle(car.yaw + turn * Math.max(snap, slide));
    clampCarToWall(car, sample, track.wallOffset);
  }
}

export function driveCar(car: CarState, input: CarInput, offRoad: boolean, dt: number, options: StepCarOptions = {}): CarDrive {
  const tune = options.tune ?? CAR_TUNES.street;
  car.armorScale = tune.armorScale ?? 1;
  const vehicle = options.vehicleGrip;
  const handling = options.handling ?? STOCK_HANDLING;
  const draft = clamp(options.draft ?? 0, 0, 1);
  const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
  const lx = fz, lz = -fx;
  let forward = car.vx * fx + car.vz * fz;
  let lateral = car.vx * lx + car.vz * lz;
  const speed = Math.hypot(forward, lateral);

  const steerInRate = handling.steerInRate ?? CAR.steerInRate;
  const steerHighSpeedRate = handling.steerHighSpeedRate ?? CAR.steerHighSpeedRate;
  const steerOutRate = handling.steerOutRate ?? CAR.steerOutRate;
  const steerIn = lerp(steerInRate, steerHighSpeedRate, smoothstep(CAR.steerSpeedLow, CAR.steerSpeedHigh, speed));
  car.steer = damp(car.steer, input.steer, Math.abs(input.steer) > Math.abs(car.steer) ? steerIn : steerOutRate, dt);
  const steerCurve = Math.sign(car.steer) * (CAR.steerLinearShare * Math.abs(car.steer) + (1 - CAR.steerLinearShare) * car.steer * car.steer);

  const slip = speed > 2 ? Math.atan2(lateral, Math.abs(forward)) : 0;
  const kickThrottle = handling.kickThrottle ?? CAR.kickThrottle;
  const kickSteer = handling.kickSteer ?? CAR.kickSteer;
  const kickSeconds = handling.kickSeconds ?? CAR.kickSeconds;
  const driftEnterSlip = handling.driftEnterSlip ?? CAR.driftEnterSlip;
  const driftExitSlip = handling.driftExitSlip ?? CAR.driftExitSlip;
  const pushingLow = input.throttle > 0.8 && Math.abs(car.steer) > 0.85 && speed > 1.5 && speed < CAR.powerOverMaxSpeed;
  const pushingHigh = input.throttle > kickThrottle && Math.abs(car.steer) > kickSteer && speed > CAR.kickMinSpeed && speed < CAR.kickMaxSpeed;
  car.kick = pushingHigh ? car.kick + dt : 0;
  car.powerOverHold = pushingLow ? car.powerOverHold + dt : 0;
  const powerOver = pushingLow && car.powerOverHold > CAR.powerOverKickSeconds;
  const brakeFlick = input.brake > 0.5 && Math.abs(car.steer) > 0.6 && speed > CAR.brakeFlickMinSpeed;
  const provoked = powerOver || brakeFlick || (pushingHigh && car.kick > kickSeconds) || (input.handbrake && speed > CAR.driftMinSpeed);
  if (!car.drifting) car.drifting = provoked || (speed > CAR.driftMinSpeed && Math.abs(slip) > driftEnterSlip);
  else if (speed < 1.2 || (!provoked && Math.abs(slip) < driftExitSlip)) car.drifting = false;

  const steeringIntoSlide = Math.abs(slip) < driftExitSlip ? Math.abs(car.steer) : -Math.sign(slip) * car.steer;
  const slidePedal = Math.max(input.throttle, brakeFlick ? input.brake : 0);
  const sustaining = smoothstep(...CAR.slideSteerRange, steeringIntoSlide) * smoothstep(...CAR.slidePedalRange, slidePedal);
  const fullGrip = CAR.gripFull * tune.gripScale;
  const loadShift = clamp(-car.longAccel / CAR.loadShiftDecel, 0, 1) * smoothstep(...CAR.loadShiftSpeedRange, speed) * (offRoad ? 0 : 1);
  const tuckIn = car.drifting ? 0 : loadShift * smoothstep(...CAR.loadShiftSteerRange, Math.abs(car.steer));
  const loadShiftGripLoss = handling.loadShiftGripLoss ?? CAR.loadShiftGripLoss;
  let gripTarget = fullGrip * (1 - loadShiftGripLoss * tuckIn);
  if (input.handbrake && speed > 3) gripTarget = handling.handbrakeGrip;
  else if (car.drifting) gripTarget = lerp(fullGrip, handling.powerSlideGrip * tune.slideGripScale, sustaining);
  const gripLossRate = handling.gripLossRate ?? CAR.gripLossRate;
  const gripRecoveryRate = handling.gripRecoveryRate ?? CAR.gripRecoveryRate;
  const slideCatchRate = handling.slideCatchRate ?? CAR.slideCatchRate;
  const recoveryRate = lerp(slideCatchRate, gripRecoveryRate, sustaining);
  car.grip = damp(car.grip, gripTarget, gripTarget < car.grip ? gripLossRate : recoveryRate, dt);
  const gripSpan = Math.max(0.5, fullGrip - handling.handbrakeGrip);
  const traction = clamp((car.grip - handling.handbrakeGrip) / gripSpan, 0, 1);

  const canIgnite = car.boostCooldown <= 0 && car.boost >= CAR.boostMinToFire;
  const canContinue = car.boosting && car.boost > CAR.nearZero;
  const boosting = input.boost && input.throttle > 0.1 && (canContinue || canIgnite);
  const slideThrust = car.drifting ? (handling.driftThrust ?? CAR.driftThrust) : 1;
  const thrust = (powerOver ? CAR.donutThrust : slideThrust) * (1 - CAR.damagedPullLoss * car.damage);
  const wantedSpeed = driveAcceleration(
    input, forward, boosting, thrust, draft, tune.accelScale, handling.handbrakeDecel, dt,
    tune.brakeScale ?? 1, tune.boostScale ?? 1, vehicle?.topSpeed, vehicle?.boostTopSpeed,
  );
  const damping = 1 - Math.exp(-car.grip * (offRoad ? CAR.offRoadGrip : 1) * dt);
  const lateralAssist = vehicle && car.drifting ? vehicle.slideCorneringScale : 1;
  const requested = Math.hypot(wantedSpeed - forward, lateral * damping / lateralAssist);
  const tyreScale = boosting ? (tune.boostScale ?? 1) : (input.brake > 0 && forward > 0.5 ? (tune.brakeScale ?? 1) : 1);
  const available = vehicle ? Math.min(1, vehicle.tyreAcceleration * tyreScale * dt / Math.max(requested, CAR.nearZero)) : 1;
  const driven = vehicle ? lerp(forward, wantedSpeed, available) : wantedSpeed;
  car.longAccel = damp(car.longAccel, (driven - forward) / dt, 8, dt);
  forward = driven;
  const beforeGrip = Math.hypot(forward, lateral);
  lateral *= 1 - damping * available;
  const afterGrip = Math.hypot(forward, lateral);
  if (afterGrip > CAR.nearZero) {
    const keep = lerp(handling.slideSpeedKeep, CAR.gripSpeedKeep, traction) * (CAR.sidewaysSpeedKeep + (1 - CAR.sidewaysSpeedKeep) * Math.abs(Math.cos(slip)));
    const scale = (afterGrip + (beforeGrip - afterGrip) * keep) / afterGrip;
    forward *= scale;
    lateral *= scale;
  }
  const slipNow = Math.atan2(lateral, Math.abs(forward));
  const carving = car.drifting && forward > 0 && speed > CAR.driftMinSpeed && Math.abs(slipNow) > driftExitSlip;
  const carveShare = input.handbrake ? smoothstep(...CAR.handbrakeCarveSteerRange, steeringIntoSlide) : sustaining;
  if (carving && input.handbrake) {
    const travel = Math.hypot(forward, lateral);
    const pull = Math.min(CAR.handbrakePull * Math.abs(slipNow), CAR.carveLateralLimit / Math.max(speed, 1)) * dt;
    const pulled = slipNow - Math.sign(slipNow) * Math.min(Math.abs(slipNow), pull);
    forward = travel * Math.cos(pulled);
    lateral = travel * Math.sin(pulled);
  }
  const carveTurn = carving ? -Math.sign(slipNow) * Math.min(handling.carveYawRate, CAR.carveLateralLimit / Math.max(speed, 1)) * carveShare * dt : 0;
  const baseDrag = vehicle ? vehicle.dragFactor * speed : CAR.drag;
  const dragScale = Math.exp(-(baseDrag + (offRoad ? options.roughDrag ?? CAR.offRoadDrag : 0)) * dt);
  if (vehicle) forward -= Math.sign(forward) * Math.min(Math.abs(forward), vehicle.rollingAcceleration * dt);
  forward *= dragScale;
  lateral *= dragScale;

  const bodyVx = fx * forward + lx * lateral;
  const bodyVz = fz * forward + lz * lateral;
  const carveCos = Math.cos(carveTurn), carveSin = Math.sin(carveTurn);
  car.vx = bodyVx * carveCos + bodyVz * carveSin;
  car.vz = bodyVz * carveCos - bodyVx * carveSin;

  const direction = forward < -0.5 ? -1 : 1;
  const kinematicYaw = (speed * Math.tan(vehicle?.steerAngle ?? CAR.maxSteerAngle)) / (vehicle?.wheelbase ?? CAR.wheelbase);
  const lateralYaw = ((vehicle?.tyreAcceleration ?? CAR.lateralAccelLimit) * tune.lateralLimitScale) / Math.max(speed, 1);
  const blendPow = CAR.gripBlendPower;
  const smoothGripYaw = kinematicYaw > CAR.minKinematicYaw ? 1 / Math.pow(Math.pow(1 / kinematicYaw, blendPow) + Math.pow(1 / lateralYaw, blendPow), 1 / blendPow) : 0;
  const maxYawRate = handling.maxYawRate ?? CAR.maxYawRate;
  const loadShiftYawGain = handling.loadShiftYawGain ?? CAR.loadShiftYawGain;
  const gripYaw = Math.min(maxYawRate * tune.lateralLimitScale, smoothGripYaw) * (1 + loadShiftYawGain * tuckIn);
  const driftYaw = Math.min(handling.driftYawRate, handling.driftLateralLimit / Math.max(speed, 1));
  const slideRolling = clamp(speed / CAR.slideRollSpeed, 0, 1);
  const handbrakeYaw = Math.min(handling.handbrakeYawRate, handling.handbrakeYawLimit / Math.max(speed, 1));
  const pivoting = input.handbrake && car.drifting && !powerOver;
  const slideYaw = (powerOver ? CAR.donutYawRate : pivoting ? Math.max(driftYaw, handbrakeYaw) : driftYaw) * tune.driftYawScale * slideRolling;
  const supportedYaw = vehicle ? lateralYaw * lateralAssist + CAR.driftYawReserve : slideYaw;
  const slideYawBound = car.drifting ? (pivoting ? slideYaw : Math.min(slideYaw, supportedYaw)) : Math.min(slideYaw, gripYaw);
  let yawTarget = steerCurve * lerp(slideYawBound, gripYaw, traction) * direction;
  const selfAlign = handling.selfAlign ?? CAR.selfAlign;
  if (forward > 0 && !powerOver) yawTarget += slip * selfAlign * (1 - traction);
  if (car.drifting && forward > 0 && !powerOver && !input.handbrake && Math.abs(slip) > driftExitSlip) {
    const holdAngle = lerp(...CAR.driftHoldAngle, clamp((steeringIntoSlide - CAR.slideSteerRange[0]) / (1 - CAR.slideSteerRange[0]), 0, 1));
    yawTarget += -Math.sign(slip) * (holdAngle - Math.abs(slip)) * CAR.driftHoldGain * sustaining;
  }
  if (!car.drifting) yawTarget = clamp(yawTarget, -gripYaw, gripYaw);
  const yawResponse = handling.yawResponse ?? CAR.yawResponse;
  const driftYawResponse = handling.driftYawResponse ?? CAR.driftYawResponse;
  const handbrakeYawResponse = handling.handbrakeYawResponse ?? CAR.handbrakeYawResponse;
  car.yawRate = damp(car.yawRate, yawTarget, lerp(pivoting ? handbrakeYawResponse : driftYawResponse, yawResponse, traction), dt);
  car.yaw = wrapAngle(car.yaw + car.yawRate * dt + carveTurn);

  car.x += car.vx * dt;
  car.z += car.vz * dt;
  return { boosting, steerCurve, traction, draft };
}

export function followTrack(car: CarState, track: Track, hint: number | null): void {
  const location = locate(track, car.x, car.z, hint);
  let advanced = location.progress - car.progress;
  if (advanced > track.length / 2) advanced -= track.length;
  if (advanced < -track.length / 2) advanced += track.length;
  car.distance += advanced;
  car.trackIndex = location.index;
  car.lateral = location.lateral;
  car.progress = location.progress;
}

export function finishCarStep(car: CarState, input: CarInput, offRoad: boolean, drive: CarDrive, dt: number, grounded = true, tune?: CarTune): void {
  const { boosting, steerCurve, traction, draft } = drive;

  car.speed = Math.hypot(car.vx, car.vz);
  car.forwardSpeed = car.vx * Math.sin(car.yaw) + car.vz * Math.cos(car.yaw);
  car.slip = car.speed > 2 ? Math.atan2(car.vx * Math.cos(car.yaw) - car.vz * Math.sin(car.yaw), Math.abs(car.forwardSpeed)) : 0;
  car.onRoad = !offRoad;
  car.latAccel = damp(car.latAccel, car.yawRate * car.speed, 8, dt);

  const wasBoosting = car.boosting;
  car.boosting = boosting;
  if (boosting) {
    car.boostRechargeTime = 0;
    car.boost = Math.max(0, car.boost - CAR.boostDrain * (tune?.boostDrainScale ?? 1) * dt);
    if (car.boost <= CAR.nearZero) {
      car.boost = 0;
      car.boosting = false;
      car.boostCooldown = CAR.boostEmptyCooldown;
    }
  } else {
    if (wasBoosting) {
      car.boostRechargeTime = 0;
      car.boostCooldown = car.boost <= CAR.nearZero ? CAR.boostEmptyCooldown : CAR.boostReleaseCooldown;
    }
    const earning = car.drifting && grounded && car.speed > CAR.driftMinSpeed ? CAR.boostDriftGain * clamp(Math.abs(car.slip) / 0.6, 0, 1) : 0;
    const draftGain = draft * DRAFT.boostGainPerSecond;
    if (car.boostCooldown > 0) {
      const trim = earning > 0 || draftGain > 0 ? 1 + CAR.boostDriftCooldownTrim : 1;
      car.boostCooldown = Math.max(0, car.boostCooldown - dt * trim);
      if (earning + draftGain > 0) car.boost = Math.min(BOOST_FULL, car.boost + (earning + draftGain) * dt);
    } else {
      car.boostRechargeTime = Math.min(CAR.boostRechargeRampSeconds, car.boostRechargeTime + dt);
      const ramp = lerp(CAR.boostRechargeRampMin, CAR.boostRechargeRampMax, car.boostRechargeTime / CAR.boostRechargeRampSeconds);
      const speedShare = smoothstep(CAR.boostRechargeMinSpeed, CAR.boostRechargeSpeedRef, car.speed);
      const recharge = (CAR.boostRechargeBase + CAR.boostRechargeSpeedBonus * speedShare) * ramp * (tune?.boostRechargeScale ?? 1);
      car.boost = Math.min(BOOST_FULL, car.boost + (recharge + earning + draftGain) * dt);
    }
  }

  car.gear = gearFor(car.forwardSpeed, car.gear);
  const spinning = car.drifting && input.throttle > 0.2;
  let rpmTarget = rpmFor(car.forwardSpeed, car.gear);
  if (spinning) rpmTarget = Math.max(rpmTarget, 0.72 + 0.2 * input.throttle);
  if (input.throttle > 0) rpmTarget = Math.max(rpmTarget, input.throttle * CAR.launchRevBoost * smoothstep(0, CAR.launchRevSpeed, car.speed));
  car.rpm = damp(car.rpm, rpmTarget, 9, dt);
  car.wheelSpin = damp(car.wheelSpin, spinning ? 1 : 0, 6, dt);

  const movingSpeed = Math.abs(car.forwardSpeed);
  const visualLock = lerp(CAR.maxSteerAngle, CAR.highSpeedWheelAngle, smoothstep(CAR.wheelSpeedLow, CAR.wheelSpeedHigh, movingSpeed));
  const steerWheel = steerCurve * visualLock;
  const slideBias = smoothstep(CAR.wheelSlideSlipLow, CAR.wheelSlideSlipHigh, Math.abs(car.slip)) * (1 - traction);
  const driftWheel = clamp(car.slip * CAR.wheelDriftSlipShare + steerCurve * CAR.maxSteerAngle * CAR.wheelDriftSteerShare, -CAR.maxSteerAngle, CAR.maxSteerAngle);
  const wheelTarget = lerp(steerWheel, driftWheel, slideBias);
  car.wheelAngle = damp(car.wheelAngle, wheelTarget, CAR.wheelVisualRate, dt);
}

export function stepCar(car: CarState, input: CarInput, track: Track, dt: number, options: StepCarOptions = {}): void {
  const offRoad = Math.abs(car.lateral) > track.halfWidth + track.kerbWidth;
  const drive = driveCar(car, input, offRoad, dt, options);
  followTrack(car, track, car.trackIndex);
  collideWithWalls(car, track, dt);
  finishCarStep(car, input, offRoad, drive, dt, true, options.tune);
}
