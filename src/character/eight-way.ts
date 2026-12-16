import { MOTION_DATA } from '../../sim/motion-data.ts';
import type { LocomotionTier, TierWeights } from './locomotion.ts';
import { measureFor, type MotionLibrary } from './motion-library.ts';

const SECTORS = [
  { name: 'F', yaw: 0 }, { name: 'FL', yaw: 0 },
  { name: 'L', yaw: 0 }, { name: 'BL', yaw: 0 },
  { name: 'B', yaw: 0 }, { name: 'BR', yaw: 0 },
  { name: 'R', yaw: 0 }, { name: 'FR', yaw: 0 },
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

export function prefixedCycleKey(prefix: '' | 'rifle_', tier: LocomotionTier, direction: Direction): string {
  if (!prefix) return cycleKey(tier, direction);
  if (tier === 'sprint') return 'rifle_sprint_F';
  if (tier === 'crouch') return `rifle_crouch_${direction}`;
  const mapped = tier === 'jog' ? 'run' : tier;
  return `rifle_${mapped}_${direction}`;
}

function rowFor(key: string, motions?: MotionLibrary): readonly number[] {
  return measureFor(motions, key) ?? MOTION_DATA.walk_F;
}

function support(key: string, motions?: MotionLibrary) {
  return rowFor(key, motions)[6] ?? 0.35;
}

export function strideTiming(angle: number, tiers: TierWeights, motions?: MotionLibrary, prefix: '' | 'rifle_' = '') {
  const { a, b, weight } = directionPair(angle);
  let length = 0, duty = 0, duration = 0, totalWeight = 0;
  for (const name of Object.keys(tiers) as LocomotionTier[]) {
    const w = tiers[name] ?? 0;
    if (w <= 0) continue;
    const first = prefixedCycleKey(prefix, name, a.name);
    const second = prefixedCycleKey(prefix, name, b.name);
    const rowA = rowFor(first, motions);
    const rowB = rowFor(second, motions);
    const lenA = rowA[0] ?? 1.5;
    const lenB = rowB[0] ?? 1.5;
    const durA = rowA[1] ?? 0.85;
    const durB = rowB[1] ?? 0.85;
    const from = w * (1 - weight) * lenA;
    const to = w * weight * lenB;
    length += from + to;
    duty += from * support(first, motions) + to * support(second, motions);
    duration += w * ((1 - weight) * durA + weight * durB);
    totalWeight += w;
  }
  if (length <= 1e-4 || totalWeight <= 0) return { length: 1.5, duty: 0.4, duration: 0.85 };
  return { length: length / totalWeight, duty: duty / length, duration: Math.max(0.35, duration / totalWeight) };
}

export function phaseForTier(tier: LocomotionTier, phase: number, duty: number, dir: Direction = 'FL'): number {
  return synchronize(phase, duty, support(cycleKey(tier, dir)));
}

function synchronize(phase: number, duty: number, end: number): number {
  const half = phase >= TIMING.half ? TIMING.half : 0;
  const local = phase - half;
  if (local < duty) return half + (local * end) / Math.max(1e-4, duty);
  return half + end + ((local - duty) * (TIMING.half - end)) / Math.max(1e-4, TIMING.half - duty);
}

export function samplePhase(key: string, phase: number, duty: number, motions?: MotionLibrary): number {
  const row = rowFor(key, motions);
  const second = phase >= TIMING.half;
  const from = TIMING.offset + (second ? TIMING.samples : 0);
  const to = TIMING.offset + (second ? 0 : TIMING.samples);
  const targetDuty = support(key, motions);
  const aligned = synchronize(phase, duty, targetDuty);
  const t = second ? aligned - TIMING.half : aligned;
  if (t <= targetDuty) {
    const sample = (t / Math.max(1e-4, targetDuty)) * (TIMING.samples - 1);
    const i = Math.min(TIMING.samples - 2, Math.floor(sample));
    const a = row[from + i] ?? 0, b = row[from + i + 1] ?? 0;
    return wrap(a + (b - a) * (sample - i));
  }
  const last = row[from + TIMING.samples - 1] ?? 0;
  const travel = wrap((row[to] ?? 0) - last);
  return wrap(last + (travel * (t - targetDuty)) / Math.max(1e-4, TIMING.half - targetDuty));
}
