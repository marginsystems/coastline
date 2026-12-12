export type CareerTier = 'rookie' | 'drifter' | 'enforcer' | 'apex' | 'legend';

export type AccoladeTier = 'none' | 'bronze' | 'silver' | 'gold';

export type AccoladeId =
  | 'sharpshooter'
  | 'bounty-hunter'
  | 'escape-artist'
  | 'drift-king'
  | 'apex-racer'
  | 'contractor'
  | 'longshot-ace'
  | 'high-roller';

export interface CareerTierDef {
  readonly tier: CareerTier;
  readonly title: string;
  readonly minRank: number;
  readonly maxRank: number;
}

export const CAREER_REP = {
  storageKey: 'coastline:career:v1',
  version: 1,
  maxRank: 25,
  baseRankRep: 200,
  rankStepRep: 120,
  rankCurveRep: 24,
  driftRepUnit: 1000,
  awards: {
    kill: 65,
    headshotBonus: 25,
    longshotBonus: 45,
    bounty: 140,
    escapePerStar: 55,
    copTakedown: 75,
    driftPer1k: 25,
    driftMaxPerBank: 180,
    sprintFinish: 120,
    sprintParBonus: 80,
    sprintPbBonus: 60,
    contractComplete: 130,
    medalBronze: 60,
    medalSilver: 110,
    medalGold: 180,
    launchControl: 15,
    perfectShift: 10,
  },
  accoladeBonus: {
    none: 0,
    bronze: 50,
    silver: 125,
    gold: 250,
  },
  tiers: [
    { tier: 'rookie', title: 'Coastal Rookie', minRank: 1, maxRank: 5 },
    { tier: 'drifter', title: 'Pacific Drifter', minRank: 6, maxRank: 10 },
    { tier: 'enforcer', title: 'Sunset Enforcer', minRank: 11, maxRank: 15 },
    { tier: 'apex', title: 'Malibu Apex', minRank: 16, maxRank: 20 },
    { tier: 'legend', title: 'Coastline Legend', minRank: 21, maxRank: 25 },
  ] as readonly CareerTierDef[],
} as const;

export interface CareerStats {
  kills: number;
  headshots: number;
  longestKillMetres: number;
  bounties: number;
  escapes: number;
  copTakedowns: number;
  driftPoints: number;
  sprints: number;
  contracts: number;
  cashEarned: number;
}

export interface CareerState {
  rep: number;
  stats: CareerStats;
  accolades: Record<AccoladeId, AccoladeTier>;
}

export interface CareerAccoladeDef {
  readonly id: AccoladeId;
  readonly name: string;
  readonly stat: keyof CareerStats;
  readonly metricLabel: string;
  readonly thresholds: readonly [number, number, number];
}

export interface CareerAccoladeView {
  readonly id: AccoladeId;
  readonly name: string;
  readonly metricLabel: string;
  readonly tier: AccoladeTier;
  readonly value: number;
  readonly nextTarget: number | null;
  readonly progress: number;
}

export interface AccoladeUnlock {
  readonly id: AccoladeId;
  readonly name: string;
  readonly previousTier: AccoladeTier;
  readonly tier: Exclude<AccoladeTier, 'none'>;
  readonly bonusRep: number;
}

export interface CareerRankInfo {
  readonly rank: number;
  readonly title: string;
  readonly tier: CareerTier;
  readonly rep: number;
  readonly currentRankRep: number;
  readonly nextRankRep: number;
  readonly progress: number;
  readonly maxRank: number;
}

export interface CareerAwardResult {
  readonly repGained: number;
  readonly bonusRep: number;
  readonly reason: string;
  readonly prevRank: number;
  readonly rankInfo: CareerRankInfo;
  readonly rankedUp: boolean;
  readonly unlockedAccolades: readonly AccoladeUnlock[];
}

export const CAREER_ACCOLADES: readonly CareerAccoladeDef[] = [
  { id: 'sharpshooter', name: 'Sharpshooter', stat: 'kills', metricLabel: 'KILLS', thresholds: [5, 25, 75] },
  { id: 'bounty-hunter', name: 'Bounty Hunter', stat: 'bounties', metricLabel: 'BOUNTIES', thresholds: [2, 10, 30] },
  { id: 'escape-artist', name: 'Escape Artist', stat: 'escapes', metricLabel: 'ESCAPES', thresholds: [2, 8, 25] },
  { id: 'drift-king', name: 'Drift King', stat: 'driftPoints', metricLabel: 'DRIFT PTS', thresholds: [10000, 50000, 200000] },
  { id: 'apex-racer', name: 'Apex Racer', stat: 'sprints', metricLabel: 'SPRINTS', thresholds: [1, 5, 15] },
  { id: 'contractor', name: 'Contractor', stat: 'contracts', metricLabel: 'CONTRACTS', thresholds: [2, 10, 30] },
  { id: 'longshot-ace', name: 'Longshot Ace', stat: 'longestKillMetres', metricLabel: 'm', thresholds: [50, 90, 140] },
  { id: 'high-roller', name: 'High Roller', stat: 'cashEarned', metricLabel: '$', thresholds: [2500, 15000, 75000] },
] as const;

