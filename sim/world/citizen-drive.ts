import { roadYaw } from '../road-motion.ts';
import { M } from '../dmath.ts';
import { clamp, damp, lerp, wrapAngle } from '../math.ts';
import { ACKERMANN, DEFAULT_GEOMETRY, coastAfterImpact, integrateAckermannBody, type AckermannBody, type DriveCommand } from './ackermann-body.ts';
import { CITIZENS, sampleRoutePose, type RoutePolyline } from './citizens.ts';
import { trafficSlideRetention, VEHICLES } from './vehicle-contact.ts';
import { notLoose } from './push-geometry.ts';
import { pushOutOfBlocks } from './world-collision.ts';
import { surfaceAt, type World } from './world.ts';

export type { AckermannBody };

export const CITIZEN_DRIVE = {
  ...ACKERMANN,
  minLookahead: 5.5,
  lookaheadTime: 0.52,
  maxLookahead: 15.0,
  cornerProbeNear: 7.0,
  cornerProbeMid: 16.0,
  cornerProbeFar: 26.0,
  maxCornerLatAccel: 5.0,
  minCornerSpeed: 4.5,
  endSlowdownMetres: 18.0,
  wreckDrag: 3.8,
  maxPushSpeed: 34.0,
  predictionGrace: 0.65,
  maneuverSteerScale: 0.72,
  maneuverMaxRecoverySpeed: 6.5,
  predictiveErrRate: 10.5,
  lateralCorrectionSpeed: 0.8,
  lateralCorrectionShare: 0.13,
  predictiveSnapDistSq: 196,
} as const;

export type CitizenDriveCommand = DriveCommand;

export interface CitizenDriveBody extends AckermannBody {
  routeS: number;
  readonly routeDirection: 1 | -1;
  bypassOffset: number;
}

export interface CitizenImpulseBody {
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  speed: number;
  yawRate: number;
  shoveTimer: number;
  braking: boolean;
}

export interface CitizenContactBody extends CitizenImpulseBody {
  readonly id: number;
  readonly inVehicle: boolean;
  readonly wrecked: boolean;
}

export interface PredictiveVehicleState {
  simX: number;
  simZ: number;
  simYaw: number;
  errX: number;
  errZ: number;
  errYaw: number;
  vx: number;
  vz: number;
  speed: number;
  steer: number;
  yawRate: number;
  longAccel: number;
  latAccel: number;
  shoveTimer: number;
  localImpulseGrace: number;
  braking: boolean;
  wrecked: boolean;
}

export function computeRouteCornerSpeed(
  route: RoutePolyline,
  routeS: number,
  direction: 1 | -1,
  desiredSpeed: number,
): number {
  const p0 = sampleRoutePose(route, routeS, direction);
  const p1 = sampleRoutePose(route, routeS + CITIZEN_DRIVE.cornerProbeNear * direction, direction);
  const p2 = sampleRoutePose(route, routeS + CITIZEN_DRIVE.cornerProbeMid * direction, direction);
  const p3 = sampleRoutePose(route, routeS + CITIZEN_DRIVE.cornerProbeFar * direction, direction);

  const kNear = Math.abs(wrapAngle(p1.yaw - p0.yaw)) / CITIZEN_DRIVE.cornerProbeNear;
  const kMid = Math.abs(wrapAngle(p2.yaw - p0.yaw)) / CITIZEN_DRIVE.cornerProbeMid;
  const farSpan = CITIZEN_DRIVE.cornerProbeFar - CITIZEN_DRIVE.cornerProbeNear;
  const kFar = Math.abs(wrapAngle(p3.yaw - p1.yaw)) / farSpan;
  const maxCurvature = Math.max(kNear, kMid * 1.15, kFar * 0.92);

  let limit = desiredSpeed;
  if (maxCurvature > 0.015) {
    const cornerV = Math.sqrt(CITIZEN_DRIVE.maxCornerLatAccel / maxCurvature);
    limit = Math.min(limit, Math.max(CITIZEN_DRIVE.minCornerSpeed, cornerV));
  }

  const remaining = direction === 1 ? route.totalMetres - routeS : routeS;
  if (remaining < CITIZEN_DRIVE.endSlowdownMetres) {
    const t = clamp(remaining / CITIZEN_DRIVE.endSlowdownMetres, 0, 1);
    const approachV = lerp(CITIZENS.drivewaySpeedMs, desiredSpeed, t);
    limit = Math.min(limit, approachV);
  }
  return limit;
}

