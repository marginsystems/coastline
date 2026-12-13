import { isCareerTier, MP_SYNC, type RemoteLoadoutProfile } from '../net/mp-sync-codecs.ts';
import { tierForRank, type CareerRankInfo, type CareerTier } from '../sim/career-rep.ts';
import {
  findHeadlightTintCosmetic,
  findRimFinishCosmetic,
  findUnderglowCosmetic,
  findWindowTintCosmetic,
  type GarageCosmetics,
} from '../sim/garage-cosmetics.ts';

export type LocalCosmeticSnapshot = Pick<
  GarageCosmetics,
  'paint' | 'underglow' | 'rimFinish' | 'windowTint' | 'headlightTint'
>;

export type LocalRankSnapshot = Pick<CareerRankInfo, 'rank' | 'tier'>;

export interface RemoteUnderglowVisual {
  readonly hex: number;
  readonly active: boolean;
}

export interface RemoteRimTint {
  readonly hex: number;
  readonly metalness: number;
  readonly roughness: number;
}

export interface RemoteWindowTint {
  readonly hex: number;
  readonly opacity: number;
}

export interface RemoteHeadlightColor {
  readonly hex: number;
  readonly rgb: readonly [number, number, number];
  readonly off: boolean;
}

function clampRank(rank: number): number {
  if (!Number.isFinite(rank)) return MP_SYNC.minRank;
  return Math.min(MP_SYNC.maxRank, Math.max(MP_SYNC.minRank, Math.floor(rank)));
}

export function buildLocalRemoteLoadout(
  cosmetics: LocalCosmeticSnapshot,
  underglowActive: boolean,
  headlightsOff: boolean,
  careerRankInfo?: LocalRankSnapshot | null,
): RemoteLoadoutProfile {
  const careerRank = careerRankInfo ? clampRank(careerRankInfo.rank) : MP_SYNC.minRank;
  const careerTier = tierForRank(careerRank).tier;
  const underglow = cosmetics.underglow;
  return {
    paint: cosmetics.paint,
    underglow,
    underglowOn: Boolean(underglowActive) && underglow !== 'off',
    rimFinish: cosmetics.rimFinish,
    windowTint: cosmetics.windowTint,
    headlightTint: cosmetics.headlightTint,
    headlightsOff: Boolean(headlightsOff),
    careerRank,
    careerTier,
  };
}

export function formatRemoteRankBadge(rank: number, tier?: CareerTier): string {
  const safeRank = clampRank(rank);
  const resolvedTier: CareerTier = isCareerTier(tier) ? tier : tierForRank(safeRank).tier;
  return `R${safeRank} · ${resolvedTier.toUpperCase()}`;
}

export function computeRemoteUnderglowVisual(
  loadout: Pick<RemoteLoadoutProfile, 'underglow' | 'underglowOn'>,
): RemoteUnderglowVisual {
  const glow = findUnderglowCosmetic(loadout.underglow);
  return {
    hex: glow.colour,
    active: Boolean(loadout.underglowOn) && glow.id !== 'off',
  };
}

export function computeRemoteRimTint(
  loadout: Pick<RemoteLoadoutProfile, 'rimFinish'>,
): RemoteRimTint {
  const rim = findRimFinishCosmetic(loadout.rimFinish);
  return {
    hex: rim.colour,
    metalness: rim.metalness,
    roughness: rim.roughness,
  };
}

export function computeRemoteWindowTint(
  loadout: Pick<RemoteLoadoutProfile, 'windowTint'>,
): RemoteWindowTint {
  const tint = findWindowTintCosmetic(loadout.windowTint);
  return {
    hex: tint.colour,
    opacity: tint.opacity,
  };
}

export function computeRemoteHeadlightColor(
  loadout: Pick<RemoteLoadoutProfile, 'headlightTint' | 'headlightsOff'>,
): RemoteHeadlightColor {
  const lamp = findHeadlightTintCosmetic(loadout.headlightTint);
  return {
    hex: lamp.colour,
    rgb: lamp.rgb,
    off: Boolean(loadout.headlightsOff),
  };
}
