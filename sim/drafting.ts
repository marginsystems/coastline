import { clamp } from './math.ts';

export const DRAFT = {
  minSpeed: 20,
  fullSpeed: 38,
  minSpeedShare: 0.25,
  minGap: 3.2,
  peakGap: 12,
  maxGap: 34,
  maxLateralOffset: 1.45,
  accelBonus: 0.18,
  topSpeedBonus: 4.5,
  boostGainPerSecond: 0.12,
  riseRate: 2.6,
  decayRate: 3.5,
} as const;

export interface DraftTarget {
  readonly distance: number;
  readonly lateral: number;
  readonly direction: 1 | -1;
  readonly flying?: boolean;
}

export function measureDraft(targets: readonly DraftTarget[], playerDistance: number, playerLateral: number, playerSpeed: number): number {
  if (playerSpeed < DRAFT.minSpeed) return 0;
  let strongest = 0;
  for (const target of targets) {
    if (target.flying || target.direction < 0) continue;
    const gap = target.distance - playerDistance;
    if (gap < DRAFT.minGap || gap > DRAFT.maxGap) continue;
    const across = Math.abs(target.lateral - playerLateral);
    if (across > DRAFT.maxLateralOffset) continue;
    const alongShare = gap < DRAFT.peakGap
      ? (gap - DRAFT.minGap) / (DRAFT.peakGap - DRAFT.minGap)
      : 1 - (gap - DRAFT.peakGap) / (DRAFT.maxGap - DRAFT.peakGap);
    const alignShare = 1 - across / DRAFT.maxLateralOffset;
    const speedShare = clamp((playerSpeed - DRAFT.minSpeed) / (DRAFT.fullSpeed - DRAFT.minSpeed), DRAFT.minSpeedShare, 1);
    strongest = Math.max(strongest, clamp(alongShare * alignShare * speedShare, 0, 1));
  }
  return strongest;
}
