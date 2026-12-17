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
  restitution: 0.22,
  bounceFrom: 1.4,
  friction: 0.22,
  minReportClosing: 1.2,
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
  movable?: boolean;
  paint?: number;
  parked?: boolean;
}

export interface CitizenVehicleImpact {
  readonly vehicleId: number;
  readonly citizenId: number;
  readonly closingSpeed: number;
  readonly x: number;
  readonly z: number;
  readonly npcDvx: number;
  readonly npcDvz: number;
  readonly npcDyawRate: number;
  readonly pushX: number;
  readonly pushZ: number;
  readonly hitNx: number;
  readonly hitNz: number;
  readonly bias: number;
  readonly forceB: number;
}

export interface CitizenVehicleBridge {
  readonly colliders: CitizenVehicleCollider[];
  onImpact?: (impact: CitizenVehicleImpact) => void;
  onWakeParked?: (citizenId: number, closingSpeed: number) => void;
  onReleaseParked?: (citizenId: number) => void;
  onReserve?: (citizenId: number, reserved: boolean) => void;
  onClaimForHijack?: (citizenId: number) => void;
  onHijack?: (citizenId: number, x: number, z: number, yaw: number, wasDriving: boolean, exactPose?: boolean) => void;
  onReset?: () => void;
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
  colliders: CitizenVehicleCollider[],
  onImpact?: (impact: CitizenVehicleImpact) => void,
  onWakeParked?: (collider: CitizenVehicleCollider, impact: CitizenVehicleImpact) => boolean,
): void {
  if (colliders.length === 0) return;
  const specB = VEHICLES.sedan;
  for (let ai = 0; ai < vehicles.length; ai++) {
    const a = vehicles[ai];
    if (!a) continue;
    const specA = VEHICLES[a.kind];
    if (a.air.y >= specB.height || a.air.y + specA.height <= 0) continue;
    for (let bi = colliders.length - 1; bi >= 0; bi--) {
      const b = colliders[bi];
      if (!b) continue;
      if (Math.abs(a.car.x - b.x) > CITIZEN_CONTACT.broadphaseSpan || Math.abs(a.car.z - b.z) > CITIZEN_CONTACT.broadphaseSpan) continue;
      const hit = obbOverlap(
        a.car.x, a.car.z, a.car.yaw, specA.halfWidth, specA.halfLength,
        b.x, b.z, b.yaw, specB.halfWidth, specB.halfLength,
      );
      if (!hit) continue;
      const movable = b.movable !== false;
      const shareA = movable ? specB.mass / (specA.mass + specB.mass) : 1;
      const shareB = movable ? specA.mass / (specA.mass + specB.mass) : 0;
      const pushX = -hit.nx * hit.overlap * shareB;
      const pushZ = -hit.nz * hit.overlap * shareB;
      a.car.x += hit.nx * hit.overlap * shareA;
      a.car.z += hit.nz * hit.overlap * shareA;
      b.x += pushX;
      b.z += pushZ;
      const rvx = a.car.vx - b.vx;
      const rvz = a.car.vz - b.vz;
      const closing = -(rvx * hit.nx + rvz * hit.nz);
      if (closing <= 0) {
        if (movable && b.parked !== true && hit.overlap > 0.03) {
          onImpact?.({
            vehicleId: a.id,
            citizenId: b.id,
            closingSpeed: 0,
            x: (a.car.x + b.x) * 0.5,
            z: (a.car.z + b.z) * 0.5,
            npcDvx: 0,
            npcDvz: 0,
            npcDyawRate: 0,
            pushX,
            pushZ,
            hitNx: hit.nx,
            hitNz: hit.nz,
            bias: 0,
            forceB: 0,
          });
        }
        continue;
      }
      const bounce = closing > CITIZEN_CONTACT.bounceFrom ? 1 + CITIZEN_CONTACT.restitution : 1;
      const normalImpulse = closing * bounce;
      const scrape = clamp(-(rvx * hit.nz - rvz * hit.nx), -CITIZEN_CONTACT.friction * normalImpulse, CITIZEN_CONTACT.friction * normalImpulse);
      const impX = normalImpulse * hit.nx + scrape * hit.nz;
      const impZ = normalImpulse * hit.nz - scrape * hit.nx;
      a.car.vx += impX * shareA;
      a.car.vz += impZ * shareA;
      const npcDvx = -impX * shareB;
      const npcDvz = -impZ * shareB;
      b.vx += npcDvx;
      b.vz += npcDvz;
      b.speed = M.hypot(b.vx, b.vz);
      a.car.speed = M.hypot(a.car.vx, a.car.vz);
      a.car.forwardSpeed = a.car.vx * M.sin(a.car.yaw) + a.car.vz * M.cos(a.car.yaw);
      const massShareA = specB.mass / (specA.mass + specB.mass);
      const massShareB = specA.mass / (specA.mass + specB.mass);
      const forceA = closing * massShareA;
      const forceB = closing * massShareB;
      const lateral = (a.car.x - b.x) * hit.nz - (a.car.z - b.z) * hit.nx;
      const bias = clamp(lateral / (specA.halfWidth + specB.halfWidth), -1, 1);
      let npcDyawRate = 0;
      if (closing > CITIZEN_CONTACT.bounceFrom) {
        a.car.yawRate += clamp(bias * forceA * CHASSIS.spinShare, -CHASSIS.maxRotation, CHASSIS.maxRotation);
        strikeCar(a.car, forceA, -hit.nx, -hit.nz, bias);
        if (movable) {
          npcDyawRate = clamp(bias * forceB * CHASSIS.spinShare * 1.65, -4.8, 4.8);
        }
      }
      if (closing >= CITIZEN_CONTACT.minReportClosing || (movable && closing >= 0.35)) {
        const impact: CitizenVehicleImpact = {
          vehicleId: a.id,
          citizenId: b.id,
          closingSpeed: closing,
          x: (a.car.x + b.x) * 0.5,
          z: (a.car.z + b.z) * 0.5,
          npcDvx,
          npcDvz,
          npcDyawRate,
          pushX,
          pushZ,
          hitNx: hit.nx,
          hitNz: hit.nz,
          bias,
          forceB,
        };
        if (b.parked === true && onWakeParked?.(b, impact)) {
          const removeAt = colliders.indexOf(b);
          if (removeAt >= 0) colliders.splice(removeAt, 1);
        } else {
          onImpact?.(impact);
        }
      }
    }
  }
}
