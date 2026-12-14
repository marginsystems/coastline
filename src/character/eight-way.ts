import { MOTION_DATA } from '../../sim/motion-data.ts';
import type { LocomotionTier, TierWeights } from './locomotion.ts';

const SECTORS = [
  { name: 'F', yaw: 0 }, { name: 'FL', yaw: 0.706 },
  { name: 'L', yaw: 0.064 }, { name: 'BL', yaw: -0.42 },
  { name: 'B', yaw: 0 }, { name: 'BR', yaw: 0.42 },
  { name: 'R', yaw: -0.064 }, { name: 'FR', yaw: -0.706 },
] as const;

const TIMING = { half: 0.5, samples: 15, offset: 7, step: Math.PI / 4 } as const;
export type Direction = typeof SECTORS[number]['name'];
export type CycleKey = keyof typeof MOTION_DATA;
const wrap = (t: number) => t - Math.floor(t);

export function directionPair(angle: number) {
  const sector = ((angle / TIMING.step) % SECTORS.length + SECTORS.length) % SECTORS.length;
  const i = Math.floor(sector), t = sector - i;
  const a = SECTORS[i] ?? SECTORS[0], b = SECTORS[(i + 1) % SECTORS.length] ?? SECTORS[0];
  return { a, b, weight: t * t * (3 - 2 * t) };
}

export function cycleKey(tier: LocomotionTier, direction: Direction): CycleKey {
  return tier === 'sprint' ? 'sprint_F' : `${tier}_${direction}`;
}

function support(key: CycleKey) {
  return MOTION_DATA[key][6];
}

export function strideTiming(angle: number, tiers: TierWeights) {
  const { a, b, weight } = directionPair(angle);
  let length = 0, duty = 0;
  for (const name of Object.keys(tiers) as LocomotionTier[]) {
    const first = cycleKey(name, a.name), second = cycleKey(name, b.name);
    const w = tiers[name] ?? 0;
    const from = w * (1 - weight) * MOTION_DATA[first][0], to = w * weight * MOTION_DATA[second][0];
    length += from + to;
    duty += from * support(first) + to * support(second);
  }
  return { length, duty: duty / length };
}

export function phaseForTier(tier: LocomotionTier, phase: number, duty: number, dir: Direction = 'FL'): number {
  return synchronize(phase, duty, support(cycleKey(tier, dir)));
}

function synchronize(phase: number, duty: number, end: number): number {
  const half = phase >= TIMING.half ? TIMING.half : 0;
  const local = phase - half;
  if (local < duty) return half + local * end / duty;
  return half + end + (local - duty) * (TIMING.half - end) / (TIMING.half - duty);
}

export function samplePhase(key: CycleKey, phase: number, duty: number): number {
  const row: readonly number[] = MOTION_DATA[key];
  const second = phase >= TIMING.half;
  const from = TIMING.offset + (second ? TIMING.samples : 0);
  const to = TIMING.offset + (second ? 0 : TIMING.samples);
  const aligned = synchronize(phase, duty, support(key));
  duty = support(key);
  const t = second ? aligned - TIMING.half : aligned;
  if (t <= duty) {
    const sample = t / duty * (TIMING.samples - 1);
    const i = Math.min(TIMING.samples - 2, Math.floor(sample));
    const a = row[from + i] ?? 0, b = row[from + i + 1] ?? 0;
    return wrap(a + (b - a) * (sample - i));
  }
  const last = row[from + TIMING.samples - 1] ?? 0;
  const travel = wrap((row[to] ?? 0) - last);
  return wrap(last + travel * (t - duty) / (TIMING.half - duty));
}
