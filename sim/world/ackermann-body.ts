import { roadYaw } from '../road-motion.ts';
import { M } from '../dmath.ts';
import { clamp, damp, lerp, wrapAngle } from '../math.ts';
import { trafficSlideRetention, VEHICLES } from './vehicle-contact.ts';
import type { Surface } from './world.ts';

export const ACKERMANN = {
  wheelbase: VEHICLES.sedan.wheelbase,
  maxSteer: 0.52,
  steerRate: 3.4,
  lateralGrip: 7.8,
  shoveGrip: 0.95,
  shoveYawDamp: 1.35,
  normalYawResponse: 12.0,
  maxYawRate: 6.5,
  shoveDuration: 1.45,
  shoveBrakeScale: 0.35,
  coastThreshold: 0.55,
  shoveCoastDrag: 2.35,
} as const;

export interface DriveCommand {
  readonly throttle: number;
  readonly brake: number;
  readonly steer: number;
  readonly gear: 1 | -1;
}

export interface AckermannBody {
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
}

export const DEFAULT_GEOMETRY = { wheelbase: ACKERMANN.wheelbase, steerAngle: ACKERMANN.maxSteer } as const;

export function coastAfterImpact(body: Pick<AckermannBody, 'vx' | 'vz' | 'yawRate'>, dt: number, surface: Surface = 'road'): void {
  const coast = trafficSlideRetention('sedan', M.hypot(body.vx, body.vz), ACKERMANN.shoveCoastDrag, dt, surface);
  body.vx *= coast;
  body.vz *= coast;
  body.yawRate *= M.exp(-ACKERMANN.shoveYawDamp * dt);
}

export function integrateAckermannBody(
  body: AckermannBody,
  cmd: DriveCommand,
  accelRate: number,
  brakeRate: number,
  maxSpeed: number,
  dt: number,
  emergencyStop = false,
  geometry: { wheelbase: number; steerAngle: number } = DEFAULT_GEOMETRY,
  surface: Surface = 'road',
): void {
  if (dt <= 0) return;

  const desiredSteer = clamp(cmd.steer, -geometry.steerAngle, geometry.steerAngle);
  const steerDelta = desiredSteer - body.steer;
  const maxSteerStep = ACKERMANN.steerRate * dt;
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
  const shoveBlend = clamp(body.shoveTimer / ACKERMANN.shoveDuration, 0, 1);

  if (shoveBlend > ACKERMANN.coastThreshold) {
    coastAfterImpact(body, dt, surface);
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
    return;
  }

  const safeMax = Math.max(0.5, maxSpeed);
  const throttle = clamp(cmd.throttle, 0, 1);
  const brake = emergencyStop ? 1 : clamp(cmd.brake, 0, 1);
  const rawGoal = brake > 0.05 ? 0 : cmd.gear * safeMax * throttle;
  const goalForward = shoveBlend > 0.15 ? rawGoal * lerp(1, ACKERMANN.shoveBrakeScale, shoveBlend) : rawGoal;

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

  const grip = lerp(ACKERMANN.lateralGrip, ACKERMANN.shoveGrip, shoveBlend);
  lateral *= M.exp(-grip * dt);

  const ackermannYaw = clamp(roadYaw(forward, body.steer, geometry.wheelbase), -ACKERMANN.maxYawRate, ACKERMANN.maxYawRate);
  const yawResp = lerp(ACKERMANN.normalYawResponse, ACKERMANN.shoveYawDamp, shoveBlend);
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
}
