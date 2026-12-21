export const STATE_CADENCE = {
  stateLen: 14,
  contactLen: 16,
  activeMs: 55,
  cruiseMs: 110,
  idlePosEps: 0.03,
  idleVertEps: 0.04,
  idleAngleEps: 0.015,
  idleSpeedEps: 0.15,
  idleAuxEps: 0.03,
  cruiseYawEps: 0.035,
  cruiseSteerEps: 0.08,
  cruiseSpeedEps: 0.8,
  cruiseVertEps: 0.12,
  cruiseMinSpeed: 1.5,
} as const;

const DISCRETE_SLOTS: readonly number[] = [5, 6, 7, 8, 10, 11, 13];
const round1 = (n: number): number => Math.round(n * 10) / 10;
const round2 = (n: number): number => Math.round(n * 100) / 100;

export function quantizeOwaState(state: readonly number[]): number[] {
  const out: number[] = [];
  const len = state.length === STATE_CADENCE.contactLen && state[8] === 1
    ? STATE_CADENCE.contactLen : Math.min(state.length, STATE_CADENCE.stateLen);
  for (let i = 0; i < len; i++) {
    const v = state[i] ?? 0;
    if (i === 5 || i === 6 || i === 7 || i === 8 || i === 10 || i === 11 || i === 13) out.push(Math.round(v));
    else if (i === 9) out.push(round1(v));
    else out.push(round2(v));
  }
  return out;
}

export function stateSendIntervalMs(prev: readonly number[] | null, next: readonly number[]): number | null {
  if (!prev || prev.length !== next.length) return 0;
  for (const idx of DISCRETE_SLOTS) {
    if (prev[idx] !== next[idx]) return STATE_CADENCE.activeMs;
  }
  const dx = (next[0] ?? 0) - (prev[0] ?? 0);
  const dy = Math.abs((next[1] ?? 0) - (prev[1] ?? 0));
  const dz = (next[2] ?? 0) - (prev[2] ?? 0);
  const distXZ = Math.hypot(dx, dz);
  const dYaw = Math.abs(Math.atan2(Math.sin((next[3] ?? 0) - (prev[3] ?? 0)), Math.cos((next[3] ?? 0) - (prev[3] ?? 0))));
  const dPitch = Math.abs((next[4] ?? 0) - (prev[4] ?? 0));
  const speed = next[9] ?? 0;
  const dSpeed = Math.abs(speed - (prev[9] ?? 0));
  const dVelocity = Math.hypot((next[14] ?? 0) - (prev[14] ?? 0), (next[15] ?? 0) - (prev[15] ?? 0));
  const aux = next[12] ?? 0;
  const dAux = Math.abs(aux - (prev[12] ?? 0));
  if (
    distXZ < STATE_CADENCE.idlePosEps
    && dy < STATE_CADENCE.idleVertEps
    && dYaw < STATE_CADENCE.idleAngleEps
    && dPitch < STATE_CADENCE.idleAngleEps
    && dSpeed < STATE_CADENCE.idleSpeedEps
    && dVelocity < STATE_CADENCE.idleSpeedEps
    && dAux < STATE_CADENCE.idleAuxEps
  ) {
    return null;
  }
  const driving = (next[8] ?? 0) > 0.5;
  if (
    driving
    && speed >= STATE_CADENCE.cruiseMinSpeed
    && dYaw <= STATE_CADENCE.cruiseYawEps
    && Math.abs(aux) <= STATE_CADENCE.cruiseSteerEps
    && dSpeed <= STATE_CADENCE.cruiseSpeedEps
    && dVelocity <= STATE_CADENCE.cruiseSpeedEps
    && dy <= STATE_CADENCE.cruiseVertEps
  ) {
    return STATE_CADENCE.cruiseMs;
  }
  return STATE_CADENCE.activeMs;
}
