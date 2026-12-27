import { CRASH, recordCrashHit } from './crash-injury.ts';
import { M } from './dmath.ts';
import { clamp, smoothstep } from './math.ts';
import { launchPlayerRagdoll, type PlayerState } from './player.ts';
import { driverSeatWorld, type Vehicle } from './vehicles.ts';

export const EJECT = {
  minSpeed: 20, minLoss: 15.5, frontal: 0.69, launchRatio: 0.71, low: 13, high: 31, deflect: 0.223,
  roof: 0.51, lift: 4.9, seconds: CRASH.rest + CRASH.rise, scale: 0.235, hold: 0.46, resume: 1.14,
  orbit: 1.2, distance: 5.35, cameraHeight: 0.53, cameraPitch: -0.26, restore: 1.12,
} as const;

export function launchEjection(p: PlayerState, source: number, speed: number, loss: number, side = 1): void {
  const fx = M.sin(p.yaw), fz = M.cos(p.yaw);
  const deflect = EJECT.deflect * side;
  launchPlayerRagdoll(p, (fx + fz * deflect) * speed, EJECT.lift, (fz - fx * deflect) * speed, EJECT.seconds);
  const fall = p.ragdoll;
  if (!fall) return;
  fall.ejected = true;
  fall.source = source;
  fall.spin *= side;
  recordCrashHit(fall, 'windshield', loss);
}

export function ejectDriver(v: Vehicle, p: PlayerState) {
  const car = v.car, body = car.structure;
  if (!body || !p.alive || p.mode.kind !== 'driving' || p.mode.vehicleId !== v.id
    || body.speedBefore < EJECT.minSpeed || car.impact < EJECT.minLoss) return false;
  const fx = M.sin(car.yaw), fz = M.cos(car.yaw);
  const forward = car.impactNx * fx + car.impactNz * fz;
  const loss = Math.min(car.impact, body.speedBefore - (car.vx * fx + car.vz * fz));
  if (forward < EJECT.frontal || loss < EJECT.minLoss) return false;
  const seat = driverSeatWorld(v);
  const launch = clamp(body.speedBefore * EJECT.launchRatio, EJECT.low, EJECT.high);
  v.driverId = v.reservedBy = null;
  body.glass = true;
  p.mode = { kind: 'on-foot' };
  p.x = seat.x;
  p.y = seat.y + EJECT.roof;
  p.z = seat.z;
  p.yaw = car.yaw;
  p.pitch = 0;
  p.gesture = null;
  p.wishing = false;
  launchEjection(p, v.id, launch, loss, car.impactNx * fz - car.impactNz * fx < 0 ? -1 : 1);
  return true;
}

export function crashScale(p: PlayerState) {
  const fall = p.ragdoll;
  return p.alive && fall?.ejected ? EJECT.scale + (1 - EJECT.scale) * smoothstep(EJECT.hold, EJECT.resume, fall.elapsed) : 1;
}
