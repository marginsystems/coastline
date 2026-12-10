import type { BotActor } from './bots.ts';
import { M } from './dmath.ts';
import type { Vehicle } from './vehicles.ts';
import { placeCar } from './world/drive.ts';
import { roadSample } from './world/roads.ts';
import { nearestRoadTo } from './world/world.ts';
import type { World } from './world.ts';

export const BOUNTY_RULES = {
  reward: 400,
  streakBonusPerKill: 50,
  siphonShield: 25,
  firstDelaySeconds: 1.5,
  respawnDelaySeconds: 6,
  preferMinDist: 42,
  preferMaxDist: 320,
  recallCooldownSeconds: 12,
  recallMinDist: 30,
  preferIdealDist: 135,
  preferMinPenalty: 3,
  preferMaxPenalty: 2,
  recallLeadMeters: 7,
  recallMinSpacing: 0.5,
  recallLaneFactor: 0.45,
  recallLateralSentinel: 1e6,
} as const;

export interface BountyState {
  targetBotId: number | null;
  targetName: string;
  reward: number;
  cooldown: number;
  completed: number;
}

export function createBountyState(): BountyState {
  return {
    targetBotId: null,
    targetName: '',
    reward: BOUNTY_RULES.reward,
    cooldown: BOUNTY_RULES.firstDelaySeconds,
    completed: 0,
  };
}

export function stepBounty(
  state: BountyState,
  bots: readonly BotActor[],
  anchorX: number,
  anchorZ: number,
  dt: number,
): BotActor | null {
  if (state.targetBotId !== null) {
    const active = bots.find((b) => b.id === state.targetBotId && b.player.alive);
    if (active) return active;
    state.targetBotId = null;
    state.targetName = '';
    state.cooldown = BOUNTY_RULES.respawnDelaySeconds;
  }
  state.cooldown = Math.max(0, state.cooldown - dt);
  if (state.cooldown > 0) return null;

  let best: BotActor | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const b of bots) {
    if (!b.player.alive) continue;
    const d = M.hypot(b.player.x - anchorX, b.player.z - anchorZ);
    const penalty = d < BOUNTY_RULES.preferMinDist
      ? (BOUNTY_RULES.preferMinDist - d) * BOUNTY_RULES.preferMinPenalty
      : d > BOUNTY_RULES.preferMaxDist
        ? (d - BOUNTY_RULES.preferMaxDist) * BOUNTY_RULES.preferMaxPenalty
        : 0;
    const score = Math.abs(d - BOUNTY_RULES.preferIdealDist) + penalty;
    if (score < bestScore) {
      bestScore = score;
      best = b;
    }
  }
  if (!best) return null;
  state.targetBotId = best.id;
  state.targetName = best.name;
  state.reward = BOUNTY_RULES.reward;
  best.player.shield = Math.max(best.player.shield, 100);
  return best;
}

export function recallVehicleNear(vehicle: Vehicle, px: number, pz: number, world: World): boolean {
  if (vehicle.hp <= 0 || vehicle.driverId !== null || vehicle.reservedBy !== null) return false;
  if (M.hypot(vehicle.car.x - px, vehicle.car.z - pz) < BOUNTY_RULES.recallMinDist) return false;
  const hit = nearestRoadTo(world.malibu, px, pz);
  if (!hit) return false;
  const step = Math.max(1, Math.round(BOUNTY_RULES.recallLeadMeters / Math.max(BOUNTY_RULES.recallMinSpacing, hit.road.spacing)));
  const sample = roadSample(hit.road, hit.index + step);
  const lane = -hit.road.halfWidth * BOUNTY_RULES.recallLaneFactor;
  const x = sample.x + sample.nx * lane;
  const z = sample.z + sample.nz * lane;
  const yaw = M.atan2(sample.tx, sample.tz);
  placeCar(vehicle.car, vehicle.air, x, z, yaw);
  vehicle.air.y = world.groundAt(x, z);
  vehicle.car.lateral = BOUNTY_RULES.recallLateralSentinel;
  return true;
}
