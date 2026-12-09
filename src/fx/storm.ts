import { clamp, lerp } from '../../sim/math.ts';

export const STORM = {
  intervalRange: [18, 46],
  thunderDelayRange: [0.45, 1.5],
  flashDuration: 0.42,
  exposureBoost: 0.72,
  squallCycleSeconds: 52,
  squallMinShare: 0.68,
  squallMaxShare: 1.12,
} as const;

export interface StormState {
  nextFlashIn: number;
  flashAge: number;
  thunderIn: number;
  phase: number;
}

export interface StormSample {
  readonly rainScale: number;
  readonly flash: number;
  readonly thunder: boolean;
}

export function createStorm(random: () => number = Math.random): StormState {
  return {
    nextFlashIn: lerp(STORM.intervalRange[0], STORM.intervalRange[1], random()),
    flashAge: STORM.flashDuration + 1,
    thunderIn: -1,
    phase: random() * Math.PI * 2,
  };
}

export function stepStorm(storm: StormState, rainStrength: number, dt: number, random: () => number = Math.random): StormSample {
  storm.phase += (dt * Math.PI * 2) / STORM.squallCycleSeconds;
  const squallWave = 0.5 + 0.5 * Math.sin(storm.phase);
  const rainScale = lerp(STORM.squallMinShare, STORM.squallMaxShare, squallWave);

  if (rainStrength > 0.25) {
    storm.nextFlashIn -= dt * rainStrength;
    if (storm.nextFlashIn <= 0) {
      storm.flashAge = 0;
      storm.thunderIn = lerp(STORM.thunderDelayRange[0], STORM.thunderDelayRange[1], random());
      storm.nextFlashIn = lerp(STORM.intervalRange[0], STORM.intervalRange[1], random());
    }
  }

  let flash = 0;
  if (storm.flashAge < STORM.flashDuration) {
    const t = storm.flashAge / STORM.flashDuration;
    const primary = Math.exp(-t * 14);
    const flicker = Math.exp(-((t - 0.32) ** 2) / 0.004) * 0.78;
    flash = clamp((primary + flicker) * rainStrength, 0, 1);
    storm.flashAge += dt;
  }

  let thunder = false;
  if (storm.thunderIn >= 0) {
    storm.thunderIn -= dt;
    if (storm.thunderIn <= 0) {
      storm.thunderIn = -1;
      thunder = true;
    }
  }

  return { rainScale, flash, thunder };
}
