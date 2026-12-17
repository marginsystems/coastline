import { roadYaw } from '../road-motion.ts';
import { M } from '../dmath.ts';
import { clamp, damp, lerp, wrapAngle } from '../math.ts';
import { CITIZENS, sampleRoutePose, type RoutePolyline } from './citizens.ts';
import { CITIZEN_TRAFFIC, type VehicleSpatialGrid } from './citizen-traffic.ts';
import { obbOverlap, VEHICLES } from './vehicle-contact.ts';
import { pushOutOfBlocks, type World } from './world.ts';

export const CITIZEN_DRIVE = {
  wheelbase: VEHICLES.sedan.wheelbase,
  maxSteer: 0.52,
  steerRate: 3.4,
  minLookahead: 5.5,
  lookaheadTime: 0.52,
  maxLookahead: 15.0,
  cornerProbeNear: 7.0,
  cornerProbeMid: 16.0,
  cornerProbeFar: 26.0,
  maxCornerLatAccel: 5.0,
  minCornerSpeed: 4.5,
  endSlowdownMetres: 18.0,
  lateralGrip: 7.8,
  shoveGrip: 0.95,
  shoveYawDamp: 1.35,
  normalYawResponse: 12.0,
  wreckDrag: 3.8,
  maxPushSpeed: 34.0,
  maxYawRate: 6.5,
  shoveDuration: 1.45,
  shoveBrakeScale: 0.35,
  shoveCoastDrag: 2.35,
  npcContactSpan: 6.2,
  npcContactRestitution: 0.14,
  npcContactSpinShare: 0.34,
  maneuverSteerScale: 0.72,
  maneuverMaxRecoverySpeed: 6.5,
  predictiveErrRate: 10.5,
  lateralCorrectionSpeed: 0.8,
  lateralCorrectionShare: 0.13,
  predictiveSnapDistSq: 196,
} as const;

export interface CitizenDriveCommand {
  readonly throttle: number;
  readonly brake: number;
  readonly steer: number;
  readonly gear: 1 | -1;
}

