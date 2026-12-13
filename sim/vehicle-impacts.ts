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
  damagePerSpeed: 3.2,
  maxDamage: 92,
  minDamage: 14,
  carRadius: 2.15,
  clearance: 0.39,
  arrest: 0.52,
} as const;

export function pedestrianBody(p: PlayerState) {
  if (!p.alive || p.recovery > 0 || p.ragdoll) return null;
  if (p.mode.kind === 'on-foot') return p;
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
): boolean {
  const p = target.player;
  const body = pedestrianBody(p);
  if (!body || speed < IMPACT_RULES.minHitSpeed) return false;
  const dmg = Math.round(clamp(speed * IMPACT_RULES.damagePerSpeed, IMPACT_RULES.minDamage, IMPACT_RULES.maxDamage));
  const dx = body.x - carX;
  const dz = body.z - carZ;
  const d = M.hypot(dx, dz) || 1;
  const launchVx = carVx * 0.57 + (dx / d) * clamp(speed * 0.23, 1, 6);
  const launchVz = carVz * 0.57 + (dz / d) * clamp(speed * 0.23, 1, 6);
  const launchVy = clamp(3.6 + speed * 0.24, 4.2, 8.8);
  launchPlayerRagdoll(p, launchVx, launchVy, launchVz, clamp(0.95 + speed * 0.04, 1.0, 2.0));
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