const ACCOLADE_TIER_ORDER: readonly AccoladeTier[] = ['none', 'bronze', 'silver', 'gold'];

const ACCOLADE_TIER_RANK: Readonly<Record<AccoladeTier, number>> = {
  none: 0,
  bronze: 1,
  silver: 2,
  gold: 3,
};

const ADDITIVE_STAT_KEYS: readonly Exclude<keyof CareerStats, 'longestKillMetres'>[] = [
  'kills',
  'headshots',
  'bounties',
  'escapes',
  'copTakedowns',
  'driftPoints',
  'sprints',
  'contracts',
  'cashEarned',
];

const RANK_THRESHOLDS: readonly number[] = (() => {
  const table: number[] = [0];
  let cumulative = 0;
  for (let r = 1; r < CAREER_REP.maxRank; r++) {
    const step = r - 1;
    cumulative += CAREER_REP.baseRankRep + step * CAREER_REP.rankStepRep + step * step * CAREER_REP.rankCurveRep;
    table.push(cumulative);
  }
  return table;
})();

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function cleanPositiveInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

function cleanPositiveNumber(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
  return value;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function tierForRank(rank: number): CareerTierDef {
  const clamped = Number.isFinite(rank)
    ? Math.min(CAREER_REP.maxRank, Math.max(1, Math.floor(rank)))
    : 1;
  for (const entry of CAREER_REP.tiers) {
    if (clamped >= entry.minRank && clamped <= entry.maxRank) return entry;
  }
  const fallback = CAREER_REP.tiers[0];
  if (fallback) return fallback;
  return { tier: 'rookie', title: 'Coastal Rookie', minRank: 1, maxRank: 5 };
}

export function repForRank(rank: number): number {
  if (!Number.isFinite(rank) || rank <= 1) return 0;
  const clamped = Math.min(CAREER_REP.maxRank, Math.floor(rank));
  return RANK_THRESHOLDS[clamped - 1] ?? 0;
}

export function rankInfoForRep(rep: number): CareerRankInfo {
  const cleanRep = cleanPositiveInt(rep);
  let rank = 1;
  for (let r = CAREER_REP.maxRank; r >= 1; r--) {
    if (cleanRep >= repForRank(r)) {
      rank = r;
      break;
    }
  }
  const tierDef = tierForRank(rank);
  const currentRankRep = repForRank(rank);
  const atMax = rank >= CAREER_REP.maxRank;
  const nextRankRep = atMax ? currentRankRep : repForRank(rank + 1);
  const span = nextRankRep - currentRankRep;
  const progress = atMax ? 1 : span > 0 ? clamp01((cleanRep - currentRankRep) / span) : 1;
  return {
    rank,
    title: tierDef.title,
    tier: tierDef.tier,
    rep: cleanRep,
    currentRankRep,
    nextRankRep,
    progress,
    maxRank: CAREER_REP.maxRank,
  };
}

export function accoladeTierForValue(
  value: number,
  thresholds: readonly [number, number, number],
): AccoladeTier {
  const clean = Number.isFinite(value) && value > 0 ? value : 0;
  if (clean >= thresholds[2]) return 'gold';
  if (clean >= thresholds[1]) return 'silver';
  if (clean >= thresholds[0]) return 'bronze';
  return 'none';
}

export function driftBankRep(driftPoints: number): number {
  const clean = cleanPositiveInt(driftPoints);
  const chunks = Math.floor(clean / CAREER_REP.driftRepUnit);
  return Math.min(CAREER_REP.awards.driftMaxPerBank, chunks * CAREER_REP.awards.driftPer1k);
}

function emptyAccolades(): Record<AccoladeId, AccoladeTier> {
  return {
    sharpshooter: 'none',
    'bounty-hunter': 'none',
    'escape-artist': 'none',
    'drift-king': 'none',
    'apex-racer': 'none',
    contractor: 'none',
    'longshot-ace': 'none',
    'high-roller': 'none',
  };
}

function emptyStats(): CareerStats {
  return {
    kills: 0,
    headshots: 0,
    longestKillMetres: 0,
    bounties: 0,
    escapes: 0,
    copTakedowns: 0,
    driftPoints: 0,
    sprints: 0,
    contracts: 0,
    cashEarned: 0,
  };
}

export function createCareerState(): CareerState {
  return {
    rep: 0,
    stats: emptyStats(),
    accolades: emptyAccolades(),
  };
}

export function parseCareerState(raw: string | null): CareerState {
  const fresh = createCareerState();
  if (!raw) return fresh;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) return fresh;
    if ('version' in parsed && parsed['version'] !== CAREER_REP.version) return fresh;

    fresh.rep = cleanPositiveInt(parsed['rep']);

    const rawStats = parsed['stats'];
    if (isPlainObject(rawStats)) {
      for (const key of ADDITIVE_STAT_KEYS) {
        fresh.stats[key] = cleanPositiveInt(rawStats[key]);
      }
      fresh.stats.longestKillMetres = cleanPositiveNumber(rawStats['longestKillMetres']);
    }

    for (const def of CAREER_ACCOLADES) {
      fresh.accolades[def.id] = accoladeTierForValue(fresh.stats[def.stat], def.thresholds);
    }
    return fresh;
  } catch {
    return createCareerState();
  }
}

