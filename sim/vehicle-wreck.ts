import { M } from './dmath.ts';
import { applyCombatDamage, type CombatTarget, type SimEvent } from './combat.ts';
import type { LootState } from './loot.ts';
import { launchPlayerRagdoll, MOVE, placePlayerOnFoot } from './player.ts';
import { findSafeExitSpot, type Vehicle } from './vehicles.ts';
import { vehicleMaxHp } from './vehicle-catalog.ts';
import { VEHICLES } from './world/vehicle-contact.ts';
import type { World } from './world.ts';

export const WRECK_BURN = {
  igniteHpShare: 0.22,
  burnSeconds: 6,
} as const;

export const WRECK_BLAST = {
  label: 'Explosion',
  eventLift: 0.8,
  wearPerHp: 320,
  playerRadius: 7.5,
  playerMaxDamage: 85,
  occupantShare: 0.85,
  heightReach: 4,
  playerLaunch: 11,
  playerLift: 6.2,
  playerLiftBase: 2,
  ragdollSeconds: 1.4,
  vehicleRadius: 9,
  vehicleMaxDamage: 240,
  vehiclePush: 9,
  vehicleLiftFrom: 0.45,
  vehicleLift: 6,
  liftSpeed: 9.5,
  kickSpeed: 3.2,
  keepSpeed: 0.35,
  spinRate: 3.6,
} as const;

export interface BlastAttacker {
  readonly id: number;
  readonly name: string;
}

export interface WreckScene {
  readonly vehicles: readonly Vehicle[];
  readonly targets: readonly CombatTarget[];
  readonly world: World;
  readonly loot: LootState;
  readonly onEliminated: (killerId: number, victimId: number) => void;
  readonly events: SimEvent[];
}

interface PendingBlast {
  readonly vehicle: Vehicle;
  readonly fromX: number;
  readonly fromZ: number;
}

export function blastShare(dist: number, radius: number): number {
  return dist >= radius ? 0 : 1 - dist / radius;
}

export function isVehicleBurning(vehicle: Pick<Vehicle, 'hp' | 'kind'>): boolean {
  if (vehicle.hp <= 0) return false;
  return vehicle.hp <= vehicleMaxHp(vehicle.kind) * WRECK_BURN.igniteHpShare;
}

export function stepVehicleBurn(vehicles: readonly Vehicle[], dt: number, scene: WreckScene): number[] {
  if (dt <= 0) return [];
  const blown: number[] = [];
  for (const vehicle of vehicles) {
    if (!isVehicleBurning(vehicle)) continue;
    const maxHp = vehicleMaxHp(vehicle.kind);
    const drain = (maxHp * WRECK_BURN.igniteHpShare / WRECK_BURN.burnSeconds) * dt;
    vehicle.hp = Math.max(0, vehicle.hp - drain);
    vehicle.car.damage = Math.min(1, vehicle.car.damage + drain / WRECK_BLAST.wearPerHp);
    if (vehicle.hp <= 0) {
      blown.push(...detonateVehicle(vehicle, vehicle.car.x, vehicle.car.z, { id: 0, name: 'Engine Fire' }, scene));
    }
  }
  return blown;
}

export function damageVehicle(vehicle: Vehicle, amount: number): boolean {
  if (amount <= 0) return false;
  const scaled = amount * (vehicle.tune.armorScale ?? 1);
  vehicle.car.damage = Math.min(1, vehicle.car.damage + scaled / WRECK_BLAST.wearPerHp);
  if (vehicle.hp <= 0) return false;
  vehicle.hp = Math.max(0, vehicle.hp - scaled);
  return vehicle.hp <= 0;
}

export function launchWreck(vehicle: Vehicle, fromX: number, fromZ: number): void {
  const car = vehicle.car;
  const dx = car.x - fromX;
  const dz = car.z - fromZ;
  const d = M.hypot(dx, dz);
  const nx = d > 1e-3 ? dx / d : 0;
  const nz = d > 1e-3 ? dz / d : 0;
  car.vx = car.vx * WRECK_BLAST.keepSpeed + nx * WRECK_BLAST.kickSpeed;
  car.vz = car.vz * WRECK_BLAST.keepSpeed + nz * WRECK_BLAST.kickSpeed;
  car.speed = M.hypot(car.vx, car.vz);
  car.yawRate = (vehicle.id % 2 === 0 ? 1 : -1) * WRECK_BLAST.spinRate;
  vehicle.air.airborne = true;
  vehicle.air.vy = Math.max(vehicle.air.vy, WRECK_BLAST.liftSpeed);
  vehicle.air.airSeconds = 0;
}

function shoveVehicle(vehicle: Vehicle, nx: number, nz: number, share: number): void {
  const car = vehicle.car;
  car.vx += nx * WRECK_BLAST.vehiclePush * share;
  car.vz += nz * WRECK_BLAST.vehiclePush * share;
  car.speed = M.hypot(car.vx, car.vz);
  if (share < WRECK_BLAST.vehicleLiftFrom) return;
  vehicle.air.airborne = true;
  vehicle.air.vy = Math.max(vehicle.air.vy, WRECK_BLAST.vehicleLift * share);
  vehicle.air.airSeconds = 0;
}

function ejectOccupants(vehicle: Vehicle, scene: WreckScene): Set<number> {
  const ejected = new Set<number>();
  for (const t of scene.targets) {
    const mode = t.player.mode;
    if (!t.player.alive || !('vehicleId' in mode) || mode.vehicleId !== vehicle.id) continue;
    const exit = findSafeExitSpot(vehicle, scene.world, MOVE.standHeight);
    placePlayerOnFoot(t.player, exit.x, exit.y, exit.z, vehicle.car.yaw, false);
    ejected.add(t.id);
  }
  return ejected;
}

