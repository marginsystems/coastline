import { M } from '../dmath.ts';
import { clamp } from '../math.ts';

export const LAMP_FALL = {
  breakSpeed: 12,
  retainedSpeed: 0.64,
  impactDamage: 0.45,
  initialRate: [1.3, 3] as const,
  speedToRate: 0.09,
  acceleration: 5.4,
  settlingSeconds: 0.36,
  bounceAngle: 0.065,
  groundLift: 0.18,
} as const;

export interface LampFall {
  readonly x: number;
  readonly z: number;
  readonly rate: number;
  readonly contactTime: number;
  seconds: number;
}

export function createLampFall(vx: number, vz: number, closingSpeed: number): LampFall {
  const speed = M.hypot(vx, vz);
  const rate = clamp(closingSpeed * LAMP_FALL.speedToRate, ...LAMP_FALL.initialRate);
  const contactTime = (Math.sqrt(rate * rate + LAMP_FALL.acceleration * M.PI) - rate) / LAMP_FALL.acceleration;
  return { x: vx / speed, z: vz / speed, rate, contactTime, seconds: 0 };
}

export function stepLampFalls(falls: Iterable<LampFall>, dt: number): void {
  for (const fall of falls) {
    fall.seconds = Math.min(fall.seconds + dt, fall.contactTime + LAMP_FALL.settlingSeconds);
  }
}

export function lampFallAngle(fall: LampFall): number {
  const { seconds, contactTime, rate } = fall;
  if (seconds < contactTime) return seconds * (rate + seconds * LAMP_FALL.acceleration * 0.5);
  const settled = (seconds - contactTime) / LAMP_FALL.settlingSeconds;
  return M.PI / 2 - LAMP_FALL.bounceAngle * Math.max(0, 1 - settled) * M.sin(M.PI * settled);
}

export function lampFallLift(angle: number): number {
  return LAMP_FALL.groundLift * M.sin(angle);
}
