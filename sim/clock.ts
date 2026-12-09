export const TICK_HZ = 120;
export const DT = 1 / TICK_HZ;
export const MAX_FRAME_SECONDS = 0.25;

export interface FixedClock {
  advance(deltaSeconds: number, step: () => void): number;
  reset(): void;
}

export function createFixedClock(): FixedClock {
  let accumulator = 0;
  return {
    advance(deltaSeconds, step) {
      const clamped = Math.max(0, Math.min(MAX_FRAME_SECONDS, deltaSeconds));
      accumulator += clamped;
      let steps = 0;
      while (accumulator >= DT) {
        step();
        accumulator -= DT;
        steps++;
      }
      return accumulator / DT;
    },
    reset() {
      accumulator = 0;
    },
  };
}
