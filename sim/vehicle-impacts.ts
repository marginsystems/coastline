import { M } from './dmath.ts';
import { clamp } from './math.ts';
import { applyCombatDamage, type CombatTarget, type SimEvent } from './combat.ts';
import type { LootState, LootWorldQuery } from './loot.ts';
import { launchPlayerRagdoll } from './player.ts';
import type { Vehicle } from './vehicles.ts';
import type { Cop } from './world/police.ts';
import type { World } from './world.ts';

export const IMPACT_RULES = {
  minHitSpeed: 3.6,
  damagePerSpeed: 3.2,
  maxDamage: 92,
  minDamage: 14,
  carRadius: 2.15,
  copRadius: 2.15,
} as const;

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
  if (!p.alive || p.recovery > 0 || p.mode.kind !== 'on-foot' || p.ragdoll) return false;
  if (speed < IMPACT_RULES.minHitSpeed) return false;
  const dmg = Math.round(clamp(speed * IMPACT_RULES.damagePerSpeed, IMPACT_RULES.minDamage, IMPACT_RULES.maxDamage));
  const dx = p.x - carX;
  const dz = p.z - carZ;
  const d = M.hypot(dx, dz) || 1;
  const launchVx = carVx * 0.85 + (dx / d) * clamp(speed * 0.45, 3, 9);
  const launchVz = carVz * 0.85 + (dz / d) * clamp(speed * 0.45, 3, 9);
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
      if (!t.player.alive || t.player.mode.kind !== 'on-foot' || t.player.ragdoll) continue;
      if (M.hypot(t.player.x - cop.x, t.player.z - cop.z) < IMPACT_RULES.copRadius && Math.abs(t.player.y - copGround) < 1.8) {
        strikeTargetWithVehicle(0, 'Malibu PD', 'Police Cruiser', t, cop.x, cop.z, vx, vz, cop.speed, vehicles, loot, onEliminated, events, world);
      }
    }
  }
}
