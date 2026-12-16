import { M } from './dmath.ts';
import type { World } from './world.ts';

export const SPEED_TRAP_RULES = {
  verticalTolerance: 5.5,
  maxStepMetres: 40,
  cooldownSeconds: 14,
  missCooldownSeconds: 6,
  missMinShare: 0.75,
  tier2OverKmh: 35,
  tier3OverKmh: 70,
  tier1Reward: 75,
  tier2Reward: 150,
  tier3Reward: 250,
  personalBestBonus: 100,
  mpsToKmh: 3.6,
  minReasonableBestKmh: 60,
  maxReasonableBestKmh: 360,
  storageKey: 'coastline:traps:v1',
} as const;

export interface SpeedTrapDef {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly halfWidth: number;
  readonly targetKmh: number;
}

export const SPEED_TRAPS: readonly SpeedTrapDef[] = [
  { id: 'main-strip', name: 'Main Street Strip', x: 0, z: 160, yaw: M.PI, halfWidth: 7.5, targetKmh: 115 },
  { id: 'sunset-approach', name: 'Sunset Approach', x: 0, z: -40, yaw: M.PI, halfWidth: 7.5, targetKmh: 125 },
  { id: 'sunset-blvd', name: 'Sunset Blvd', x: 240, z: -80, yaw: M.PI * 0.5, halfWidth: 7.5, targetKmh: 130 },
  { id: 'rambla-straight', name: 'Rambla Straight', x: 400, z: 220, yaw: M.PI, halfWidth: 7.5, targetKmh: 125 },
  { id: 'pch-oceanfront', name: 'PCH Oceanfront', x: 100, z: 520, yaw: M.PI * 0.5, halfWidth: 8.9, targetKmh: 140 },
  { id: 'harbor-causeway', name: 'Harbor Causeway', x: 540, z: 122.9, yaw: 1.562, halfWidth: 8.0, targetKmh: 135 },
  { id: 'heron-straight', name: 'Heron Ave Straight', x: 1100, z: -252.1, yaw: M.PI, halfWidth: 6.1, targetKmh: 120 },
];

export interface SpeedTrapNode extends SpeedTrapDef {
  readonly y: number;
}

export interface SpeedTrapHitEvent {
  readonly kind: 'speed-trap';
  readonly trapIndex: number;
  readonly trapId: string;
  readonly trapName: string;
  readonly speedKmh: number;
  readonly targetKmh: number;
  readonly stars: 1 | 2 | 3;
  readonly newBest: boolean;
  readonly reward: number;
}

export interface SpeedTrapMissEvent {
  readonly kind: 'speed-trap-miss';
  readonly trapIndex: number;
  readonly trapId: string;
  readonly trapName: string;
  readonly speedKmh: number;
  readonly targetKmh: number;
}

export type SpeedTrapEvent = SpeedTrapHitEvent | SpeedTrapMissEvent;

export interface SpeedTrapState {
  readonly traps: readonly SpeedTrapNode[];
  readonly cooldowns: number[];
  readonly missCooldowns: number[];
  readonly bestKmh: Record<string, number>;
  prevX: number;
  prevY: number;
  prevZ: number;
  hasPrev: boolean;
  triggeredCount: number;
}

export function parseSpeedTrapBests(raw: string | null): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw) return out;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return out;
    const record = parsed as Record<string, unknown>;
    for (const trap of SPEED_TRAPS) {
      const value = record[trap.id];
      if (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= SPEED_TRAP_RULES.minReasonableBestKmh &&
        value <= SPEED_TRAP_RULES.maxReasonableBestKmh
      ) {
        out[trap.id] = Math.round(value);
      }
    }
  } catch {
    return out;
  }
  return out;
}

export function createSpeedTrapState(
  world: Pick<World, 'groundAt'>,
  bestKmh: Record<string, number> = {},
): SpeedTrapState {
  return {
    traps: SPEED_TRAPS.map((t) => ({ ...t, y: world.groundAt(t.x, t.z) })),
    cooldowns: SPEED_TRAPS.map(() => 0),
    missCooldowns: SPEED_TRAPS.map(() => 0),
    bestKmh: { ...bestKmh },
    prevX: 0,
    prevY: 0,
    prevZ: 0,
    hasPrev: false,
    triggeredCount: 0,
  };
}

export function bestSpeedTrapKmh(state: SpeedTrapState): number {
  let best = 0;
  for (const v of Object.values(state.bestKmh)) {
    if (v > best) best = v;
  }
  return best;
}

