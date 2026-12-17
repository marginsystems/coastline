import { BENCH, seatWeight } from './bench.ts';
import { overlapsVehicleHeight } from './vehicle-surfaces.ts';
import { M } from './dmath.ts';
import { clamp } from './math.ts';
import { applyCombatDamage, type CombatTarget, type SimEvent } from './combat.ts';
import type { LootState, LootWorldQuery } from './loot.ts';
import { launchPlayerRagdoll, type PlayerState } from './player.ts';
import type { Vehicle } from './vehicles.ts';
import { DT } from './clock.ts';
import { VEHICLES } from './world/vehicle-contact.ts';
import { POLICE, type Cop } from './world/police.ts';
import type { World } from './world.ts';

export const IMPACT_RULES = {
  minHitSpeed: 3.6,
  damagePerSpeed: 5.6,
  maxDamage: 160,
  minDamage: 16,
  carRadius: 2.15,
  clearance: 0.39,
  arrest: 0.52,
} as const;

export function pedestrianBody(p: PlayerState) {
  if (!p.alive || p.recovery > 0 || p.ragdoll) return null;
  if (p.mode.kind === 'on-foot' || p.mode.kind === 'exiting-vehicle') return p;
  if (p.mode.kind !== 'bench') return null;
  const offset = (BENCH.depth - BENCH.front) * seatWeight(p.mode.progress);
  return { x: p.x + offset * M.sin(p.yaw), y: p.y, z: p.z + offset * M.cos(p.yaw) };
}

export function strikeTargetWithVehicle(
  attackerId: number,
  attackerName: string,
  weaponLabel: string,
  target: CombatTarget,
  carX: number,
  carZ: number,
  carVx: number,
  carVz: number,
  speed: number,
  vehicles: readonly Vehicle[],
  loot: LootState,
  onEliminated: (killerId: number, victimId: number) => void,
  events: SimEvent[],
  world?: LootWorldQuery,
  sourceVehicleId?: number,
): boolean {
  const p = target.player;
  const body = pedestrianBody(p);
  if (!body || speed < IMPACT_RULES.minHitSpeed) return false;
  const dmg = Math.round(clamp(speed * IMPACT_RULES.damagePerSpeed, IMPACT_RULES.minDamage, IMPACT_RULES.maxDamage));
  const dx = body.x - carX;
  const dz = body.z - carZ;
  const d = M.hypot(dx, dz) || 1;
  const carSpeed = M.hypot(carVx, carVz) || speed;
  const fdx = carVx / carSpeed;
  const fdz = carVz / carSpeed;
  const sideDot = dx * (-fdz) + dz * fdx;
  const sideSign = sideDot >= 0 ? 1 : -1;
  const outX = dx / d * 0.65 + (-fdz * sideSign) * 0.35;
  const outZ = dz / d * 0.65 + (fdx * sideSign) * 0.35;
  const outLen = M.hypot(outX, outZ) || 1;
  const sidePush = clamp(speed * 0.34, 2.4, 7.5);
  const launchVx = carVx * 1.2 + (outX / outLen) * sidePush;
  const launchVz = carVz * 1.2 + (outZ / outLen) * sidePush;
  const launchVy = clamp(1.6 + speed * 0.11, 1.8, 4.6);
  launchPlayerRagdoll(p, launchVx, launchVy, launchVz, clamp(1.15 + speed * 0.045, 1.15, 2.2));
  if (p.ragdoll && sourceVehicleId !== undefined) p.ragdoll.source = sourceVehicleId;
  const res = applyCombatDamage(attackerId, attackerName, target, dmg, weaponLabel, false, vehicles, loot, onEliminated, events, carX, carZ, true, world);
  events.push({
    kind: 'hit',
    shooterId: attackerId,
    targetId: target.id,
    damage: dmg,
    headshot: false,
    shieldHit: res.shieldHit,
    shieldBroken: res.shieldBroken,
    kill: res.killed,
    x: p.x,
    y: p.y + 1.1,
    z: p.z,
  });
  return true;
}

export function resolveVehicleActorStrikes(
  attackerId: number,
  attackerName: string,
  weaponLabel: string,
  v: Vehicle,
  targets: readonly CombatTarget[],
  vehicles: readonly Vehicle[],
  loot: LootState,
  onEliminated: (killerId: number, victimId: number) => void,
  events: SimEvent[],
  world: LootWorldQuery,
  onStruck?: (target: CombatTarget) => void,
): void {
  if (v.car.speed < IMPACT_RULES.minHitSpeed) return;
  const spec = VEHICLES[v.kind];
  const halfW = spec.halfWidth + 0.44;
  const frontReach = spec.halfLength + 0.55 + v.car.speed * DT;
  const rearReach = -spec.halfLength * 0.5;
  const c = M.cos(v.car.yaw);
  const s = M.sin(v.car.yaw);
  for (const t of targets) {
    if (t.id === attackerId) continue;
    const body = pedestrianBody(t.player);
    if (!body) continue;
    const dx = body.x - v.car.x;
    const dz = body.z - v.car.z;
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    if (Math.abs(lx) > halfW || lz < rearReach || lz > frontReach) continue;
    const relY = body.y - v.air.y;
    const onHoodOrRoof = v.car.speed >= 4.2 && relY >= -0.35 && relY <= spec.height + 0.35;
    if (!onHoodOrRoof && !overlapsVehicleHeight(v.kind, lx, lz, relY, t.player.height)) continue;
    if (strikeTargetWithVehicle(attackerId, attackerName, weaponLabel, t, v.car.x, v.car.z, v.car.vx, v.car.vz, v.car.speed, vehicles, loot, onEliminated, events, world, v.id)) {
      onStruck?.(t);
    }
  }
}

export function resolveCopPedestrianHits(
  cops: readonly Cop[],
  targets: readonly CombatTarget[],
  vehicles: readonly Vehicle[],
  loot: LootState,
  onEliminated: (killerId: number, victimId: number) => void,
  events: SimEvent[],
  world: World,
): void {
  for (const cop of cops) {
    if (cop.mode === 'wrecked' || cop.speed < IMPACT_RULES.minHitSpeed) continue;
    const vx = M.sin(cop.yaw) * cop.speed;
    const vz = M.cos(cop.yaw) * cop.speed;
    const copGround = world.groundAt(cop.x, cop.z);
    for (const t of targets) {
      const body = pedestrianBody(t.player);
      if (!body) continue;
      const dx = body.x - cop.x, dz = body.z - cop.z;
      const side = dx * M.cos(cop.yaw) - dz * M.sin(cop.yaw);
      const ahead = dz * M.cos(cop.yaw) + dx * M.sin(cop.yaw);
      if (ahead < 0 || ahead > VEHICLES.cruiser.halfLength + IMPACT_RULES.clearance + cop.speed * DT
        || Math.abs(side) > VEHICLES.cruiser.halfWidth + IMPACT_RULES.clearance || !overlapsVehicleHeight('cruiser', side, ahead, body.y - copGround, t.player.height)) continue;
      if (strikeTargetWithVehicle(0, 'Malibu PD', 'Police Cruiser', t, cop.x, cop.z, vx, vz, cop.speed, vehicles, loot, onEliminated, events, world)) {
        cop.speed *= IMPACT_RULES.arrest;
        cop.hitCooldown = POLICE.hitCooldownSeconds;
        break;
      }
    }
  }
}
