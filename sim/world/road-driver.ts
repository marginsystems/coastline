import { clamp, mod } from '../math.ts';
import { roadYaw, ROAD_MOTION as R, steeringTo } from '../road-motion.ts';
import { integrateAckermannBody } from './ackermann-body.ts';
import { roadPointAt, type Road } from './roads.ts';

interface RoadDriver {
  x: number; z: number; yaw: number; speed: number; steer?: number; yawRate?: number;
  braking?: boolean; road: Road; s: number;
}

export function laneTarget(car: RoadDriver, dir: 1 | -1, share: number, end: number = R.endMargin) {
  const road = car.road;
  const here = roadPointAt(road, car.s);
  const along = (car.x - here.x) * here.tx + (car.z - here.z) * here.tz;
  car.s = road.closed ? mod(car.s + along, road.length) : clamp(car.s + along, 0, road.length);
  const left = dir > 0 ? road.length - car.s : car.s;
  if (!road.closed && left <= end) dir = dir === 1 ? -1 : 1;
  const look = clamp(car.speed * R.lead, R.minLook, R.maxLook);
  const target = roadPointAt(road, car.s + dir * look);
  const offset = -dir * road.halfWidth * share;
  return { x: target.x + target.nx * offset, z: target.z + target.nz * offset, dir,
    limit: road.closed ? Infinity : Math.sqrt(R.turnSpeed ** 2 + 2 * R.maxLateral * Math.max(0, left - end)) };
}

export function driveRoadCar(car: RoadDriver, spec: { wheelbase: number; steerAngle: number }, x: number, z: number,
  goal: number, slip: number, accel: number, brake: number, dt: number): number {
  const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
  const body = { x: car.x, z: car.z, yaw: car.yaw, speed: car.speed, steer: car.steer ?? 0, yawRate: car.yawRate ?? 0,
    vx: fx * car.speed + fz * slip, vz: fz * car.speed - fx * slip, braking: false, longAccel: 0, latAccel: 0, shoveTimer: 0 };
  const requested = steeringTo(x - car.x, z - car.z, car.yaw, spec.wheelbase, spec.steerAngle);
  const curvature = Math.abs(roadYaw(1, requested, spec.wheelbase));
  const pace = Math.min(Math.abs(goal), Math.max(R.minRadiusSpeed, Math.sqrt(R.maxLateral / Math.max(R.minDistance, curvature))));
  const lock = Math.atan(spec.wheelbase * R.maxLateral / Math.max(1, car.speed ** 2));
  const steer = clamp(goal < 0 ? -requested : requested, -lock, lock);
  const max = Math.max(1, pace);
  integrateAckermannBody(body, { steer, throttle: pace / max, gear: goal < 0 ? -1 : 1, brake: 0 }, accel, brake, max, dt, false, spec);
  car.braking = pace < Math.abs(car.speed) || goal * car.speed < 0;
  car.x = body.x; car.z = body.z; car.yaw = body.yaw;
  car.steer = body.steer; car.yawRate = body.yawRate;
  car.speed = body.vx * Math.sin(body.yaw) + body.vz * Math.cos(body.yaw);
  return body.vx * Math.cos(body.yaw) - body.vz * Math.sin(body.yaw);
}