export function stepSpeedTraps(
  state: SpeedTrapState,
  x: number,
  y: number,
  z: number,
  speedMps: number,
  driving: boolean,
  alive: boolean,
  dt: number,
): SpeedTrapEvent | null {
  for (let i = 0; i < state.cooldowns.length; i++) {
    const cur = state.cooldowns[i] ?? 0;
    if (cur > 0) state.cooldowns[i] = Math.max(0, cur - dt);
    const mCur = state.missCooldowns[i] ?? 0;
    if (mCur > 0) state.missCooldowns[i] = Math.max(0, mCur - dt);
  }
  if (!driving || !alive) {
    state.hasPrev = false;
    return null;
  }
  if (!state.hasPrev) {
    state.prevX = x;
    state.prevY = y;
    state.prevZ = z;
    state.hasPrev = true;
    return null;
  }
  const prevX = state.prevX;
  const prevY = state.prevY;
  const prevZ = state.prevZ;
  state.prevX = x;
  state.prevY = y;
  state.prevZ = z;

  if (M.hypot(x - prevX, z - prevZ) > SPEED_TRAP_RULES.maxStepMetres) return null;
  const speedKmh = Math.round(Math.abs(speedMps) * SPEED_TRAP_RULES.mpsToKmh);

  for (let i = 0; i < state.traps.length; i++) {
    if ((state.cooldowns[i] ?? 0) > 0) continue;
    const trap = state.traps[i];
    if (!trap) continue;
    const minFeedbackKmh = Math.round(trap.targetKmh * SPEED_TRAP_RULES.missMinShare);
    if (speedKmh < minFeedbackKmh) continue;
    const isHit = speedKmh >= trap.targetKmh;
    if (!isHit && (state.missCooldowns[i] ?? 0) > 0) continue;
    const fx = M.sin(trap.yaw);
    const fz = M.cos(trap.yaw);
    const rx = fz;
    const rz = -fx;
    const prevAlong = (prevX - trap.x) * fx + (prevZ - trap.z) * fz;
    const currAlong = (x - trap.x) * fx + (z - trap.z) * fz;
    if (prevAlong === currAlong) continue;
    const crossed = (prevAlong <= 0 && currAlong >= 0) || (prevAlong >= 0 && currAlong <= 0);
    if (!crossed) continue;
    const frac = -prevAlong / (currAlong - prevAlong);
    const crossX = prevX + (x - prevX) * frac;
    const crossY = prevY + (y - prevY) * frac;
    const crossZ = prevZ + (z - prevZ) * frac;
    if (Math.abs(crossY - trap.y) > SPEED_TRAP_RULES.verticalTolerance) continue;
    const lateral = Math.abs((crossX - trap.x) * rx + (crossZ - trap.z) * rz);
    if (lateral > trap.halfWidth) continue;

    if (!isHit) {
      state.missCooldowns[i] = SPEED_TRAP_RULES.missCooldownSeconds;
      return {
        kind: 'speed-trap-miss',
        trapIndex: i,
        trapId: trap.id,
        trapName: trap.name,
        speedKmh,
        targetKmh: trap.targetKmh,
      };
    }

    state.cooldowns[i] = SPEED_TRAP_RULES.cooldownSeconds;
    state.missCooldowns[i] = 0;
    state.triggeredCount++;
    const over = speedKmh - trap.targetKmh;
    const stars: 1 | 2 | 3 = over >= SPEED_TRAP_RULES.tier3OverKmh
      ? 3
      : over >= SPEED_TRAP_RULES.tier2OverKmh
        ? 2
        : 1;
    const baseReward = stars === 3
      ? SPEED_TRAP_RULES.tier3Reward
      : stars === 2
        ? SPEED_TRAP_RULES.tier2Reward
        : SPEED_TRAP_RULES.tier1Reward;
    const prevBest = state.bestKmh[trap.id];
    const newBest = prevBest === undefined || speedKmh > prevBest;
    if (newBest && speedKmh <= SPEED_TRAP_RULES.maxReasonableBestKmh) {
      state.bestKmh[trap.id] = speedKmh;
    }
    const reward = baseReward + (newBest ? SPEED_TRAP_RULES.personalBestBonus : 0);
    return {
      kind: 'speed-trap',
      trapIndex: i,
      trapId: trap.id,
      trapName: trap.name,
      speedKmh,
      targetKmh: trap.targetKmh,
      stars,
      newBest,
      reward,
    };
  }
  return null;
}
