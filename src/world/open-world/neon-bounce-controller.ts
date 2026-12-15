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

let generation = 0;
let startedBlocks: readonly Mass[] | null = null;
let pendingBake: Promise<NeonBounceBake | null> | null = null;

function ensureStarted(blocks: readonly Mass[], units: readonly ShopUnit[]): Promise<NeonBounceBake | null> {
  if (startedBlocks === blocks && pendingBake) return pendingBake;
  generation += 1;
  const token = generation;
  startedBlocks = blocks;
  const promise = bakeNeonBounceInSlices(blocks, units, () => generation === token);
  pendingBake = promise;
  return promise;
}

export function preloadNeonBounce(blocks: readonly Mass[], units: readonly ShopUnit[]): Promise<NeonBounceBake | null> {
  return ensureStarted(blocks, units);
}

export function updateNeonBounce(night: number, blocks: readonly Mass[], units: readonly ShopUnit[]): void {
  const glow = smoothstep(...NEON_STREET.fade, night);
  setNeonBounceStrength(glow);
  if (night > NEON_STREET.visibleFrom && startedBlocks !== blocks) {
    void ensureStarted(blocks, units);
  }
}

export function disposeNeonBounce(): void {
  generation += 1;
  startedBlocks = null;
  pendingBake = null;
  clearNeonBounce();
}

export function isNeonBounceActive(): boolean {
  return startedBlocks !== null;
}

export function pendingNeonBounce(): Promise<NeonBounceBake | null> | null {
  return pendingBake;
}
