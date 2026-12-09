import { clamp, lerp, smoothstep } from '../../sim/math.ts';

export const PURSUIT_AUDIO = {
  nearMetres: 26,
  farMetres: 240,
  distantFloor: 0.16,
  evadingScale: 0.45,
  baseHeatShare: 0.45,
  radioCooldownSeconds: 4.5,
  wantedVolume: 0.78,
  radioVolume: 0.62,
  escapedVolume: 0.82,
  copWreckedVolume: 0.8,
  copWreckedShake: 0.42,
  evadingThreshold: 0.05,
} as const;

export function pursuitIntensity(level: number, maxLevel: number, nearestChaserMetres: number, evading: boolean): number {
  if (level <= 0 || maxLevel <= 0) return 0;
  const heat = clamp(level / maxLevel, 0, 1);
  const heatFactor = PURSUIT_AUDIO.baseHeatShare + (1 - PURSUIT_AUDIO.baseHeatShare) * heat;
  const proximity = Number.isFinite(nearestChaserMetres)
    ? 1 - smoothstep(PURSUIT_AUDIO.nearMetres, PURSUIT_AUDIO.farMetres, nearestChaserMetres)
    : 0;
  const raw = heatFactor * lerp(PURSUIT_AUDIO.distantFloor, 1, proximity);
  return clamp(evading ? raw * PURSUIT_AUDIO.evadingScale : raw, 0, 1);
}
