import { lerp, smoothstep } from '../../sim/math.ts';

export const HEADLIGHT_DAY = {
  fadeFrom: 0.15,
  fadeTo: 0.7,
  beamShare: 0.24,
  glareShare: 0.76,
} as const;

export function headlightShare(day: number, dayShare: number): number {
  return lerp(1, dayShare, smoothstep(HEADLIGHT_DAY.fadeFrom, HEADLIGHT_DAY.fadeTo, day));
}