export function projectRouteProgress(
  route: RoutePolyline,
  currentS: number,
  direction: 1 | -1,
  x: number,
  z: number,
  bypassOffset: number,
): number {
  let bestS = clamp(currentS, 0, route.totalMetres);
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (let k = -2; k <= 5; k++) {
    const candS = clamp(currentS + k * 3.0 * direction, 0, route.totalMetres);
    const pose = sampleRoutePose(route, candS, direction);
    const rx = -M.cos(pose.yaw);
    const rz = M.sin(pose.yaw);
    const px = pose.x + rx * bypassOffset;
    const pz = pose.z + rz * bypassOffset;
    const dx = x - px;
    const dz = z - pz;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestS = candS;
    }
  }
  const bestPose = sampleRoutePose(route, bestS, direction);
  const rx = -M.cos(bestPose.yaw);
  const rz = M.sin(bestPose.yaw);
  const along = (x - (bestPose.x + rx * bypassOffset)) * bestPose.tx + (z - (bestPose.z + rz * bypassOffset)) * bestPose.tz;
  return clamp(bestS + clamp(along, -3.5, 4.5) * direction, 0, route.totalMetres);
}

export function pushVehicleFromWorldBlocks(body: CitizenImpulseBody, world: World | undefined): void {
  if (!world) return;
  const { halfWidth, halfLength, height } = VEHICLES.sedan;
  const push = pushOutOfBlocks(world, body.x, body.z, M.hypot(halfWidth, halfLength), 0, height, { yaw: body.yaw, halfWidth, halfLength }, undefined, false, notLoose)
    ?? pushOutOfBlocks(world, body.x, body.z, halfWidth, 0, height);
  if (!push) return;
  body.x += push.x;
  body.z += push.z;
  const vn = body.vx * push.nx + body.vz * push.nz;
  if (vn < 0) {
    body.vx -= push.nx * vn * 1.15;
    body.vz -= push.nz * vn * 1.15;
    body.speed = M.hypot(body.vx, body.vz);
    body.shoveTimer = Math.max(body.shoveTimer, 0.35);
  }
}

export function dampDamagedCar(car: Pick<CitizenImpulseBody, 'vx' | 'vz' | 'speed'>): void {
  car.vx *= 0.6;
  car.vz *= 0.6;
  car.speed *= 0.6;
}

export function applyCitizenImpulseToBody(
  body: CitizenImpulseBody,
  dvx: number,
  dvz: number,
  dyawRate: number,
  pushX = 0,
  pushZ = 0,
): void {
  body.x += pushX;
  body.z += pushZ;
  let nvx = body.vx + dvx;
  let nvz = body.vz + dvz;
  const mag = M.hypot(nvx, nvz);
  if (mag > CITIZEN_DRIVE.maxPushSpeed) {
    const scale = CITIZEN_DRIVE.maxPushSpeed / mag;
    nvx *= scale;
    nvz *= scale;
  }
  body.vx = nvx;
  body.vz = nvz;
  body.speed = Math.min(mag, CITIZEN_DRIVE.maxPushSpeed);
  body.yawRate = clamp(body.yawRate + dyawRate, -CITIZEN_DRIVE.maxYawRate, CITIZEN_DRIVE.maxYawRate);
  body.shoveTimer = Math.max(body.shoveTimer, CITIZEN_DRIVE.shoveDuration);
  body.braking = true;
}

