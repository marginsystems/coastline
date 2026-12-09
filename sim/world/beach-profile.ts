import { smoothstep } from '../math.ts';

const BEACH = {
  roadBuffer: 7,
  tideBuffer: 8,
  edgeFeather: 10,
  longWave: 0.072,
  crossWave: 0.19,
  windWave: 0.27,
  maximumRelief: 0.43,
  coverStart: 0.22,
  coverEnd: 0.54,
} as const;

export function beachRelief(x: number, z: number, roadside: number, shoreline: number): number {
  const back = roadside + BEACH.roadBuffer, front = shoreline - BEACH.tideBuffer;
  if (z <= back || z >= front) return 0;
  const rim = smoothstep(back, back + BEACH.edgeFeather, z) * (1 - smoothstep(front - BEACH.edgeFeather, front, z));
  const crest = Math.sin(x * BEACH.longWave + z * BEACH.crossWave + Math.cos(x * BEACH.windWave));
  const ripples = Math.sin(z * BEACH.windWave - x * BEACH.crossWave);
  return rim * BEACH.maximumRelief * (0.54 + 0.31 * crest + 0.15 * ripples);
}

export function duneScrubPosition(x: number, shore: number, verge: number, spread: number): { x: number; z: number } {
  return { x, z: verge + (shore - verge) * (BEACH.coverStart + (BEACH.coverEnd - BEACH.coverStart) * spread) };
}
