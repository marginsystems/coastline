export interface Rng {
  next(): number;
  range(low: number, high: number): number;
  int(low: number, highExclusive: number): number;
  pick<T>(items: readonly T[]): T | undefined;
  fork(salt: number): Rng;
}

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createRng(seed: number): Rng {
  const raw = mulberry32(seed);
  return {
    next: raw,
    range(low, high) { return low + (high - low) * raw(); },
    int(low, highExclusive) { return low + Math.floor(raw() * (highExclusive - low)); },
    pick<T>(items: readonly T[]): T | undefined {
      if (items.length === 0) return undefined;
      return items[Math.floor(raw() * items.length)];
    },
    fork(salt) { return createRng((seed ^ Math.imul(salt | 0, 0x9e3779b1)) >>> 0); },
  };
}
