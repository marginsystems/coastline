import { M } from './dmath.ts';
import type { World } from './world.ts';

export const DRIFT_ZONE_RULES = {
  verticalTolerance: 5.5,
  maxStepMetres: 40,
  corridorMarginMetres: 110,
  cooldownSeconds: 10,
  onFootGraceSeconds: 6,
  stationarySpeedMps: 1.5,
  stationaryTimeoutSeconds: 8,
  maxRunSeconds: 90,
  minDriftSpeedMps: 8.0,
  minDriftSlip: 0.16,
  maxSlipBonus: 1.4,
  pointsPerSecondBase: 160,
  speedNormMps: 20,
  tier1Reward: 125,
  tier2Reward: 250,
  tier3Reward: 400,
  personalBestBonus: 150,
  minReasonableScore: 100,
  maxReasonableScore: 50000,
  storageKey: 'coastline:driftzones:v1',
} as const;

export interface DriftGateDef {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}

export interface DriftZoneDef {
  readonly id: string;
  readonly name: string;
  readonly halfWidth: number;
  readonly roadHalfWidth: number;
  readonly gateA: DriftGateDef;
  readonly gateB: DriftGateDef;
  readonly target1: number;
  readonly target2: number;
  readonly target3: number;
}

export const DRIFT_ZONES: readonly DriftZoneDef[] = [
  {
    id: 'surfrider-sweep',
    name: 'Surfrider Drift Strip',
    halfWidth: 7.5,
    roadHalfWidth: 6.0,
    gateA: { x: -60.0, z: 320.0, yaw: 1.571 },
    gateB: { x: 220.0, z: 320.0, yaw: 1.571 },
    target1: 1200,
    target2: 2400,
    target3: 4000,
  },
  {
    id: 'latigo-canyon',
    name: 'Latigo Canyon Switchbacks',
    halfWidth: 6.5,
    roadHalfWidth: 5.0,
    gateA: { x: -489.8, z: -145.8, yaw: -0.954 },
    gateB: { x: -722.9, z: -53.9, yaw: -0.626 },
    target1: 1800,
    target2: 3500,
    target3: 5800,
  },
  {
    id: 'harbor-sweeper',
    name: 'Harbor Boulevard Sweep',
    halfWidth: 8.0,
    roadHalfWidth: 6.5,
    gateA: { x: 620.0, z: 121.9, yaw: 1.614 },
    gateB: { x: 1010.6, z: 38.3, yaw: 1.813 },
    target1: 1600,
    target2: 3200,
    target3: 5200,
  },
  {
    id: 'cliffside-run',
    name: 'Cliffside Drive Run',
    halfWidth: 6.1,
    roadHalfWidth: 4.6,
    gateA: { x: 659.8, z: -451.7, yaw: 1.663 },
    gateB: { x: 1079.6, z: -510.6, yaw: 1.651 },
    target1: 1400,
    target2: 2800,
    target3: 4600,
  },
];

export interface DriftGateNode extends DriftGateDef {
  readonly y: number;
}

export interface DriftZoneNode extends DriftZoneDef {
  readonly gateA: DriftGateNode;
  readonly gateB: DriftGateNode;
  readonly midX: number;
  readonly midZ: number;
  readonly maxRadius: number;
}

export type DriftZoneEvent =
  | { readonly kind: 'drift-zone-started'; readonly zoneIndex: number; readonly zoneId: string; readonly zoneName: string; readonly target1: number }
  | {
      readonly kind: 'drift-zone-finished';
      readonly zoneIndex: number;
      readonly zoneId: string;
      readonly zoneName: string;
      readonly score: number;
      readonly stars: 0 | 1 | 2 | 3;
      readonly target1: number;
      readonly newBest: boolean;
      readonly reward: number;
    }
  | { readonly kind: 'drift-zone-cancelled'; readonly zoneName: string; readonly reason: 'off-course' | 'abandoned' };

export interface DriftZoneState {
  readonly zones: readonly DriftZoneNode[];
  readonly cooldowns: number[];
  readonly bestScores: Record<string, number>;
  activeIndex: number | null;
  exitSide: 'A' | 'B';
  score: number;
  elapsed: number;
  onFootTimer: number;
  stationaryTimer: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  hasPrev: boolean;
  completedCount: number;
}

export function parseDriftZoneBests(raw: string | null): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw) return out;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return out;
    const rec = parsed as Record<string, unknown>;
    for (const zone of DRIFT_ZONES) {
      const value = rec[zone.id];
      if (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= DRIFT_ZONE_RULES.minReasonableScore &&
        value <= DRIFT_ZONE_RULES.maxReasonableScore
      ) {
        out[zone.id] = Math.round(value);
      }
    }
  } catch {
    return out;
  }
  return out;
}

