import type { BotActor } from './bots.ts';
import type { SimEvent } from './combat.ts';
import { M } from './dmath.ts';
import type { Vehicle } from './vehicles.ts';
import { placeCar } from './world/drive.ts';
import type { PoliceEvent } from './world/police.ts';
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
  recallPlayerClearance: 3.2,
  recallVehicleClearance: 5.2,
  recallCarProbeRadius: 1.6,
  recallCarProbeLift: 0.25,
  recallCarProbeHeight: 1.8,
  recallSlotMultipliers: [1, -1, 2, -2, 3, -3] as readonly number[],
  recallLaneSigns: [-1, 1] as readonly number[],
  escapeRewards: [0, 100, 225, 400, 600, 900],
  copTakedownReward: 175,
  bustedFine: 200,
  featMinEscapeLevel: 2,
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

export function isRecallSpotClear(
  x: number,
  z: number,
  px: number,
  pz: number,
  world: World,
  vehicleId: number,
  others: readonly Vehicle[],
): boolean {
  if (world.isDeepWater(x, z)) return false;
  if (M.hypot(x - px, z - pz) < BOUNTY_RULES.recallPlayerClearance) return false;
  for (const other of others) {
    if (other.id === vehicleId) continue;
    if (M.hypot(other.car.x - x, other.car.z - z) < BOUNTY_RULES.recallVehicleClearance) return false;
  }
  const y = world.groundAt(x, z);
  const probeY = y + BOUNTY_RULES.recallCarProbeLift;
  if (world.blockedAt(x, probeY, z, BOUNTY_RULES.recallCarProbeHeight) !== null) return false;
  if (world.pushCircleOut(x, z, BOUNTY_RULES.recallCarProbeRadius, probeY, BOUNTY_RULES.recallCarProbeHeight) !== null) return false;
  return true;
}

export function recallVehicleNear(
  vehicle: Vehicle,
  px: number,
  pz: number,
  world: World,
  others: readonly Vehicle[] = [],
): boolean {
  if (vehicle.delivery || vehicle.hp <= 0 || vehicle.driverId !== null || vehicle.reservedBy !== null) return false;
  if (M.hypot(vehicle.car.x - px, vehicle.car.z - pz) < BOUNTY_RULES.recallMinDist) return false;
  const hit = nearestRoadTo(world.malibu, px, pz);
  if (!hit) return false;
  const step = Math.max(1, Math.round(BOUNTY_RULES.recallLeadMeters / Math.max(BOUNTY_RULES.recallMinSpacing, hit.road.spacing)));
  const laneMag = hit.road.halfWidth * BOUNTY_RULES.recallLaneFactor;
  for (const mul of BOUNTY_RULES.recallSlotMultipliers) {
    const sample = roadSample(hit.road, hit.index + step * mul);
    for (const laneSign of BOUNTY_RULES.recallLaneSigns) {
      const lane = laneSign * laneMag;
      const x = sample.x + sample.nx * lane;
      const z = sample.z + sample.nz * lane;
      if (!isRecallSpotClear(x, z, px, pz, world, vehicle.id, others)) continue;
      const yaw = M.atan2(sample.tx * -laneSign, sample.tz * -laneSign);
      placeCar(vehicle.car, vehicle.air, x, z, yaw);
      vehicle.air.y = world.groundAt(x, z);
      vehicle.car.lateral = BOUNTY_RULES.recallLateralSentinel;
      return true;
    }
  }
  return false;
}

export function pursuitEscapeReward(level: number): number {
  const clamped = Math.max(0, Math.min(BOUNTY_RULES.escapeRewards.length - 1, Math.round(level)));
  return BOUNTY_RULES.escapeRewards[clamped] ?? 0;
}

export function applyPoliceEvents(
  policeEvents: readonly PoliceEvent[],
  primary: { readonly id: number; cash: number },
  driven: Vehicle | null,
  world: Pick<World, 'groundAt'>,
  events: SimEvent[],
): void {
  for (const evt of policeEvents) {
    if (evt.kind === 'wanted') {
      events.push({ kind: 'wanted', level: evt.level });
    } else if (evt.kind === 'escaped') {
      const reward = pursuitEscapeReward(evt.level);
      primary.cash += reward;
      events.push({ kind: 'escaped', level: evt.level, reward });
      if (reward > 0) {
        events.push({
          kind: 'cash',
          actorId: primary.id,
          delta: reward,
          reason: `Escaped ${'★'.repeat(Math.max(1, Math.min(5, evt.level)))} Pursuit`,
        });
      }
    } else if (evt.kind === 'cop-wrecked') {
      primary.cash += BOUNTY_RULES.copTakedownReward;
      events.push(
        { kind: 'cop-wrecked', x: evt.cop.x, y: world.groundAt(evt.cop.x, evt.cop.z), z: evt.cop.z },
        { kind: 'cash', actorId: primary.id, delta: BOUNTY_RULES.copTakedownReward, reason: 'Cruiser Takedown' },
      );
    } else if (evt.kind === 'busted') {
      primary.cash = Math.max(0, primary.cash - BOUNTY_RULES.bustedFine);
      if (driven) {
        driven.car.vx = 0;
        driven.car.vz = 0;
        driven.car.speed = 0;
        driven.car.forwardSpeed = 0;
        driven.car.impact = 0;
      }
      events.push(
        { kind: 'busted', fine: BOUNTY_RULES.bustedFine },
        { kind: 'cash', actorId: primary.id, delta: -BOUNTY_RULES.bustedFine, reason: 'Busted' },
      );
    } else if (evt.kind === 'ticket') {
      primary.cash = Math.max(0, primary.cash - evt.fine);
      events.push(
        { kind: 'ticket', fine: evt.fine },
        { kind: 'cash', actorId: primary.id, delta: -evt.fine, reason: 'Ticket' },
      );
    } else if (evt.kind === 'dispatch') {
      events.push({ kind: 'police-dispatch', line: evt.line, tone: evt.tone });
    } else if (evt.kind === 'spike-hit') {
      events.push({ kind: 'spike-hit', count: evt.count });
    }
  }
}