export function computeRouteDriveCommand(
  body: CitizenDriveBody,
  route: RoutePolyline,
  targetSpeed: number,
  maxSpeed: number,
): CitizenDriveCommand {
  const lookahead = clamp(
    CITIZEN_DRIVE.minLookahead + body.speed * CITIZEN_DRIVE.lookaheadTime,
    CITIZEN_DRIVE.minLookahead,
    CITIZEN_DRIVE.maxLookahead,
  );
  const lookPose = sampleRoutePose(route, body.routeS + lookahead * body.routeDirection, body.routeDirection);
  const lrx = -M.cos(lookPose.yaw);
  const lrz = M.sin(lookPose.yaw);
  const tx = lookPose.x + lrx * body.bypassOffset;
  const tz = lookPose.z + lrz * body.bypassOffset;

  const fx = M.sin(body.yaw);
  const fz = M.cos(body.yaw);
  const lx = M.cos(body.yaw);
  const lz = -M.sin(body.yaw);

  const dx = tx - body.x;
  const dz = tz - body.z;
  const localX = dx * lx + dz * lz;
  const localZ = dx * fx + dz * fz;
  const distSq = Math.max(4.0, localX * localX + localZ * localZ);

  let desiredSteer: number;
  if (localZ < -0.5) {
    desiredSteer = (localX >= 0 ? 1 : -1) * CITIZEN_DRIVE.maxSteer;
  } else {
    const curvature = (2 * localX) / distSq;
    desiredSteer = clamp(M.atan(curvature * CITIZEN_DRIVE.wheelbase), -CITIZEN_DRIVE.maxSteer, CITIZEN_DRIVE.maxSteer);
  }

  const safeMax = Math.max(0.5, maxSpeed);
  const clampedTarget = clamp(targetSpeed, 0, safeMax);
  const forward = body.vx * fx + body.vz * fz;
  if (clampedTarget <= 0.08) {
    return { throttle: 0, brake: 1, steer: desiredSteer, gear: 1 };
  }
  if (forward > clampedTarget + 0.4) {
    return {
      throttle: 0,
      brake: clamp((forward - clampedTarget) / 3.2, 0.25, 1),
      steer: desiredSteer,
      gear: 1,
    };
  }
  return {
    throttle: clamp(clampedTarget / safeMax, 0, 1),
    brake: 0,
    steer: desiredSteer,
    gear: 1,
  };
}

export function stepAckermannBody(
  body: AckermannBody,
  cmd: CitizenDriveCommand,
  accelRate: number,
  brakeRate: number,
  maxSpeed: number,
  dt: number,
  world?: World,
  emergencyStop = false,
  geometry: { wheelbase: number; steerAngle: number } = DEFAULT_GEOMETRY,
): void {
  if (dt <= 0) return;
  const surface = world && body.shoveTimer > ACKERMANN.coastThreshold * ACKERMANN.shoveDuration ? surfaceAt(world, body.x, body.z) : 'road';
  integrateAckermannBody(body, cmd, accelRate, brakeRate, maxSpeed, dt, emergencyStop, geometry, surface);
  pushVehicleFromWorldBlocks(body, world);
}

export function stepCitizenVehicleDrive(
  body: CitizenDriveBody,
  route: RoutePolyline,
  targetSpeed: number,
  accelRate: number,
  brakeRate: number,
  dt: number,
  world?: World,
  emergencyStop = false,
  overrideCmd?: CitizenDriveCommand,
): void {
  if (dt <= 0) return;
  body.routeS = projectRouteProgress(route, body.routeS, body.routeDirection, body.x, body.z, body.bypassOffset);
  const maxSpeed = Math.max(CITIZENS.cruiseSpeedMs * 1.4, targetSpeed, 1);
  const cmd = overrideCmd ?? computeRouteDriveCommand(body, route, targetSpeed, maxSpeed);
  stepAckermannBody(body, cmd, accelRate, brakeRate, maxSpeed, dt, world, emergencyStop);
}