export interface CitizenDriveBody {
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  speed: number;
  yawRate: number;
  steer: number;
  longAccel: number;
  latAccel: number;
  shoveTimer: number;
  braking: boolean;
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

function pushVehicleFromWorldBlocks(body: CitizenImpulseBody, world: World | undefined): void {
  if (!world) return;
  const push = pushOutOfBlocks(world, body.x, body.z, VEHICLES.sedan.halfWidth, 0, VEHICLES.sedan.height);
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

export type AckermannBody = Pick<
  CitizenDriveBody,
  'x' | 'z' | 'yaw' | 'vx' | 'vz' | 'speed' | 'yawRate' | 'steer' | 'longAccel' | 'latAccel' | 'shoveTimer' | 'braking'
>;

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

const DEFAULT_GEOMETRY = { wheelbase: CITIZEN_DRIVE.wheelbase, steerAngle: CITIZEN_DRIVE.maxSteer } as const;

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

  const desiredSteer = clamp(cmd.steer, -geometry.steerAngle, geometry.steerAngle);
  const steerDelta = desiredSteer - body.steer;
  const maxSteerStep = CITIZEN_DRIVE.steerRate * dt;
  body.steer = clamp(
    body.steer + clamp(steerDelta, -maxSteerStep, maxSteerStep),
    -geometry.steerAngle,
    geometry.steerAngle,
  );

  const fx = M.sin(body.yaw);
  const fz = M.cos(body.yaw);
  const lx = M.cos(body.yaw);
  const lz = -M.sin(body.yaw);

  let forward = body.vx * fx + body.vz * fz;
  let lateral = body.vx * lx + body.vz * lz;
  const prevForward = forward;

  body.shoveTimer = Math.max(0, body.shoveTimer - dt);
  const shoveBlend = clamp(body.shoveTimer / CITIZEN_DRIVE.shoveDuration, 0, 1);

  if (shoveBlend > 0.55) {
    const coast = M.exp(-CITIZEN_DRIVE.shoveCoastDrag * dt);
    body.vx *= coast;
    body.vz *= coast;
    body.yawRate *= M.exp(-CITIZEN_DRIVE.shoveYawDamp * dt);
    body.yaw = wrapAngle(body.yaw + body.yawRate * dt);
    body.braking = true;
    const nfx = M.sin(body.yaw);
    const nfz = M.cos(body.yaw);
    const nextFwd = body.vx * nfx + body.vz * nfz;
    body.speed = M.hypot(body.vx, body.vz);
    body.longAccel = damp(body.longAccel, (nextFwd - prevForward) / dt, 8, dt);
    body.latAccel = damp(body.latAccel, body.yawRate * nextFwd, 8, dt);
    body.x += body.vx * dt;
    body.z += body.vz * dt;
    pushVehicleFromWorldBlocks(body, world);
    return;
  }

  const safeMax = Math.max(0.5, maxSpeed);
  const throttle = clamp(cmd.throttle, 0, 1);
  const brake = emergencyStop ? 1 : clamp(cmd.brake, 0, 1);
  const rawGoal = brake > 0.05 ? 0 : cmd.gear * safeMax * throttle;
  const goalForward = shoveBlend > 0.15 ? rawGoal * lerp(1, CITIZEN_DRIVE.shoveBrakeScale, shoveBlend) : rawGoal;

  if (emergencyStop) {
    const decel = brakeRate * 1.45 * dt;
    if (forward > 0) forward = Math.max(0, forward - decel);
    else forward = Math.min(0, forward + decel);
    body.braking = true;
  } else if (brake > 0.05 || (cmd.gear === 1 && forward < -0.05) || (cmd.gear === -1 && forward > 0.05)) {
    const decel = brakeRate * Math.max(0.45, brake) * dt;
    if (forward > goalForward) forward = Math.max(goalForward, forward - decel);
    else forward = Math.min(goalForward, forward + decel);
    body.braking = Math.abs(forward - goalForward) > 0.35 || Math.abs(goalForward) < 0.3 || shoveBlend > 0.35;
  } else {
    const accel = (shoveBlend > 0.2 ? accelRate * 0.55 : accelRate) * dt;
    if (goalForward >= forward) {
      if (cmd.gear === 1) forward = Math.min(goalForward, forward + accel);
      else forward = Math.min(goalForward, forward + brakeRate * dt);
    } else {
      if (cmd.gear === -1) forward = Math.max(goalForward, forward - accel);
      else forward = Math.max(goalForward, forward - brakeRate * dt);
    }
    body.braking = shoveBlend > 0.35;
  }

  const grip = lerp(CITIZEN_DRIVE.lateralGrip, CITIZEN_DRIVE.shoveGrip, shoveBlend);
  lateral *= M.exp(-grip * dt);

  const ackermannYaw = clamp(roadYaw(forward, body.steer, geometry.wheelbase), -CITIZEN_DRIVE.maxYawRate, CITIZEN_DRIVE.maxYawRate);
  const yawResp = lerp(CITIZEN_DRIVE.normalYawResponse, CITIZEN_DRIVE.shoveYawDamp, shoveBlend);
  body.yawRate = damp(body.yawRate, ackermannYaw, yawResp, dt);
  body.yaw = wrapAngle(body.yaw + body.yawRate * dt);

  const nfx = M.sin(body.yaw);
  const nfz = M.cos(body.yaw);
  const nlx = M.cos(body.yaw);
  const nlz = -M.sin(body.yaw);
  body.vx = nfx * forward + nlx * lateral;
  body.vz = nfz * forward + nlz * lateral;
  body.speed = M.hypot(body.vx, body.vz);
  body.longAccel = damp(body.longAccel, (forward - prevForward) / dt, 8, dt);
  body.latAccel = damp(body.latAccel, body.yawRate * forward, 8, dt);

  body.x += body.vx * dt;
  body.z += body.vz * dt;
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

export function stepWreckedCitizenVehicle(
  body: Pick<CitizenDriveBody, 'x' | 'z' | 'yaw' | 'vx' | 'vz' | 'speed' | 'yawRate' | 'steer' | 'longAccel' | 'latAccel' | 'shoveTimer' | 'braking'>,
  dt: number,
  world?: World,
): void {
  if (dt <= 0) return;
  body.braking = true;
  body.shoveTimer = Math.max(0, body.shoveTimer - dt);
  const drag = M.exp(-CITIZEN_DRIVE.wreckDrag * dt);
  const prevSpeed = body.speed;
  body.vx *= drag;
  body.vz *= drag;
  body.yawRate *= M.exp(-CITIZEN_DRIVE.wreckDrag * 1.15 * dt);
  if (M.hypot(body.vx, body.vz) < 0.08) {
    body.vx = 0;
    body.vz = 0;
  }
  if (Math.abs(body.yawRate) < 0.02) body.yawRate = 0;
  body.yaw = wrapAngle(body.yaw + body.yawRate * dt);
  body.x += body.vx * dt;
  body.z += body.vz * dt;
  body.speed = M.hypot(body.vx, body.vz);
  body.longAccel = damp(body.longAccel, (body.speed - prevSpeed) / dt, 8, dt);
  body.latAccel = damp(body.latAccel, body.yawRate * body.speed, 8, dt);
  pushVehicleFromWorldBlocks(body, world);
}

export function resolveCitizenToCitizenContacts(
  active: ReadonlyMap<number, CitizenContactBody>,
  grid: VehicleSpatialGrid,
): void {
  const halfW = VEHICLES.sedan.halfWidth;
  const halfL = VEHICLES.sedan.halfLength;
  for (const a of active.values()) {
    if (!a.inVehicle) continue;
    const cx = Math.floor(a.x / CITIZEN_TRAFFIC.gridCellMetres);
    const cz = Math.floor(a.z / CITIZEN_TRAFFIC.gridCellMetres);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const key = (((cx + dx) + 2048) << 12) | (((cz + dz) + 2048) & 0xfff);
        const bucket = grid.get(key);
        if (!bucket) continue;
        for (const view of bucket) {
          if (view.id <= a.id) continue;
          const b = active.get(view.id);
          if (!b || !b.inVehicle) continue;
          if (Math.abs(a.x - b.x) > CITIZEN_DRIVE.npcContactSpan || Math.abs(a.z - b.z) > CITIZEN_DRIVE.npcContactSpan) continue;
          const hit = obbOverlap(a.x, a.z, a.yaw, halfW, halfL, b.x, b.z, b.yaw, halfW, halfL);
          if (!hit) continue;
          const push = hit.overlap * 0.5;
          a.x += hit.nx * push;
          a.z += hit.nz * push;
          b.x -= hit.nx * push;
          b.z -= hit.nz * push;
          const rvx = a.vx - b.vx;
          const rvz = a.vz - b.vz;
          const closing = -(rvx * hit.nx + rvz * hit.nz);
          if (closing <= 0) continue;
          const j = closing * 0.5 * (1 + CITIZEN_DRIVE.npcContactRestitution);
          a.vx += hit.nx * j;
          a.vz += hit.nz * j;
          b.vx -= hit.nx * j;
          b.vz -= hit.nz * j;
          a.speed = M.hypot(a.vx, a.vz);
          b.speed = M.hypot(b.vx, b.vz);
          if (closing > 2.2) {
            const lat = (a.x - b.x) * hit.nz - (a.z - b.z) * hit.nx;
            const bias = clamp(lat / (halfW * 2), -1, 1);
            const spin = clamp(bias * closing * 0.5 * CITIZEN_DRIVE.npcContactSpinShare, -2.5, 2.5);
            a.yawRate = clamp(a.yawRate + spin, -CITIZEN_DRIVE.maxYawRate, CITIZEN_DRIVE.maxYawRate);
            b.yawRate = clamp(b.yawRate - spin, -CITIZEN_DRIVE.maxYawRate, CITIZEN_DRIVE.maxYawRate);
            a.shoveTimer = Math.max(a.shoveTimer, 0.55);
            b.shoveTimer = Math.max(b.shoveTimer, 0.55);
          }
        }
      }
    }
  }
}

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

  if (state.localImpulseGrace > 0) {
    const dv = M.hypot(snapVx - state.vx, snapVz - state.vz);
    if (dv > 1.8) return;
    state.localImpulseGrace = 0;
  }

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
    const prevForward = forward;

    if (state.wrecked) {
      const drag = M.exp(-CITIZEN_DRIVE.wreckDrag * dt);
      forward *= drag;
      lateral *= drag;
      state.yawRate *= M.exp(-CITIZEN_DRIVE.wreckDrag * 1.15 * dt);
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
    state.vx = nfx * forward + nlx * lateral;
    state.vz = nfz * forward + nlz * lateral;
    state.simX += state.vx * dt;
    state.simZ += state.vz * dt;
    state.speed = M.hypot(state.vx, state.vz);
    const frameAccel = state.wrecked ? (forward - prevForward) / dt : 0;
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
