import { M } from './dmath.ts';
import { clamp, smoothstep } from './math.ts';
import { launchPlayerRagdoll, type PlayerState } from './player.ts';
import { driverSeatWorld, type Vehicle } from './vehicles.ts';

export const EJECT = {
  minSpeed: 20, minLoss: 15.5, frontal: 0.69, launchRatio: 0.71, low: 13, high: 31, deflect: 0.223,
  roof: 0.51, lift: 4.9, seconds: 2.55, scale: 0.27, hold: 0.29, resume: 0.79,
  orbit: 1.2, distance: 5.35, cameraHeight: 0.53, cameraPitch: -0.26, restore: 0.82,
} as const;

export function ejectDriver(v: Vehicle, p: PlayerState) {
  const car = v.car, body = car.structure;
  if (!body || !p.alive || p.mode.kind !== 'driving' || p.mode.vehicleId !== v.id
    || body.speedBefore < EJECT.minSpeed || car.impact < EJECT.minLoss) return false;
  const fx = M.sin(car.yaw), fz = M.cos(car.yaw);
  const forward = car.impactNx * fx + car.impactNz * fz;
  if (forward < EJECT.frontal || body.speedBefore - (car.vx * fx + car.vz * fz) < EJECT.minLoss) return false;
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
  launchPlayerRagdoll(p, (fx + fz * EJECT.deflect) * launch, EJECT.lift, (fz - fx * EJECT.deflect) * launch, EJECT.seconds);
  if (p.ragdoll) { p.ragdoll.ejected = true; p.ragdoll.source = v.id; }
  return true;
}

export function crashScale(p: PlayerState) {
  const fall = p.ragdoll;
  return fall?.ejected ? EJECT.scale + (1 - EJECT.scale) * smoothstep(EJECT.hold, EJECT.resume, fall.elapsed) : 1;
}
