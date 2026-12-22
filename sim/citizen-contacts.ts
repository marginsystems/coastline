import { strikeCar } from './car.ts';
import { resolveFleetContacts, type Confine, type FleetBody, type FleetImpact } from './world/fleet-contacts.ts';
import { M } from './dmath.ts';
import type { VehiclePose } from './physics.ts';
import type { Vehicle } from './vehicles.ts';
import { type VehicleKind } from './world/vehicle-contact.ts';

export const CITIZEN_CONTACT = {
  poseIdBase: 30000,
  surfaceRadius: 45,
  correction: 0.015,
  bounceFrom: 1.4,
  vehicleDamageFrom: 3,
  minImpulse: 0.35,
  severeCrashSpeed: 12,
  maxCrashDamage: 45,
  crashDamageScale: 3,
  crashDamageOffset: 10,
} as const;

export interface CitizenVehicleCollider {
  readonly id: number;
  readonly kind?: VehicleKind;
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
  roomParking?: boolean;
  remoteDrivers?: Omit<FleetBody, 'id'>[];
  onContactFrame?: (row: import('../net/contact-frame.ts').ContactRow) => void;
  onParkedContact?: (car: CitizenVehicleCollider, impact: CitizenVehicleImpact) => void;
  onSecondary?: (id: number, dvx: number, dvz: number, spin: number, dx: number, dz: number) => void;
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
      kind: c.kind ?? 'sedan',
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
  resolveStreetContacts(vehicles, { colliders, onImpact }, onWakeParked, () => true);
}

