import { M } from './dmath.ts';

export const NEAR_MISS_RULES = {
  minSpeedMps: 20.8,
  minRelativeSpeedMps: 10.0,
  minClearanceMetres: 1.5,
  maxClearanceMetres: 3.6,
  maxPassStepMetres: 25.0,
  comboWindowSeconds: 4.5,
  maxCombo: 5,
  baseReward: 30,
  perCarCooldownSeconds: 3.0,
  collisionGraceSeconds: 1.2,
  mpsToKmh: 3.6,
} as const;

export interface TrafficActorLike {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly speed: number;
  readonly wrecked?: boolean;
}

export interface NearMissEvent {
  readonly kind: 'near-miss';
  readonly combo: number;
  readonly reward: number;
  readonly speedKmh: number;
}

export interface NearMissState {
  combo: number;
  comboTimer: number;
  graceTimer: number;
  readonly cooldowns: number[];
  readonly prevAlong: number[];
  totalCount: number;
}

export function createNearMissState(): NearMissState {
  return {
    combo: 0,
    comboTimer: 0,
    graceTimer: 0,
    cooldowns: [],
    prevAlong: [],
    totalCount: 0,
  };
}

export function stepNearMiss(
  state: NearMissState,
  x: number,
  z: number,
  yaw: number,
  speedMps: number,
  impact: number,
  driving: boolean,
  alive: boolean,
  airborne: boolean,
  traffic: readonly TrafficActorLike[],
  dt: number,
): NearMissEvent | null {
  while (state.cooldowns.length < traffic.length) state.cooldowns.push(0);
  while (state.prevAlong.length < traffic.length) state.prevAlong.push(Number.NaN);
  for (let i = 0; i < state.cooldowns.length; i++) {
    const cur = state.cooldowns[i] ?? 0;
    if (cur > 0) state.cooldowns[i] = Math.max(0, cur - dt);
  }
  if (state.graceTimer > 0) state.graceTimer = Math.max(0, state.graceTimer - dt);

  if (!driving || !alive) {
    state.combo = 0;
    state.comboTimer = 0;
    state.prevAlong.fill(Number.NaN);
    return null;
  }
  if (impact > 0) {
    state.combo = 0;
    state.comboTimer = 0;
    state.graceTimer = NEAR_MISS_RULES.collisionGraceSeconds;
  }
  if (state.comboTimer > 0) {
    state.comboTimer -= dt;
    if (state.comboTimer <= 0) {
      state.combo = 0;
      state.comboTimer = 0;
    }
  }

  const fx = M.sin(yaw);
  const fz = M.cos(yaw);
  const canAward = impact <= 0 && !airborne && state.graceTimer <= 0 && speedMps >= NEAR_MISS_RULES.minSpeedMps;
  let awarded: NearMissEvent | null = null;
  let totalReward = 0;

  for (let i = 0; i < traffic.length; i++) {
    const car = traffic[i];
    if (!car) continue;
    const dx = car.x - x;
    const dz = car.z - z;
    const along = dx * fx + dz * fz;
    const prev = state.prevAlong[i] ?? Number.NaN;
    state.prevAlong[i] = along;

    if (!canAward || car.wrecked || (state.cooldowns[i] ?? 0) > 0) continue;
    if (!Number.isFinite(prev) || prev <= 0 || along > 0) continue;
    if (prev - along > NEAR_MISS_RULES.maxPassStepMetres) continue;

    const lateral = Math.abs(dx * fz - dz * fx);
    if (lateral < NEAR_MISS_RULES.minClearanceMetres || lateral > NEAR_MISS_RULES.maxClearanceMetres) continue;

    const relVx = fx * speedMps - M.sin(car.yaw) * car.speed;
    const relVz = fz * speedMps - M.cos(car.yaw) * car.speed;
    if (M.hypot(relVx, relVz) < NEAR_MISS_RULES.minRelativeSpeedMps) continue;

    state.cooldowns[i] = NEAR_MISS_RULES.perCarCooldownSeconds;
    state.combo = Math.min(NEAR_MISS_RULES.maxCombo, state.combo + 1);
    state.comboTimer = NEAR_MISS_RULES.comboWindowSeconds;
    state.totalCount++;
    totalReward += NEAR_MISS_RULES.baseReward * state.combo;
    awarded = {
      kind: 'near-miss',
      combo: state.combo,
      reward: totalReward,
      speedKmh: Math.round(speedMps * NEAR_MISS_RULES.mpsToKmh),
    };
  }
  return awarded;
}