export function serializeCareerState(state: CareerState): string {
  return JSON.stringify({
    version: CAREER_REP.version,
    rep: cleanPositiveInt(state.rep),
    stats: {
      kills: cleanPositiveInt(state.stats.kills),
      headshots: cleanPositiveInt(state.stats.headshots),
      longestKillMetres: cleanPositiveNumber(state.stats.longestKillMetres),
      bounties: cleanPositiveInt(state.stats.bounties),
      escapes: cleanPositiveInt(state.stats.escapes),
      copTakedowns: cleanPositiveInt(state.stats.copTakedowns),
      driftPoints: cleanPositiveInt(state.stats.driftPoints),
      sprints: cleanPositiveInt(state.stats.sprints),
      contracts: cleanPositiveInt(state.stats.contracts),
      cashEarned: cleanPositiveInt(state.stats.cashEarned),
    },
    accolades: { ...state.accolades },
  });
}

function bonusRepBetween(previous: AccoladeTier, next: AccoladeTier): number {
  const prevRank = ACCOLADE_TIER_RANK[previous];
  const nextRank = ACCOLADE_TIER_RANK[next];
  let total = 0;
  for (let r = prevRank + 1; r <= nextRank; r++) {
    const tier = ACCOLADE_TIER_ORDER[r] ?? 'none';
    total += CAREER_REP.accoladeBonus[tier];
  }
  return total;
}

export function awardCareerRep(
  state: CareerState,
  repDelta: number,
  reason: string,
  statsDelta?: Partial<CareerStats>,
): CareerAwardResult {
  const prevRank = rankInfoForRep(state.rep).rank;
  const baseRep = cleanPositiveInt(repDelta);

  if (statsDelta) {
    for (const key of ADDITIVE_STAT_KEYS) {
      const delta = cleanPositiveInt(statsDelta[key]);
      if (delta > 0) state.stats[key] += delta;
    }
    const shotDist = cleanPositiveNumber(statsDelta.longestKillMetres);
    if (shotDist > 0) {
      state.stats.longestKillMetres = Math.max(state.stats.longestKillMetres, shotDist);
    }
  }

  let bonusRep = 0;
  const unlockedAccolades: AccoladeUnlock[] = [];
  for (const def of CAREER_ACCOLADES) {
    const previousTier = state.accolades[def.id];
    const earnedTier = accoladeTierForValue(state.stats[def.stat], def.thresholds);
    if (ACCOLADE_TIER_RANK[earnedTier] > ACCOLADE_TIER_RANK[previousTier] && earnedTier !== 'none') {
      const tierBonus = bonusRepBetween(previousTier, earnedTier);
      state.accolades[def.id] = earnedTier;
      bonusRep += tierBonus;
      unlockedAccolades.push({
        id: def.id,
        name: def.name,
        previousTier,
        tier: earnedTier,
        bonusRep: tierBonus,
      });
    }
  }

  const repGained = baseRep + bonusRep;
  state.rep = cleanPositiveInt(state.rep) + repGained;
  const rankInfo = rankInfoForRep(state.rep);
  return {
    repGained,
    bonusRep,
    reason,
    prevRank,
    rankInfo,
    rankedUp: rankInfo.rank > prevRank,
    unlockedAccolades,
  };
}

export function listCareerAccolades(state: CareerState): readonly CareerAccoladeView[] {
  return CAREER_ACCOLADES.map((def) => {
    const value = state.stats[def.stat];
    const derivedTier = accoladeTierForValue(value, def.thresholds);
    const storedTier = state.accolades[def.id];
    const tier = ACCOLADE_TIER_RANK[derivedTier] >= ACCOLADE_TIER_RANK[storedTier] ? derivedTier : storedTier;
    const nextTarget =
      tier === 'none'
        ? def.thresholds[0]
        : tier === 'bronze'
          ? def.thresholds[1]
          : tier === 'silver'
            ? def.thresholds[2]
            : null;
    const progress = nextTarget === null ? 1 : nextTarget > 0 ? clamp01(value / nextTarget) : 1;
    return {
      id: def.id,
      name: def.name,
      metricLabel: def.metricLabel,
      tier,
      value,
      nextTarget,
      progress,
    };
  });
}
