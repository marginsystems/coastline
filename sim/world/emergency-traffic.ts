import { returnToTraffic } from './contact-return.ts';
import { M } from '../dmath.ts';
import { clamp, wrapAngle } from '../math.ts';
import { paved, projectedHit, trafficPace, type DriverPose, type RoadUser } from './road-users.ts';
import type { TownCar } from './town.ts';
import { VEHICLES } from './vehicle-contact.ts';
import type { World } from './world.ts';

export const RESPONSE = {
  shift: 3.35, passSpeed: 7, minGap: 10, approach: 23, release: 7,
  extrapolate: 0.13, stale: 0.65, correction: 9, reset: 16, padding: 0.3,
} as const;

export interface ResponseDriver extends DriverPose {
  passing?: { x: number; z: number; yaw: number; shift: number };
}

export function responseTarget(car: ResponseDriver, kind: 'ambulance' | 'cruiser', users: readonly RoadUser[],
  world: World | undefined, x: number, z: number, speed: number, brake: number, urgent: boolean) {
  const spec = VEHICLES[kind];
  const fx = M.sin(car.yaw), fz = M.cos(car.yaw);
  const pace = trafficPace(car, spec, users, brake, speed);
  if (!urgent || speed <= 0) car.passing = undefined;
  if (!car.passing && urgent && speed > 0) {
    let nearest = Infinity;
    for (const b of users) {
      const dx = b.x - car.x, dz = b.z - car.z;
      const along = dx * fx + dz * fz;
      if (along <= 0 || along > RESPONSE.approach || Math.abs(dx * fz - dz * fx) > spec.halfWidth + b.radius) continue;
      if (b.pedestrian || b.priority || Math.abs(b.speed ?? 0) > 3) return { x, z, speed: pace };
      nearest = Math.min(nearest, along);
    }
    if (nearest >= RESPONSE.minGap && nearest <= RESPONSE.approach) {
      for (const shift of [RESPONSE.shift, -RESPONSE.shift]) {
        let clear = true;
        for (let d = 1; d < nearest + RESPONSE.release; d++) {
          const side = shift * clamp(d / 7, 0, 1);
          const px = car.x + fx * d + fz * side, pz = car.z + fz * d - fx * side;
          if (!paved(world, px, pz, spec.halfWidth + RESPONSE.padding) ||
            users.some(b => projectedHit(px, pz, car.yaw, spec, b, d / RESPONSE.passSpeed, RESPONSE.padding))) {
            clear = false;
            break;
          }
        }
        if (!clear) continue;
        car.passing = { x: car.x + nearest * fx, z: car.z + nearest * fz, yaw: car.yaw, shift };
        break;
      }
    }
  }
  const plan = car.passing;
  if (plan) {
    const tx = M.sin(plan.yaw), tz = M.cos(plan.yaw);
    const along = (car.x - plan.x) * tx + (car.z - plan.z) * tz;
    if (along < RESPONSE.release && Math.abs(wrapAngle(car.yaw - plan.yaw)) < 1) {
      const ahead = along + 5;
      return { x: plan.x + tx * ahead + tz * plan.shift, z: plan.z + tz * ahead - tx * plan.shift,
        speed: Math.min(pace, RESPONSE.passSpeed) };
    }
    car.passing = undefined;
  }
  return { x, z, speed: pace };
}

export interface AmbulanceFrame extends DriverPose {
  vx?: number; vz?: number;
  age: number;
  braking: boolean;
}

export function ambulanceFleet(cars: readonly TownCar[]): TownCar[] {
  return cars.filter(car => car.ambulance === true);
}

export function receiveAmbulances(cars: readonly TownCar[], rows: readonly (readonly number[])[]): void {
  const fleet = ambulanceFleet(cars);
  for (const row of rows) {
    const [index, x, z, yaw, speed, braking] = row;
    if (index === undefined || !Number.isInteger(index) || x === undefined || z === undefined || yaw === undefined || speed === undefined) continue;
    const car = fleet[index];
    if (!car?.ambulance || car.taken || !row.every(Number.isFinite) || Math.abs(speed) > 100 || Math.abs(x) > 10000 || Math.abs(z) > 10000) continue;
    car.remote = { x, z, yaw, speed, age: 0, braking: braking === 1, vx: row[8], vz: row[9] };
    if (car.impactSeconds) { car.handoff ??= {}; continue; }
    car.shoveX = car.shoveZ = car.offsetX = car.offsetZ = 0;
    car.passing = undefined;
    const s = row[6], direction = row[7];
    if (s !== undefined && s >= 0 && s <= car.road.length && (direction === 1 || direction === -1)) {
      car.s = s;
      car.direction = direction;
    }
  }
}

export function playAmbulance(car: TownCar, dt: number): boolean {
  const frame = car.remote;
  if (!frame) return false;
  frame.age += dt;
  if (frame.age > RESPONSE.stale) {
    car.remote = undefined;
    car.handoff = undefined;
    return false;
  }
  if (car.impactSeconds) return false;
  const t = Math.min(frame.age, RESPONSE.extrapolate);
  const vx = frame.vx ?? M.sin(frame.yaw) * frame.speed, vz = frame.vz ?? M.cos(frame.yaw) * frame.speed;
  car.shoveX = vx - M.sin(frame.yaw) * frame.speed;
  car.shoveZ = vz - M.cos(frame.yaw) * frame.speed;
  const target = car.bufferedPose ?? { x: frame.x + vx * t, z: frame.z + vz * t, yaw: frame.yaw, speed: frame.speed };
  if (car.handoff && returnToTraffic(car.handoff, car, target, dt)) {
    car.speed = target.speed;
    car.braking = frame.braking;
    return true;
  }
  car.handoff = undefined;
  if (car.bufferedPose) {
    car.x = target.x; car.z = target.z; car.yaw = target.yaw; car.speed = target.speed;
    car.braking = frame.braking;
    return true;
  }
  const blend = M.hypot(frame.x - car.x, frame.z - car.z) > RESPONSE.reset ? 1 : 1 - M.exp(-RESPONSE.correction * dt);
  const prediction = frame.age <= RESPONSE.extrapolate ? dt : 0;
  car.x += vx * prediction * (1 - blend) + (frame.x + vx * t - car.x) * blend;
  car.z += vz * prediction * (1 - blend) + (frame.z + vz * t - car.z) * blend;
  car.yaw = wrapAngle(car.yaw + wrapAngle(frame.yaw - car.yaw) * blend);
  car.speed = frame.speed;
  car.braking = frame.braking;
  return true;
}
