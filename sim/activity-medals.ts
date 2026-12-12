import { DRIFT_ZONES } from './drift-zones.ts';
import { SPEED_TRAPS } from './speed-traps.ts';
import { SPRINT_COURSES } from './sprint.ts';

export type MedalTier = 'none' | 'bronze' | 'silver' | 'gold';

export const MEDAL_RULES = {
  storageKey: 'coastline:medals:v1',
  version: 1,
  sprintSilverMultiplier: 1.18,
  bronzeBonusCash: 120,
  silverBonusCash: 260,
  goldBonusCash: 500,
} as const;

const TIER_RANK: Readonly<Record<MedalTier, number>> = {
  none: 0,
  bronze: 1,
  silver: 2,
  gold: 3,
};

const TIER_BONUS: Readonly<Record<MedalTier, number>> = {
  none: 0,
  bronze: MEDAL_RULES.bronzeBonusCash,
  silver: MEDAL_RULES.silverBonusCash,
  gold: MEDAL_RULES.goldBonusCash,
};

const ORDERED_TIERS: readonly MedalTier[] = ['none', 'bronze', 'silver', 'gold'];

export type MedalRecords = Record<string, MedalTier>;

export interface MedalAwardResult {
  readonly records: MedalRecords;
  readonly upgraded: boolean;
  readonly previous: MedalTier;
  readonly next: MedalTier;
  readonly bonusCash: number;
}

export interface MedalSummary {
  readonly bronze: number;
  readonly silver: number;
  readonly gold: number;
  readonly earned: number;
  readonly total: number;
}

export function validMedalActivityIds(): readonly string[] {
  return [
    ...SPRINT_COURSES.map((c) => `sprint:${c.id}`),
    ...SPEED_TRAPS.map((t) => `trap-${t.id}`),
    ...DRIFT_ZONES.map((z) => `dz-${z.id}`),
  ];
}

export function sprintMedalFor(elapsedSeconds: number, parSeconds: number): MedalTier {
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0 || !Number.isFinite(parSeconds) || parSeconds <= 0) {
    return 'none';
  }
  if (elapsedSeconds <= parSeconds) return 'gold';
  if (elapsedSeconds <= parSeconds * MEDAL_RULES.sprintSilverMultiplier) return 'silver';
  return 'bronze';
}

export function starsToMedal(stars: number): MedalTier {
  if (stars >= 3) return 'gold';
  if (stars === 2) return 'silver';
  if (stars === 1) return 'bronze';
  return 'none';
}

export function medalLabel(tier: MedalTier): string {
  if (tier === 'gold') return 'GOLD';
  if (tier === 'silver') return 'SILVER';
  if (tier === 'bronze') return 'BRONZE';
  return '';
}

export function awardActivityMedal(
  records: Readonly<MedalRecords>,
  activityId: string,
  achieved: MedalTier,
): MedalAwardResult {
  const previous = records[activityId] ?? 'none';
  const prevRank = TIER_RANK[previous];
  const nextRank = TIER_RANK[achieved];
  if (nextRank <= prevRank) {
    return { records: { ...records }, upgraded: false, previous, next: previous, bonusCash: 0 };
  }
  let bonusCash = 0;
  for (let r = prevRank + 1; r <= nextRank; r++) {
    const tier = ORDERED_TIERS[r] ?? 'none';
    bonusCash += TIER_BONUS[tier];
  }
  const nextRecords: MedalRecords = { ...records, [activityId]: achieved };
  return { records: nextRecords, upgraded: true, previous, next: achieved, bonusCash };
}

export function countMedals(records: Readonly<MedalRecords>): MedalSummary {
  const known = validMedalActivityIds();
  let bronze = 0;
  let silver = 0;
  let gold = 0;
  for (const id of known) {
    const tier = records[id] ?? 'none';
    if (tier === 'gold') gold++;
    else if (tier === 'silver') silver++;
    else if (tier === 'bronze') bronze++;
  }
  return { bronze, silver, gold, earned: bronze + silver + gold, total: known.length };
}

function isMedalTier(value: unknown): value is MedalTier {
  return value === 'bronze' || value === 'silver' || value === 'gold';
}

export function parseMedalRecords(raw: string | null): MedalRecords {
  const out: MedalRecords = {};
  if (!raw) return out;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !('version' in parsed) || parsed.version !== MEDAL_RULES.version) return out;
    if (!('medals' in parsed) || !parsed.medals || typeof parsed.medals !== 'object') return out;
    const source = parsed.medals as Record<string, unknown>;
    for (const id of validMedalActivityIds()) {
      const value = source[id];
      if (isMedalTier(value)) out[id] = value;
    }
  } catch {
    return out;
  }
  return out;
}

export function serializeMedalRecords(records: Readonly<MedalRecords>): string {
  return JSON.stringify({ version: MEDAL_RULES.version, medals: records });
}
