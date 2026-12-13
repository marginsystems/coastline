import type {
  DamageSourceTag,
  DeathRecapAttackerSummary,
  DeathRecapSummary,
  KillCamPhase,
  KillCamState,
} from '../../sim/death-recap.ts';

export const DEATH_RECAP_UI = {
  maxVisibleAttackers: 4,
  minDisplaySeconds: 0.1,
  minDistanceMetres: 1,
  widthPrecision: 1,
  longshotMetres: 45,
} as const;

export type DeathRecapMode = 'freeroam' | 'br';
export type DeathRecapAccentTone = 'crimson' | 'police' | 'storm' | 'hazard';

export interface DeathRecapAttackerRowView {
  readonly attackerKey: string;
  readonly name: string;
  readonly tag: string;
  readonly weapon: string;
  readonly detailLabel: string;
  readonly damageLabel: string;
  readonly sharePercent: number;
  readonly shareLabel: string;
  readonly totalWidthPct: string;
  readonly shieldWidthPct: string;
  readonly hpWidthPct: string;
  readonly lethal: boolean;
  readonly headshots: number;
  readonly source: DamageSourceTag;
}

export interface DeathRecapView {
  readonly visible: boolean;
  readonly phase: KillCamPhase;
  readonly letterboxActive: boolean;
  readonly accentTone: DeathRecapAccentTone;
  readonly kicker: string;
  readonly headline: string;
  readonly killerName: string;
  readonly killerBadge: string;
  readonly weaponTag: string;
  readonly headshotPill: string;
  readonly lethalHeadshot: boolean;
  readonly distanceTag: string;
  readonly totalDamageLabel: string;
  readonly hitSplitLabel: string;
  readonly killCamStatus: string;
  readonly respawnCta: string;
  readonly canManualRespawn: boolean;
  readonly attackers: readonly DeathRecapAttackerRowView[];
  readonly overflowCount: number;
  readonly overflowLabel: string;
}

const EMPTY_VIEW: DeathRecapView = {
  visible: false,
  phase: 'inactive',
  letterboxActive: false,
  accentTone: 'crimson',
  kicker: '',
  headline: '',
  killerName: '',
  killerBadge: '',
  weaponTag: '',
  headshotPill: '',
  lethalHeadshot: false,
  distanceTag: '',
  totalDamageLabel: '',
  hitSplitLabel: '',
  killCamStatus: '',
  respawnCta: '',
  canManualRespawn: false,
  attackers: [],
  overflowCount: 0,
  overflowLabel: '',
};