function slowWreck(body: Pick<CitizenDriveBody, 'vx' | 'vz' | 'yawRate'>, dt: number, world: World | undefined, x: number, z: number): void {
  const speed = M.hypot(body.vx, body.vz);
  const drag = speed > 0 ? trafficSlideRetention('sedan', speed, CITIZEN_DRIVE.wreckDrag, dt, world ? surfaceAt(world, x, z) : 'road') : 0;
  body.vx *= drag;
  body.vz *= drag;
  body.yawRate *= M.exp(-CITIZEN_DRIVE.wreckDrag * 1.15 * dt);
  if (M.hypot(body.vx, body.vz) < 0.08) {
    body.vx = 0;
    body.vz = 0;
  }
  if (Math.abs(body.yawRate) < 0.02) body.yawRate = 0;
}

export function stepWreckedCitizenVehicle(
  body: Pick<CitizenDriveBody, 'x' | 'z' | 'yaw' | 'vx' | 'vz' | 'speed' | 'yawRate' | 'steer' | 'longAccel' | 'latAccel' | 'shoveTimer' | 'braking'>,
  dt: number,
  world?: World,
): void {
  if (dt <= 0) return;
  body.braking = true;
  body.shoveTimer = Math.max(0, body.shoveTimer - dt);
  const prevSpeed = body.speed;
  slowWreck(body, dt, world, body.x, body.z);
  body.yaw = wrapAngle(body.yaw + body.yawRate * dt);
  body.x += body.vx * dt;
  body.z += body.vz * dt;
  body.speed = M.hypot(body.vx, body.vz);
  body.longAccel = damp(body.longAccel, (body.speed - prevSpeed) / dt, 8, dt);
  body.latAccel = damp(body.latAccel, body.yawRate * body.speed, 8, dt);
  pushVehicleFromWorldBlocks(body, world);
}

export { resolveFleetContacts as resolveCitizenToCitizenContacts, type ContactStart } from './fleet-contacts.ts';

export function reconcilePredictiveCitizenVehicle(
  state: PredictiveVehicleState,
  snapX: number,
  snapZ: number,
  snapYaw: number,
  snapSpeed: number,
  snapVx: number,
  snapVz: number,
  snapSteer: number,
  snapYawRate: number,
  wrecked: boolean,
  braking: boolean,
  snapDt = 0.05,
): void {
  const renderX = state.simX + state.errX;
  const renderZ = state.simZ + state.errZ;
  const renderYaw = wrapAngle(state.simYaw + state.errYaw);
  state.wrecked = wrecked;
  state.braking = braking;

  if (state.localImpulseGrace > 0) return;

  const prevFwd = state.vx * M.sin(state.simYaw) + state.vz * M.cos(state.simYaw);
  const nextFwd = snapVx * M.sin(snapYaw) + snapVz * M.cos(snapYaw);
  const dt = clamp(snapDt, 0.02, 0.25);
  const estAccel = clamp((nextFwd - prevFwd) / dt, -11, 7);
  state.longAccel = lerp(state.longAccel, estAccel, 0.45);

  const distSq = (snapX - renderX) * (snapX - renderX) + (snapZ - renderZ) * (snapZ - renderZ);
  state.simX = snapX;
  state.simZ = snapZ;
  state.simYaw = snapYaw;
  state.vx = snapVx;
  state.vz = snapVz;
  state.speed = wrecked ? M.hypot(snapVx, snapVz) : snapSpeed;
  state.steer = snapSteer;
  state.yawRate = snapYawRate;

  if (distSq > CITIZEN_DRIVE.predictiveSnapDistSq) {
    state.errX = 0;
    state.errZ = 0;
    state.errYaw = 0;
  } else {
    state.errX = clamp(renderX - snapX, -6, 6);
    state.errZ = clamp(renderZ - snapZ, -6, 6);
    state.errYaw = clamp(wrapAngle(renderYaw - snapYaw), -1.2, 1.2);
  }
}

