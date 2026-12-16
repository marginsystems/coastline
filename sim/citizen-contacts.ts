import { strikeCar } from './car.ts';
import { CHASSIS } from './chassis.ts';
import { M } from './dmath.ts';
import { clamp } from './math.ts';
import type { VehiclePose } from './physics.ts';
import type { Vehicle } from './vehicles.ts';
import { obbOverlap, VEHICLES } from './world/vehicle-contact.ts';

export const CITIZEN_CONTACT = {
  poseIdBase: 30000,
  surfaceRadius: 45,
  broadphaseSpan: 8,
  restitution: 0.12,
  bounceFrom: 3,
  friction: 0.24,
  minReportClosing: 1.5,
  severeCrashSpeed: 12,
  maxCrashDamage: 45,
  crashDamageScale: 3,
  crashDamageOffset: 10,
} as const;

export interface CitizenVehicleCollider {
  readonly id: number;
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  speed: number;
  wrecked: boolean;
}

export interface CitizenVehicleImpact {
  readonly vehicleId: number;
  readonly citizenId: number;
  readonly closingSpeed: number;
  readonly x: number;
  readonly z: number;
}

export interface CitizenVehicleBridge {
  readonly colliders: CitizenVehicleCollider[];
  onImpact?: (impact: CitizenVehicleImpact) => void;
}

export function createCitizenVehicleBridge(): CitizenVehicleBridge {
  return { colliders: [] };
}

export function computeCitizenCrashDamage(closingSpeed: number): number {
  if (closingSpeed < CITIZEN_CONTACT.severeCrashSpeed) return 0;
  return Math.min(
    CITIZEN_CONTACT.maxCrashDamage,
    Math.round((closingSpeed - CITIZEN_CONTACT.crashDamageOffset) * CITIZEN_CONTACT.crashDamageScale),
  );
}

export interface ActorPositionHolder {
  readonly player: { readonly x: number; readonly z: number };
}

export function appendCitizenVehiclePoses(
  poses: VehiclePose[],
  colliders: readonly CitizenVehicleCollider[],
  humans: ReadonlyMap<number, ActorPositionHolder> | readonly ActorPositionHolder[],
  bots: readonly ActorPositionHolder[],
  groundAt: (x: number, z: number) => number,
): void {
  if (colliders.length === 0) return;
  const maxSq = CITIZEN_CONTACT.surfaceRadius * CITIZEN_CONTACT.surfaceRadius;
  for (const c of colliders) {
    let near = false;
    const humanIter = Array.isArray(humans) ? humans : humans.values();
    for (const actor of humanIter) {
      const dx = c.x - actor.player.x;
      const dz = c.z - actor.player.z;
      if (dx * dx + dz * dz <= maxSq) {
        near = true;
        break;
      }
    }
    if (!near) {
      for (const actor of bots) {
        const dx = c.x - actor.player.x;
        const dz = c.z - actor.player.z;
        if (dx * dx + dz * dz <= maxSq) {
          near = true;
          break;
        }
      }
    }
    if (!near) continue;
    poses.push({
      id: CITIZEN_CONTACT.poseIdBase + c.id,
      kind: 'sedan',
      x: c.x,
      y: groundAt(c.x, c.z),
      z: c.z,
      yaw: c.yaw,
      vx: c.vx,
      vz: c.vz,
    });
  }
}

export function resolveCitizenVehicleContacts(
  vehicles: readonly Vehicle[],
  colliders: readonly CitizenVehicleCollider[],
  onImpact?: (impact: CitizenVehicleImpact) => void,
): void {
  if (colliders.length === 0) return;
  const specB = VEHICLES.sedan;
  for (const a of vehicles) {
    const specA = VEHICLES[a.kind];
    if (a.air.y >= specB.height || a.air.y + specA.height <= 0) continue;
    for (const b of colliders) {
      if (Math.abs(a.car.x - b.x) > CITIZEN_CONTACT.broadphaseSpan || Math.abs(a.car.z - b.z) > CITIZEN_CONTACT.broadphaseSpan) continue;
      const hit = obbOverlap(
        a.car.x, a.car.z, a.car.yaw, specA.halfWidth, specA.halfLength,
        b.x, b.z, b.yaw, specB.halfWidth, specB.halfLength,
      );
      if (!hit) continue;
      a.car.x += hit.nx * hit.overlap;
      a.car.z += hit.nz * hit.overlap;
      const rvx = a.car.vx - b.vx;
      const rvz = a.car.vz - b.vz;
      const closing = -(rvx * hit.nx + rvz * hit.nz);
      if (closing <= 0) continue;
      const bounce = closing > CITIZEN_CONTACT.bounceFrom ? 1 + CITIZEN_CONTACT.restitution : 1;
      const normalImpulse = closing * bounce;
      const scrape = clamp(-(rvx * hit.nz - rvz * hit.nx), -CITIZEN_CONTACT.friction * normalImpulse, CITIZEN_CONTACT.friction * normalImpulse);
      a.car.vx += normalImpulse * hit.nx + scrape * hit.nz;
      a.car.vz += normalImpulse * hit.nz - scrape * hit.nx;
      a.car.speed = M.hypot(a.car.vx, a.car.vz);
      a.car.forwardSpeed = a.car.vx * M.sin(a.car.yaw) + a.car.vz * M.cos(a.car.yaw);
      const massShare = specB.mass / (specA.mass + specB.mass);
      const forceA = closing * massShare;
      if (closing > CITIZEN_CONTACT.bounceFrom) {
        const lateral = (a.car.x - b.x) * hit.nz - (a.car.z - b.z) * hit.nx;
        const bias = clamp(lateral / (specA.halfWidth + specB.halfWidth), -1, 1);
        a.car.yawRate += clamp(bias * forceA * CHASSIS.spinShare, -CHASSIS.maxRotation, CHASSIS.maxRotation);
        strikeCar(a.car, forceA, -hit.nx, -hit.nz, bias);
      }
      if (closing >= CITIZEN_CONTACT.minReportClosing) {
        onImpact?.({
          vehicleId: a.id,
          citizenId: b.id,
          closingSpeed: closing,
          x: (a.car.x + b.x) * 0.5,
          z: (a.car.z + b.z) * 0.5,
        });
      }
    }
  }
}