function cleanUpper(text: string | undefined): string {
  return text ? text.trim().toUpperCase() : '';
}

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function cleanWhole(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

function formatDistanceMetres(distanceMetres: number | null | undefined): string {
  if (distanceMetres === null || distanceMetres === undefined) return '';
  if (!Number.isFinite(distanceMetres) || distanceMetres < DEATH_RECAP_UI.minDistanceMetres) return '';
  return `${Math.round(distanceMetres)}m`;
}

function resolveAccentTone(source: DamageSourceTag): DeathRecapAccentTone {
  if (source === 'police') return 'police';
  if (source === 'storm') return 'storm';
  if (source === 'vehicle' || source === 'explosion' || source === 'hazard') return 'hazard';
  return 'crimson';
}

function formatHeadline(summary: DeathRecapSummary): { readonly kicker: string; readonly headline: string } {
  if (summary.killerSource === 'police') {
    return { kicker: 'LAPD INTERCEPT', headline: 'BUSTED' };
  }
  if (summary.killerSource === 'storm') {
    return { kicker: 'STORM ELIMINATION', headline: 'WASTED' };
  }
  if (
    summary.killerSource === 'vehicle'
    || summary.killerSource === 'explosion'
    || summary.killerSource === 'hazard'
  ) {
    return { kicker: 'FATAL IMPACT', headline: 'WASTED' };
  }
  const name = cleanUpper(summary.killerName) || 'RIVAL';
  return { kicker: 'ELIMINATED', headline: `ELIMINATED BY ${name}` };
}

function formatKillerBadge(summary: DeathRecapSummary): string {
  const role = cleanUpper(summary.killerRole);
  const rank = summary.killerRank !== undefined && Number.isFinite(summary.killerRank) && summary.killerRank >= 1
    ? Math.floor(summary.killerRank)
    : null;

  if (summary.killerSource === 'police') {
    return role.length > 0 ? `LAPD · ${role}` : 'LAPD';
  }
  if (summary.killerSource === 'player') {
    const parts = ['PVP'];
    if (rank !== null) parts.push(`RANK ${rank}`);
    if (role.length > 0) parts.push(role);
    return parts.join(' · ');
  }
  if (summary.killerSource === 'bot') {
    const parts: string[] = [];
    if (role.length > 0) parts.push(role);
    if (rank !== null) parts.push(`RANK ${rank}`);
    return parts.length > 0 ? parts.join(' · ') : 'RIVAL';
  }
  if (summary.killerSource === 'storm') return 'STORM ZONE';
  if (summary.killerSource === 'vehicle') return 'VEHICLE';
  if (summary.killerSource === 'explosion') return 'EXPLOSION';
  return 'HAZARD';
}

function formatKillCamStatus(phase: KillCamPhase, hasKillerPos: boolean): string {
  if (phase === 'freeze') return 'KILL CAM · FREEZE';
  if (phase === 'focus') return hasKillerPos ? 'TRACKING KILLER' : 'KILL CAM · PULLBACK';
  if (phase === 'settled') return hasKillerPos ? 'TRACKING KILLER' : 'KILL CAM · OVERVIEW';
  return '';
}

function formatHitSplit(summary: DeathRecapSummary): string {
  const totalHits = cleanWhole(summary.totalHits);
  const totalHeadshots = cleanWhole(summary.totalHeadshots);
  let totalShield = 0;
  let totalHp = 0;
  if (summary.totalShieldDamage !== undefined && summary.totalHpDamage !== undefined) {
    totalShield = Number.isFinite(summary.totalShieldDamage) && summary.totalShieldDamage > 0 ? summary.totalShieldDamage : 0;
    totalHp = Number.isFinite(summary.totalHpDamage) && summary.totalHpDamage > 0 ? summary.totalHpDamage : 0;
  } else {
    for (let i = 0; i < summary.attackers.length; i++) {
      const a = summary.attackers[i];
      if (!a) continue;
      totalShield += Number.isFinite(a.shieldDamage) && a.shieldDamage > 0 ? a.shieldDamage : 0;
      totalHp += Number.isFinite(a.hpDamage) && a.hpDamage > 0 ? a.hpDamage : 0;
    }
  }
  const parts: string[] = [`${totalHits} ${totalHits === 1 ? 'HIT' : 'HITS'}`];
  if (totalHeadshots > 0) {
    parts.push(`${totalHeadshots} ${totalHeadshots === 1 ? 'HEADSHOT' : 'HEADSHOTS'}`);
  }
  parts.push(`${Math.round(totalShield)} SH / ${Math.round(totalHp)} HP`);
  return parts.join(' · ');
}

function formatAttackerTag(attacker: DeathRecapAttackerSummary): string {
  if (attacker.lethal) return 'LETHAL';
  const role = cleanUpper(attacker.attackerRole);
  if (role.length > 0) return role;
  if (attacker.source === 'police') return 'LAPD';
  if (attacker.source === 'player') {
    if (attacker.attackerRank !== undefined && Number.isFinite(attacker.attackerRank) && attacker.attackerRank >= 1) {
      return `PVP · RANK ${Math.floor(attacker.attackerRank)}`;
    }
    return 'PVP';
  }
  if (attacker.source === 'storm') return 'STORM';
  if (attacker.source === 'vehicle') return 'VEHICLE';
  if (attacker.source === 'explosion') return 'BLAST';
  if (attacker.source === 'hazard') return 'HAZARD';
  return '';
}

function formatAttackerRow(attacker: DeathRecapAttackerSummary): DeathRecapAttackerRowView {
  const share = clamp01(attacker.share);
  const sharePercent = Math.round(share * 100);
  const totalPct = share * 100;
  const safeTotal = Number.isFinite(attacker.totalDamage) && attacker.totalDamage > 0 ? attacker.totalDamage : 0;
  const safeShield = Number.isFinite(attacker.shieldDamage) && attacker.shieldDamage > 0 ? attacker.shieldDamage : 0;
  const shieldRatio = safeTotal > 0 ? clamp01(safeShield / safeTotal) : 0;
  const hpRatio = safeTotal > 0 ? clamp01(1 - shieldRatio) : 0;

  const hits = cleanWhole(attacker.hits);
  const headshots = cleanWhole(attacker.headshots);
  const detailParts = [`${hits} ${hits === 1 ? 'HIT' : 'HITS'}`];
  if (headshots > 0) detailParts.push(`${headshots} HS`);
  const distText = formatDistanceMetres(attacker.distanceMetres);
  if (distText.length > 0) detailParts.push(distText);

  return {
    attackerKey: attacker.attackerKey,
    name: cleanUpper(attacker.attackerName) || 'UNKNOWN',
    tag: formatAttackerTag(attacker),
    weapon: cleanUpper(attacker.primaryWeapon) || 'WEAPON',
    detailLabel: detailParts.join(' · '),
    damageLabel: `${cleanWhole(attacker.totalDamage)} DMG`,
    sharePercent,
    shareLabel: `${sharePercent}%`,
    totalWidthPct: `${totalPct.toFixed(DEATH_RECAP_UI.widthPrecision)}%`,
    shieldWidthPct: `${(totalPct * shieldRatio).toFixed(DEATH_RECAP_UI.widthPrecision)}%`,
    hpWidthPct: `${(totalPct * hpRatio).toFixed(DEATH_RECAP_UI.widthPrecision)}%`,
    lethal: attacker.lethal,
    headshots,
    source: attacker.source,
  };
}

function formatRespawnCta(state: KillCamState, mode: DeathRecapMode): string {
  if (mode === 'br') return 'ELIMINATED · [R] SPECTATE / REDEPLOY';
  const remaining = Number.isFinite(state.respawnRemaining) && state.respawnRemaining > 0
    ? state.respawnRemaining
    : 0;
  if (remaining <= 0 && state.canManualRespawn) {
    return 'RESPAWN READY · [N] INSTANT RESPAWN';
  }
  const secs = Math.max(DEATH_RECAP_UI.minDisplaySeconds, remaining).toFixed(1);
  return state.canManualRespawn
    ? `RESPAWNING IN ${secs}s · [N] INSTANT RESPAWN`
    : `RESPAWNING IN ${secs}s`;
}

export function formatDeathRecapView(state: KillCamState, mode: DeathRecapMode): DeathRecapView {
  if (state.phase === 'inactive' || state.summary === null) return EMPTY_VIEW;

  const summary = state.summary;
  const { kicker, headline } = formatHeadline(summary);
  const visibleAttackers = summary.attackers
    .slice(0, DEATH_RECAP_UI.maxVisibleAttackers)
    .map(formatAttackerRow);
  const totalAttackers = Math.max(summary.attackers.length, summary.totalAttackerCount ?? summary.attackers.length);
  const overflowCount = Math.max(0, totalAttackers - DEATH_RECAP_UI.maxVisibleAttackers);

  return {
    visible: true,
    phase: state.phase,
    letterboxActive: state.phase === 'freeze' || state.phase === 'focus',
    accentTone: resolveAccentTone(summary.killerSource),
    kicker,
    headline,
    killerName: cleanUpper(summary.killerName) || 'UNKNOWN',
    killerBadge: formatKillerBadge(summary),
    weaponTag: cleanUpper(summary.lethalWeapon) || 'WEAPON',
    headshotPill: summary.lethalHeadshot ? 'HEADSHOT' : '',
    lethalHeadshot: summary.lethalHeadshot,
    distanceTag: formatDistanceMetres(summary.lethalDistanceMetres),
    totalDamageLabel: `${cleanWhole(summary.totalDamageTaken)} DMG`,
    hitSplitLabel: formatHitSplit(summary),
    killCamStatus: formatKillCamStatus(state.phase, summary.killerPos !== null),
    respawnCta: formatRespawnCta(state, mode),
    canManualRespawn: state.canManualRespawn,
    attackers: visibleAttackers,
    overflowCount,
    overflowLabel: overflowCount > 0 ? `+${overflowCount} MORE` : '',
  };
}

export function formatCombatFeedBadge(
  weapon: string,
  headshot: boolean,
  distanceMetres?: number,
  role?: string,
): string {
  const parts: string[] = [];
  const cleanRole = cleanUpper(role);
  if (cleanRole.length > 0) parts.push(cleanRole);
  const cleanWeapon = cleanUpper(weapon);
  if (cleanWeapon.length > 0) parts.push(cleanWeapon);
  if (headshot) parts.push('HEADSHOT');
  const distText = formatDistanceMetres(distanceMetres);
  if (distText.length > 0) parts.push(distText);
  return parts.join(' · ');
}