function splashPlayers(vehicle: Vehicle, ejected: ReadonlySet<number>, attacker: BlastAttacker, scene: WreckScene): void {
  const bx = vehicle.car.x;
  const by = vehicle.air.y;
  const bz = vehicle.car.z;
  for (const t of scene.targets) {
    const p = t.player;
    if (!p.alive || 'vehicleId' in p.mode) continue;
    const occupant = ejected.has(t.id);
    const dx = p.x - bx;
    const dz = p.z - bz;
    const dist = M.hypot(dx, dz);
    if (!occupant && Math.abs(p.y - by) > WRECK_BLAST.heightReach) continue;
    const share = occupant ? WRECK_BLAST.occupantShare : blastShare(dist, WRECK_BLAST.playerRadius);
    if (share <= 0) continue;
    const dmg = Math.round(WRECK_BLAST.playerMaxDamage * share);
    applyCombatDamage(attacker.id, attacker.name, t, dmg, WRECK_BLAST.label, false, scene.vehicles, scene.loot, scene.onEliminated, scene.events, bx, bz);
    if (!p.alive) continue;
    const nd = dist || 1;
    launchPlayerRagdoll(
      p,
      (dx / nd) * WRECK_BLAST.playerLaunch * share,
      WRECK_BLAST.playerLift * share + WRECK_BLAST.playerLiftBase,
      (dz / nd) * WRECK_BLAST.playerLaunch * share,
      WRECK_BLAST.ragdollSeconds,
    );
  }
}

function splashVehicles(vehicle: Vehicle, scene: WreckScene, queue: PendingBlast[]): void {
  const bx = vehicle.car.x;
  const bz = vehicle.car.z;
  for (const other of scene.vehicles) {
    if (other === vehicle) continue;
    const dx = other.car.x - bx;
    const dz = other.car.z - bz;
    const dist = M.hypot(dx, dz);
    const share = blastShare(dist, WRECK_BLAST.vehicleRadius);
    if (share <= 0 || Math.abs(other.air.y - vehicle.air.y) > WRECK_BLAST.heightReach) continue;
    const nd = dist || 1;
    shoveVehicle(other, dx / nd, dz / nd, share);
    if (damageVehicle(other, Math.round(WRECK_BLAST.vehicleMaxDamage * share))) queue.push({ vehicle: other, fromX: bx, fromZ: bz });
  }
}

export function detonateVehicle(first: Vehicle, fromX: number, fromZ: number, attacker: BlastAttacker, scene: WreckScene): number[] {
  const queue: PendingBlast[] = [{ vehicle: first, fromX, fromZ }];
  const blown: number[] = [];
  for (let i = 0; i < queue.length; i++) {
    const blast = queue[i];
    if (!blast) continue;
    const v = blast.vehicle;
    const driverId = v.driverId;
    v.driverId = null;
    v.reservedBy = null;
    v.wreckTimer = 0;
    blown.push(v.id);
    scene.events.push({ kind: 'vehicle-explode', vehicleId: v.id, driverId, attackerId: attacker.id, x: v.car.x, y: v.air.y + WRECK_BLAST.eventLift, z: v.car.z });
    const ejected = ejectOccupants(v, scene);
    splashPlayers(v, ejected, attacker, scene);
    splashVehicles(v, scene, queue);
    launchWreck(v, blast.fromX, blast.fromZ);
  }
  return blown;
}

export function damageDrivenVehicle(
  target: CombatTarget,
  amount: number,
  attacker: BlastAttacker,
  fromX: number,
  fromZ: number,
  scene: WreckScene,
): { readonly destroyed: boolean; readonly killed: boolean } {
  const mode = target.player.mode;
  if (!target.player.alive || !('vehicleId' in mode)) return { destroyed: false, killed: false };
  const vehicle = scene.vehicles.find((v) => v.id === mode.vehicleId);
  if (!vehicle) return { destroyed: false, killed: false };
  const destroyed = damageVehicle(vehicle, amount);
  const spec = VEHICLES[vehicle.kind];
  const dx = fromX - vehicle.car.x;
  const dz = fromZ - vehicle.car.z;
  const dist = M.hypot(dx, dz);
  let hitX = vehicle.car.x;
  let hitZ = vehicle.car.z;
  if (dist > 1e-3) {
    const sin = M.sin(vehicle.car.yaw);
    const cos = M.cos(vehicle.car.yaw);
    const lx = (dx * cos - dz * sin) / dist;
    const lz = (dx * sin + dz * cos) / dist;
    const reach = Math.min(spec.halfWidth / Math.max(Math.abs(lx), 1e-4), spec.halfLength / Math.max(Math.abs(lz), 1e-4));
    const ex = lx * reach;
    const ez = lz * reach;
    hitX = vehicle.car.x + ex * cos + ez * sin;
    hitZ = vehicle.car.z - ex * sin + ez * cos;
  }
  scene.events.push({
    kind: 'vehicle-hit',
    shooterId: attacker.id,
    vehicleId: vehicle.id,
    copId: null,
    damage: amount,
    x: hitX,
    y: vehicle.air.y + WRECK_BLAST.eventLift,
    z: hitZ,
    destroyed,
  });
  if (destroyed) detonateVehicle(vehicle, fromX, fromZ, attacker, scene);
  return { destroyed, killed: !target.player.alive };
}