export function resolveStreetContacts(
  vehicles: readonly Vehicle[],
  bridge?: CitizenVehicleBridge,
  wake?: (collider: CitizenVehicleCollider, impact: CitizenVehicleImpact) => boolean,
  skip?: (a: Vehicle, b: Vehicle) => boolean,
  groundAt?: (x: number, z: number) => number,
  responder?: (v: Vehicle) => boolean,
  primaryId?: number,
  responderKey?: (v: Vehicle) => [number, number] | undefined,
  confine?: Confine,
): void {
  const bodies = new Map<number, FleetBody>();
  const connected = bridge?.onContactFrame && primaryId !== undefined ? new Map<number, number>() : undefined;
  const drivers = new Map<number, Vehicle>();
  const finish: (() => void)[] = [];
  for (const v of vehicles) {
    const c = v.car;
    const id = bodies.size;
    drivers.set(id, v);
    if (connected && v.driverId === primaryId) connected.set(id, 1);
    const body: FleetBody = {
      id, kind: v.kind, inVehicle: true, bottom: v.air.y, x: c.x, z: c.z, yaw: c.yaw, vx: c.vx, vz: c.vz,
      speed: c.speed, yawRate: c.yawRate, shoveTimer: 0,
      onContact(hit) {
        const threshold = drivers.has(hit.other.id) ? CITIZEN_CONTACT.vehicleDamageFrom : CITIZEN_CONTACT.bounceFrom;
        if (hit.closing > threshold) strikeCar(c, hit.force, -hit.nx, -hit.nz, hit.bias);
      },
    };
    bodies.set(id, body);
    finish.push(() => {
      if (body.x === c.x && body.z === c.z && body.vx === c.vx && body.vz === c.vz) return;
      const key = v.driverId !== primaryId && connected?.has(id) && responderKey?.(v);
      if (key) bridge?.onContactFrame?.([key[0], key[1], body.x, body.z, body.yaw, body.vx, body.vz, body.yawRate]);
      c.x = body.x; c.z = body.z; c.vx = body.vx; c.vz = body.vz;
      c.yawRate = body.yawRate;
      c.speed = body.speed;
      c.forwardSpeed = c.vx * M.sin(c.yaw) + c.vz * M.cos(c.yaw);
    });
  }
  for (const c of bridge?.colliders ?? []) {
    let strongest: FleetImpact | undefined;
    let primary: FleetImpact | undefined;
    let ivx = 0, ivz = 0, spin = 0, dx = 0, dz = 0;
    const body: FleetBody = {
      id: bodies.size, kind: c.kind, inVehicle: true, bottom: groundAt?.(c.x, c.z) ?? 0,
      x: c.x, z: c.z, yaw: c.yaw, vx: c.vx, vz: c.vz, speed: c.speed, yawRate: 0, shoveTimer: 0,
      fixed: c.movable === false, sleeping: c.parked && c.speed === 0,
      onContact(hit) {
        if (!strongest || hit.closing > strongest.closing) strongest = hit;
        const driver = drivers.get(hit.other.id);
        if (!driver || (bridge?.roomParking && responder?.(driver))) return;
        if (!primary || hit.closing > primary.closing) primary = hit;
        ivx += hit.dvx; ivz += hit.dvz; spin += hit.spin; dx += hit.dx; dz += hit.dz;
      },
    };
    bodies.set(body.id, body);
    finish.push(() => {
      if (!strongest || !bridge) return;
      const dvx = body.vx - c.vx, dvz = body.vz - c.vz, px = body.x - c.x, pz = body.z - c.z;
      c.x = body.x; c.z = body.z; c.vx = body.vx; c.vz = body.vz; c.speed = body.speed;
      if (connected?.has(body.id) && (M.hypot(dvx, dvz) > 0.01 || M.hypot(px, pz) > 0.001)) {
        bridge.onContactFrame?.([c.parked ? 4 : 0, c.id, c.x, c.z, c.yaw, c.vx, c.vz, body.yawRate]);
      }
      const hit = c.parked ? strongest : primary;
      if (hit && (c.parked || hit.closing >= CITIZEN_CONTACT.minImpulse || M.hypot(dx, dz) > CITIZEN_CONTACT.correction)) {
        const impact = {
          citizenId: c.id, vehicleId: drivers.get(hit.other.id)?.id ?? -1, closingSpeed: hit.closing,
          x: (body.x + hit.other.x) / 2, z: (body.z + hit.other.z) / 2,
          npcDvx: c.parked ? dvx : ivx, npcDvz: c.parked ? dvz : ivz, npcDyawRate: c.parked ? body.yawRate : spin,
          pushX: c.parked ? px : dx, pushZ: c.parked ? pz : dz,
          hitNx: -hit.nx, hitNz: -hit.nz, bias: hit.bias, forceB: hit.force,
        };
        if (c.parked) {
          if (bridge.roomParking) bridge.onParkedContact?.(c, impact);
          if (!bridge.roomParking && wake?.(c, impact)) {
            const index = bridge.colliders.indexOf(c);
            if (index >= 0) bridge.colliders.splice(index, 1);
          } else {
            bridge.onImpact?.(impact);
          }
          return;
        }
        bridge.onImpact?.(impact);
      } else {
        ivx = ivz = spin = dx = dz = 0;
      }
      if (M.hypot(dvx - ivx, dvz - ivz) + M.hypot(px - dx, pz - dz) > CITIZEN_CONTACT.correction) {
        bridge.onSecondary?.(c.id, dvx - ivx, dvz - ivz, body.yawRate - spin, px - dx, pz - dz);
      }
    });
  }
  const remoteStart = bodies.size;
  if (connected) for (const car of bridge?.remoteDrivers ?? []) {
    bodies.set(bodies.size, { ...car, id: bodies.size, fixed: true });
  }
  resolveFleetContacts(bodies, undefined, 0, connected, (a, b) => {
    const va = drivers.get(a.id), vb = drivers.get(b.id);
    if (a.id >= remoteStart || b.id >= remoteStart) {
      const local = a.id >= remoteStart ? b : a;
      return !connected?.has(local.id) || drivers.get(local.id)?.driverId === primaryId;
    }
    return va && vb ? skip?.(va, vb) ?? false : false;
  }, undefined, confine);
  for (const write of finish) write();
}
