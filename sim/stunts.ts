import { M } from './dmath.ts';

export const STUNT_RULES = {
  minAirSeconds: 0.72,
  minDistanceMetres: 12,
  minPeakLiftMetres: 0.9,
  minLandingSpeed: 5.5,
  bigAirMetres: 24,
  bigAirSeconds: 1.15,
  insaneMetres: 38,
  insaneSeconds: 1.55,
  stuntReward: 75,
  bigAirReward: 150,
  insaneReward: 300,
  personalBestReward: 100,
  cooldownSeconds: 2.0,
  storageKey: 'coastline:stunts:v1',
  maxReasonableBestMetres: 400,
} as const;

export type StuntTier = 'stunt' | 'big-air' | 'insane';

export interface StuntJumpEvent {
  readonly kind: 'stunt-jump';
  readonly tier: StuntTier;
  readonly label: string;
  readonly distanceMetres: number;
  readonly airSeconds: number;
  readonly peakLiftMetres: number;
  readonly newBest: boolean;
  readonly reward: number;
}

export interface StuntState {
  airborne: boolean;
  launchX: number;
  launchZ: number;
  airSeconds: number;
  peakLift: number;
  cooldown: number;
  totalJumps: number;
  bestDistanceMetres: number;
}

export function parseStuntBestMetres(raw: string | null): number {
  if (!raw) return 0;
  try {
    const parsed: unknown = JSON.parse(raw);
    const val = typeof parsed === 'number'
      ? parsed
      : typeof parsed === 'object' && parsed !== null
        ? (parsed as Record<string, unknown>)['bestDistanceMetres']
        : null;
    if (typeof val === 'number' && Number.isFinite(val) && val >= STUNT_RULES.minDistanceMetres && val <= STUNT_RULES.maxReasonableBestMetres) {
      return Math.round(val);
    }
  } catch {
    return 0;
  }
  return 0;
}

export function serializeStuntBestMetres(bestDistanceMetres: number): string {
  return JSON.stringify({ bestDistanceMetres: Math.max(0, Math.round(bestDistanceMetres)) });
}

export function createStuntState(bestDistanceMetres = 0): StuntState {
  const clamped = Number.isFinite(bestDistanceMetres)
    ? Math.max(0, Math.min(STUNT_RULES.maxReasonableBestMetres, Math.round(bestDistanceMetres)))
    : 0;
  return {
    airborne: false,
    launchX: 0,
    launchZ: 0,
    airSeconds: 0,
    peakLift: 0,
    cooldown: 0,
    totalJumps: 0,
    bestDistanceMetres: clamped,
  };
}

export function stepStunts(
  state: StuntState,
  driving: boolean,
  alive: boolean,
  airborne: boolean,
  x: number,
  y: number,
  z: number,
  groundY: number,
  speed: number,
  dt: number,
  inWater = false,
  crashed = false,
): StuntJumpEvent | null {
  state.cooldown = Math.max(0, state.cooldown - dt);
  if (!driving || !alive) {
    state.airborne = false;
    state.airSeconds = 0;
    state.peakLift = 0;
    return null;
  }

  if (airborne) {
    const lift = Math.max(0, y - groundY);
    if (!state.airborne) {
      state.airborne = true;
      state.launchX = x;
      state.launchZ = z;
      state.airSeconds = dt;
      state.peakLift = lift;
    } else {
      state.airSeconds += dt;
      if (lift > state.peakLift) state.peakLift = lift;
    }
    return null;
  }

  if (!state.airborne) return null;
  const airSeconds = state.airSeconds;
  const peakLift = state.peakLift;
  const distanceMetres = M.hypot(x - state.launchX, z - state.launchZ);
  state.airborne = false;
  state.airSeconds = 0;
  state.peakLift = 0;

  if (
    state.cooldown > 0 ||
    inWater ||
    crashed ||
    distanceMetres > STUNT_RULES.maxReasonableBestMetres ||
    speed < STUNT_RULES.minLandingSpeed ||
    airSeconds < STUNT_RULES.minAirSeconds ||
    distanceMetres < STUNT_RULES.minDistanceMetres ||
    peakLift < STUNT_RULES.minPeakLiftMetres
  ) {
    return null;
  }

  const tier: StuntTier =
    distanceMetres >= STUNT_RULES.insaneMetres || airSeconds >= STUNT_RULES.insaneSeconds
      ? 'insane'
      : distanceMetres >= STUNT_RULES.bigAirMetres || airSeconds >= STUNT_RULES.bigAirSeconds
        ? 'big-air'
        : 'stunt';
  const baseReward = tier === 'insane' ? STUNT_RULES.insaneReward : tier === 'big-air' ? STUNT_RULES.bigAirReward : STUNT_RULES.stuntReward;
  const label = tier === 'insane' ? 'INSANE STUNT' : tier === 'big-air' ? 'BIG AIR' : 'STUNT JUMP';
  state.cooldown = STUNT_RULES.cooldownSeconds;
  state.totalJumps++;
  const roundedDist = Math.round(distanceMetres);
  const newBest = roundedDist > state.bestDistanceMetres && roundedDist <= STUNT_RULES.maxReasonableBestMetres;
  if (newBest) state.bestDistanceMetres = roundedDist;
  const reward = baseReward + (newBest ? STUNT_RULES.personalBestReward : 0);
  return {
    kind: 'stunt-jump',
    tier,
    label,
    distanceMetres: roundedDist,
    airSeconds,
    peakLiftMetres: peakLift,
    newBest,
    reward,
  };
}