export function stepPredictiveCitizenVehicle(
  state: PredictiveVehicleState,
  dt: number,
  world?: World,
): { readonly x: number; readonly z: number; readonly yaw: number; readonly speed: number } {
  if (dt > 0) {
    state.localImpulseGrace = Math.max(0, state.localImpulseGrace - dt);
    state.shoveTimer = Math.max(0, state.shoveTimer - dt);

    const fx = M.sin(state.simYaw);
    const fz = M.cos(state.simYaw);
    const lx = M.cos(state.simYaw);
    const lz = -M.sin(state.simYaw);
    let forward = state.vx * fx + state.vz * fz;
    let lateral = state.vx * lx + state.vz * lz;
    const prevSpeed = state.speed;

    const coasting = !state.wrecked && state.shoveTimer > ACKERMANN.coastThreshold * ACKERMANN.shoveDuration;
    if (coasting) {
      coastAfterImpact(state, dt, world ? surfaceAt(world, state.simX, state.simZ) : 'road');
    } else if (state.wrecked) {
      slowWreck(state, dt, world, state.simX, state.simZ);
      forward = M.hypot(state.vx, state.vz);
    } else {
      const shoveBlend = clamp(state.shoveTimer / CITIZEN_DRIVE.shoveDuration, 0, 1);
      const grip = lerp(CITIZEN_DRIVE.lateralGrip, CITIZEN_DRIVE.shoveGrip, shoveBlend);
      lateral *= M.exp(-grip * dt);
      const ackYaw = clamp(roadYaw(forward, state.steer, CITIZEN_DRIVE.wheelbase), -CITIZEN_DRIVE.maxYawRate, CITIZEN_DRIVE.maxYawRate);
      const response = lerp(CITIZEN_DRIVE.normalYawResponse, CITIZEN_DRIVE.shoveYawDamp, shoveBlend);
      state.yawRate = damp(state.yawRate, ackYaw, response, dt);
    }

    state.simYaw = wrapAngle(state.simYaw + state.yawRate * dt);
    const nfx = M.sin(state.simYaw);
    const nfz = M.cos(state.simYaw);
    const nlx = M.cos(state.simYaw);
    const nlz = -M.sin(state.simYaw);
    if (!coasting && !state.wrecked) {
      state.vx = nfx * forward + nlx * lateral;
      state.vz = nfz * forward + nlz * lateral;
    }
    state.simX += state.vx * dt;
    state.simZ += state.vz * dt;
    state.speed = M.hypot(state.vx, state.vz);
    const frameAccel = state.wrecked ? (state.speed - prevSpeed) / dt : 0;
    state.longAccel = damp(state.longAccel, frameAccel, state.wrecked ? 8 : 2.2, dt);
    state.latAccel = damp(state.latAccel, state.yawRate * forward, 8, dt);

    const errDecay = M.exp(-CITIZEN_DRIVE.predictiveErrRate * dt);
    const sideError = state.errX * nlx + state.errZ * nlz;
    const maxCorrection = (CITIZEN_DRIVE.lateralCorrectionSpeed + Math.abs(forward) * CITIZEN_DRIVE.lateralCorrectionShare) * dt;
    const correction = sideError * (1 - errDecay);
    const residual = state.wrecked || state.shoveTimer > 0 ? 0 : correction - clamp(correction, -maxCorrection, maxCorrection);
    state.errX = state.errX * errDecay + residual * nlx;
    state.errZ = state.errZ * errDecay + residual * nlz;
    state.errYaw *= errDecay;
  }

  return {
    x: state.simX + state.errX,
    z: state.simZ + state.errZ,
    yaw: wrapAngle(state.simYaw + state.errYaw),
    speed: state.speed,
  };
}