export function createDriftZoneState(
  world: Pick<World, 'groundAt'>,
  bestScores: Record<string, number> = {},
): DriftZoneState {
  return {
    zones: DRIFT_ZONES.map((z) => {
      const midX = (z.gateA.x + z.gateB.x) * 0.5;
      const midZ = (z.gateA.z + z.gateB.z) * 0.5;
      const halfChord = M.hypot(z.gateB.x - z.gateA.x, z.gateB.z - z.gateA.z) * 0.5;
      return {
        ...z,
        gateA: { ...z.gateA, y: world.groundAt(z.gateA.x, z.gateA.z) },
        gateB: { ...z.gateB, y: world.groundAt(z.gateB.x, z.gateB.z) },
        midX,
        midZ,
        maxRadius: halfChord + DRIFT_ZONE_RULES.corridorMarginMetres,
      };
    }),
    cooldowns: DRIFT_ZONES.map(() => 0),
    bestScores: { ...bestScores },
    activeIndex: null,
    exitSide: 'B',
    score: 0,
    elapsed: 0,
    onFootTimer: 0,
    stationaryTimer: 0,
    prevX: 0,
    prevY: 0,
    prevZ: 0,
    hasPrev: false,
    completedCount: 0,
  };
}

export function bestDriftZoneScore(state: DriftZoneState): number {
  let best = 0;
  for (const score of Object.values(state.bestScores)) {
    if (score > best) best = score;
  }
  return best;
}

export function activeDriftExitGate(state: DriftZoneState): DriftGateNode | null {
  if (state.activeIndex === null) return null;
  const zone = state.zones[state.activeIndex];
  if (!zone) return null;
  return state.exitSide === 'A' ? zone.gateA : zone.gateB;
}

export function driftZoneStars(zone: Pick<DriftZoneDef, 'target1' | 'target2' | 'target3'>, score: number): 0 | 1 | 2 | 3 {
  if (score >= zone.target3) return 3;
  if (score >= zone.target2) return 2;
  if (score >= zone.target1) return 1;
  return 0;
}

function crossedGate(
  prevX: number,
  prevY: number,
  prevZ: number,
  x: number,
  y: number,
  z: number,
  gate: DriftGateNode,
  halfWidth: number,
  positiveDir: boolean,
): boolean {
  const fx = M.sin(gate.yaw);
  const fz = M.cos(gate.yaw);
  const rx = fz;
  const rz = -fx;
  const prevAlong = (prevX - gate.x) * fx + (prevZ - gate.z) * fz;
  const currAlong = (x - gate.x) * fx + (z - gate.z) * fz;
  const matches = positiveDir ? prevAlong <= 0 && currAlong > 0 : prevAlong >= 0 && currAlong < 0;
  if (!matches) return false;
  const frac = -prevAlong / (currAlong - prevAlong);
  const crossX = prevX + (x - prevX) * frac;
  const crossY = prevY + (y - prevY) * frac;
  const crossZ = prevZ + (z - prevZ) * frac;
  if (Math.abs(crossY - gate.y) > DRIFT_ZONE_RULES.verticalTolerance) return false;
  const lateral = Math.abs((crossX - gate.x) * rx + (crossZ - gate.z) * rz);
  return lateral <= halfWidth;
}

function resetRun(state: DriftZoneState, zoneIndex: number | null): void {
  if (zoneIndex !== null) state.cooldowns[zoneIndex] = DRIFT_ZONE_RULES.cooldownSeconds;
  state.activeIndex = null;
  state.score = 0;
  state.elapsed = 0;
  state.onFootTimer = 0;
  state.stationaryTimer = 0;
}

