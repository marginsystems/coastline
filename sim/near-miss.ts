import { M } from './dmath.ts';

export const NEAR_MISS_RULES = {
  minSpeedMps: 20.8,
  minClearanceMetres: 1.5,
  maxClearanceMetres: 3.6,
  passAlongWindow: 2.2,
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
  totalCount: number;
}

export function createNearMissState(): NearMissState {
  return {
    combo: 0,
    comboTimer: 0,
    graceTimer: 0,
    cooldowns: [],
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
  for (let i = 0; i < state.cooldowns.length; i++) {
    const cur = state.cooldowns[i] ?? 0;
    if (cur > 0) state.cooldowns[i] = Math.max(0, cur - dt);
  }
  if (state.graceTimer > 0) state.graceTimer = Math.max(0, state.graceTimer - dt);

  if (!driving || !alive) {
    state.combo = 0;
    state.comboTimer = 0;
    return null;
  }
  if (impact > 0) {
    state.combo = 0;
    state.comboTimer = 0;
    state.graceTimer = NEAR_MISS_RULES.collisionGraceSeconds;
    return null;
  }
  if (state.comboTimer > 0) {
    state.comboTimer -= dt;
    if (state.comboTimer <= 0) {
      state.combo = 0;
      state.comboTimer = 0;
    }
  }
  if (airborne || state.graceTimer > 0 || Math.abs(speedMps) < NEAR_MISS_RULES.minSpeedMps) return null;

  const fx = M.sin(yaw);
  const fz = M.cos(yaw);
  for (let i = 0; i < traffic.length; i++) {
    if ((state.cooldowns[i] ?? 0) > 0) continue;
    const car = traffic[i];
    if (!car) continue;
    const dx = car.x - x;
    const dz = car.z - z;
    if (Math.abs(dx) > NEAR_MISS_RULES.maxClearanceMetres || Math.abs(dz) > NEAR_MISS_RULES.maxClearanceMetres) continue;
    const dist = M.hypot(dx, dz);
    if (dist > NEAR_MISS_RULES.maxClearanceMetres || dist < NEAR_MISS_RULES.minClearanceMetres) continue;
    const along = dx * fx + dz * fz;
    if (Math.abs(along) > NEAR_MISS_RULES.passAlongWindow) continue;

    state.cooldowns[i] = NEAR_MISS_RULES.perCarCooldownSeconds;
    state.combo = Math.min(NEAR_MISS_RULES.maxCombo, state.combo + 1);
    state.comboTimer = NEAR_MISS_RULES.comboWindowSeconds;
    state.totalCount++;
    return {
      kind: 'near-miss',
      combo: state.combo,
      reward: NEAR_MISS_RULES.baseReward * state.combo,
      speedKmh: Math.round(Math.abs(speedMps) * NEAR_MISS_RULES.mpsToKmh),
    };
  }
  return null;
}
