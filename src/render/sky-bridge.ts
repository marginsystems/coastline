import type * as THREE from 'three';
import { lerp, smoothstep } from '../../sim/math.ts';

export const SKY_BRIDGE = {
  nightOut: [0.3, 0.55],
  dayIn: [0.55, 0.82],
  night: { sky: [0.19, 0.18, 0.127], ground: [0.445, 0.47, 0.46] },
  day: { sky: [0.72, 0.78, 1.15], ground: [0.55, 0.5, 0.55] },
  dimmest: 0.001,
} as const;

export interface SkyShares {
  readonly night: number;
  readonly day: number;
  readonly gap: number;
}

export function skyShares(daylight: number): SkyShares {
  const night = 1 - smoothstep(...SKY_BRIDGE.nightOut, daylight), day = smoothstep(...SKY_BRIDGE.dayIn, daylight);
  return { night, day, gap: 1 - night - day };
}

function lift(colour: THREE.Color, side: 'sky' | 'ground', daylight: number, share: number): void {
  const from = SKY_BRIDGE.night[side], to = SKY_BRIDGE.day[side];
  colour.r += lerp(from[0], to[0], daylight) * share;
  colour.g += lerp(from[1], to[1], daylight) * share;
  colour.b += lerp(from[2], to[2], daylight) * share;
}

export function bridgeSky(fill: THREE.HemisphereLight, daylight: number): void {
  const { gap } = skyShares(daylight);
  if (gap <= 0) return;
  const share = gap / Math.max(SKY_BRIDGE.dimmest, fill.intensity);
  lift(fill.color, 'sky', daylight, share);
  lift(fill.groundColor, 'ground', daylight, share);
}