export function stepDriftZones(
  state: DriftZoneState,
  x: number,
  y: number,
  z: number,
  speedMps: number,
  slip: number,
  drifting: boolean,
  airborne: boolean,
  driving: boolean,
  alive: boolean,
  blocked: boolean,
  dt: number,
): DriftZoneEvent | null {
  for (let i = 0; i < state.cooldowns.length; i++) {
    const cur = state.cooldowns[i] ?? 0;
    if (cur > 0) state.cooldowns[i] = Math.max(0, cur - dt);
  }

  if (blocked) {
    if (state.activeIndex !== null) {
      const activeZone = state.zones[state.activeIndex];
      resetRun(state, state.activeIndex);
      state.hasPrev = false;
      if (activeZone) return { kind: 'drift-zone-cancelled', zoneName: activeZone.name, reason: 'abandoned' };
    }
    state.hasPrev = false;
    return null;
  }

  if (!alive) {
    if (state.activeIndex !== null) {
      const activeZone = state.zones[state.activeIndex];
      resetRun(state, state.activeIndex);
      state.hasPrev = false;
      if (activeZone) return { kind: 'drift-zone-cancelled', zoneName: activeZone.name, reason: 'abandoned' };
    }
    state.hasPrev = false;
    return null;
  }

  if (state.activeIndex !== null) {
    const zoneIdx = state.activeIndex;
    const zone = state.zones[zoneIdx];
    if (!zone) {
      resetRun(state, null);
      return null;
    }
    state.elapsed += dt;
    if (!driving) {
      state.onFootTimer += dt;
      state.prevX = x;
      state.prevY = y;
      state.prevZ = z;
      state.hasPrev = true;
      if (state.onFootTimer >= DRIFT_ZONE_RULES.onFootGraceSeconds) {
        resetRun(state, zoneIdx);
        return { kind: 'drift-zone-cancelled', zoneName: zone.name, reason: 'abandoned' };
      }
      return null;
    }
    state.onFootTimer = 0;

    if (Math.abs(speedMps) < DRIFT_ZONE_RULES.stationarySpeedMps) {
      state.stationaryTimer += dt;
    } else {
      state.stationaryTimer = 0;
    }
    if (state.stationaryTimer >= DRIFT_ZONE_RULES.stationaryTimeoutSeconds || state.elapsed >= DRIFT_ZONE_RULES.maxRunSeconds) {
      resetRun(state, zoneIdx);
      return { kind: 'drift-zone-cancelled', zoneName: zone.name, reason: 'abandoned' };
    }

    const prevX = state.hasPrev ? state.prevX : x;
    const prevY = state.hasPrev ? state.prevY : y;
    const prevZ = state.hasPrev ? state.prevZ : z;
    state.prevX = x;
    state.prevY = y;
    state.prevZ = z;
    state.hasPrev = true;

    if (M.hypot(x - zone.midX, z - zone.midZ) > zone.maxRadius) {
      resetRun(state, zoneIdx);
      return { kind: 'drift-zone-cancelled', zoneName: zone.name, reason: 'off-course' };
    }

    const absSpeed = Math.abs(speedMps);
    const absSlip = Math.abs(slip);
    if (!airborne && drifting && absSpeed >= DRIFT_ZONE_RULES.minDriftSpeedMps && absSlip >= DRIFT_ZONE_RULES.minDriftSlip) {
      const slipScale = 1 + Math.min(DRIFT_ZONE_RULES.maxSlipBonus, absSlip);
      const speedScale = absSpeed / DRIFT_ZONE_RULES.speedNormMps;
      state.score += DRIFT_ZONE_RULES.pointsPerSecondBase * slipScale * speedScale * dt;
    }

    if (M.hypot(x - prevX, z - prevZ) > DRIFT_ZONE_RULES.maxStepMetres) return null;
    const exitGate = state.exitSide === 'B' ? zone.gateB : zone.gateA;
    if (crossedGate(prevX, prevY, prevZ, x, y, z, exitGate, zone.halfWidth, state.exitSide === 'B')) {
      const finalScore = Math.round(state.score);
      const stars = driftZoneStars(zone, finalScore);
      const prevBest = state.bestScores[zone.id];
      const newBest = stars > 0 && finalScore <= DRIFT_ZONE_RULES.maxReasonableScore && (prevBest === undefined || finalScore > prevBest);
      if (newBest) state.bestScores[zone.id] = finalScore;
      const baseReward = stars === 3
        ? DRIFT_ZONE_RULES.tier3Reward
        : stars === 2
          ? DRIFT_ZONE_RULES.tier2Reward
          : stars === 1
            ? DRIFT_ZONE_RULES.tier1Reward
            : 0;
      const reward = baseReward + (newBest ? DRIFT_ZONE_RULES.personalBestBonus : 0);
      if (stars > 0) state.completedCount++;
      resetRun(state, zoneIdx);
      return {
        kind: 'drift-zone-finished',
        zoneIndex: zoneIdx,
        zoneId: zone.id,
        zoneName: zone.name,
        score: finalScore,
        stars,
        target1: zone.target1,
        newBest,
        reward,
      };
    }
    return null;
  }

  if (!driving) {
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
  if (M.hypot(x - prevX, z - prevZ) > DRIFT_ZONE_RULES.maxStepMetres) return null;

  for (let i = 0; i < state.zones.length; i++) {
    if ((state.cooldowns[i] ?? 0) > 0) continue;
    const zone = state.zones[i];
    if (!zone) continue;
    if (crossedGate(prevX, prevY, prevZ, x, y, z, zone.gateA, zone.halfWidth, true)) {
      state.activeIndex = i;
      state.exitSide = 'B';
      state.score = 0;
      state.elapsed = 0;
      state.onFootTimer = 0;
      state.stationaryTimer = 0;
      return { kind: 'drift-zone-started', zoneIndex: i, zoneId: zone.id, zoneName: zone.name, target1: zone.target1 };
    }
    if (crossedGate(prevX, prevY, prevZ, x, y, z, zone.gateB, zone.halfWidth, false)) {
      state.activeIndex = i;
      state.exitSide = 'A';
      state.score = 0;
      state.elapsed = 0;
      state.onFootTimer = 0;
      state.stationaryTimer = 0;
      return { kind: 'drift-zone-started', zoneIndex: i, zoneId: zone.id, zoneName: zone.name, target1: zone.target1 };
    }
  }
  return null;
}
