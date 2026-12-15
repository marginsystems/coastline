import { smoothstep } from '../../../sim/math.ts';
import type { ShopUnit } from '../../../sim/world/shopfronts.ts';
import {
  bakeNeonBounceInSlices,
  clearNeonBounce,
  type Mass,
  type NeonBounceBake,
  setNeonBounceStrength,
} from '../../render/neon-bounce.ts';
import { NEON_STREET } from './neon-street.ts';

export const NEON_BOUNCE_ARRIVAL = { seconds: 0.6 } as const;

let generation = 0;
let startedBlocks: readonly Mass[] | null = null;
let pendingBake: Promise<NeonBounceBake | null> | null = null;
let readyGeneration = -1;
let readySince: number | null = null;

function ensureStarted(blocks: readonly Mass[], units: readonly ShopUnit[]): Promise<NeonBounceBake | null> {
  if (startedBlocks === blocks && pendingBake) return pendingBake;
  generation += 1;
  const token = generation;
  startedBlocks = blocks;
  readySince = null;
  const promise = bakeNeonBounceInSlices(blocks, units, () => generation === token).then((bake) => {
    if (bake && generation === token) readyGeneration = token;
    return bake;
  });
  pendingBake = promise;
  return promise;
}

export function preloadNeonBounce(blocks: readonly Mass[], units: readonly ShopUnit[]): Promise<NeonBounceBake | null> {
  return ensureStarted(blocks, units);
}

export function neonBounceArrival(secondsSinceReady: number): number {
  return smoothstep(0, NEON_BOUNCE_ARRIVAL.seconds, secondsSinceReady);
}

export function updateNeonBounce(night: number, seconds: number, blocks: readonly Mass[], units: readonly ShopUnit[]): void {
  if (night > NEON_STREET.visibleFrom && startedBlocks !== blocks) void ensureStarted(blocks, units);
  if (readyGeneration !== generation) {
    setNeonBounceStrength(0);
    return;
  }
  const glow = smoothstep(...NEON_STREET.fade, night);
  if (glow <= 0) {
    setNeonBounceStrength(0);
    return;
  }
  if (readySince === null || seconds < readySince) readySince = seconds;
  setNeonBounceStrength(glow * neonBounceArrival(seconds - readySince));
}

export function disposeNeonBounce(): void {
  generation += 1;
  startedBlocks = null;
  pendingBake = null;
  readySince = null;
  clearNeonBounce();
}

export function isNeonBounceActive(): boolean {
  return startedBlocks !== null;
}

export function pendingNeonBounce(): Promise<NeonBounceBake | null> | null {
  return pendingBake;
}
