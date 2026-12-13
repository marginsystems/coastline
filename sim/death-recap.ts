import { M } from './dmath.ts';
import { clamp, lerp, smoothstep } from './math.ts';
import type { Vec3 } from './vec.ts';

export const DEATH_RECAP = {
  windowSeconds: 8,
  maxEntries: 6,
  maxHitLog: 12,
  overflowBucketHz: 10,
  freezeSeconds: 0.45,
  panSeconds: 1.35,
  minHoldSeconds: 1.0,
  cameraFocusHeight: 1.35,
  cameraDistance: 5.4,
  cameraHeightOffset: 2.1,
  cameraFov: 44,
  freezeTimeScale: 0.14,
  baseFov: 64,
  settledTimeScale: 1,
  freezeFocusLead: 0.18,
  timeScaleRampEnd: 0.55,
  killerTrackRate: 9,
  minKillerDistance: 0.35,
  victimFocusHeight: 0.9,
  startDistanceScale: 0.72,
  startHeightScale: 0.85,
  fallbackDistance: 6.4,
  fallbackHeightOffset: 2.8,
  orbitAngularSpeed: 0.22,
  orbitMaxAngle: 0.42,
  eps: 1e-4,
} as const;

export type DamageSourceTag = 'player' | 'bot' | 'police' | 'vehicle' | 'explosion' | 'storm' | 'hazard';

export interface IncomingHitSample {
  readonly attackerId: number;
  readonly attackerKey: string;
  readonly attackerName: string;
  readonly attackerRole?: string;
  readonly attackerRank?: number;
  readonly source: DamageSourceTag;
  readonly weapon: string;
  readonly damage: number;
  readonly shieldDamage: number;
  readonly hpDamage: number;
  readonly headshot: boolean;
  readonly distanceMetres?: number;
  readonly fromX?: number;
  readonly fromY?: number;
  readonly fromZ?: number;
  readonly time: number;
}

export interface DeathRecapAttackerSummary {
  readonly attackerKey: string;
  readonly attackerName: string;
  readonly attackerRole?: string;
  readonly attackerRank?: number;
  readonly source: DamageSourceTag;
  readonly primaryWeapon: string;
  readonly totalDamage: number;
  readonly shieldDamage: number;
  readonly hpDamage: number;
  readonly hits: number;
  readonly headshots: number;
  readonly distanceMetres: number | null;
  readonly lethal: boolean;
  readonly share: number;
  readonly lastFromX: number | null;
  readonly lastFromY: number | null;
  readonly lastFromZ: number | null;
}

export interface DeathRecapSummary {
  readonly killerKey: string;
  readonly killerName: string;
  readonly killerRole?: string;
  readonly killerRank?: number;
  readonly killerSource: DamageSourceTag;
  readonly lethalWeapon: string;
  readonly lethalHeadshot: boolean;
  readonly lethalDistanceMetres: number | null;
  readonly totalDamageTaken: number;
  readonly totalShieldDamage?: number;
  readonly totalHpDamage?: number;
  readonly totalHits: number;
  readonly totalHeadshots: number;
  readonly totalAttackerCount?: number;
  readonly attackers: readonly DeathRecapAttackerSummary[];
  readonly killerPos: Vec3 | null;
  readonly victimPos: Vec3;
  readonly capturedAt: number;
}

export type KillCamPhase = 'inactive' | 'freeze' | 'focus' | 'settled';

export interface KillCamState {
  phase: KillCamPhase;
  elapsed: number;
  timeScale: number;
  focusBlend: number;
  zoomFov: number;
  respawnRemaining: number;
  canManualRespawn: boolean;
  summary: DeathRecapSummary | null;
}

export interface KillAttribution {
  readonly killerId?: number;
  readonly killerKey?: string;
  readonly killerName?: string;
  readonly killerRole?: string;
  readonly killerRank?: number;
  readonly source: DamageSourceTag;
  readonly weapon?: string;
  readonly damage?: number;
  readonly shieldDamage?: number;
  readonly hpDamage?: number;
  readonly headshot?: boolean;
  readonly distanceMetres?: number;
  readonly killerPos?: Vec3 | null;
}

export interface KillCamPose {
  readonly active: boolean;
  readonly phase: KillCamPhase;
  readonly eye: Vec3;
  readonly target: Vec3;
  readonly fov: number;
  readonly timeScale: number;
  readonly focusBlend: number;
  readonly trackingKiller: boolean;
}

export interface OverflowHitBucket {
  readonly time: number;
  readonly weapon: string;
  damage: number;
  shieldDamage: number;
  hpDamage: number;
  hits: number;
  headshots: number;
}

export interface DamageLedgerEntry {
  attackerId: number;
  attackerKey: string;
  attackerName: string;
  attackerRole?: string;
  attackerRank?: number;
  source: DamageSourceTag;
  weaponDamage: Record<string, number>;
  primaryWeapon: string;
  totalDamage: number;
  shieldDamage: number;
  hpDamage: number;
  hits: number;
  headshots: number;
  overflowLog: OverflowHitBucket[];
  distanceMetres: number | null;
  lastFromX: number | null;
  lastFromY: number | null;
  lastFromZ: number | null;
  lastTime: number;
}

export interface DamageLedger {
  entries: DamageLedgerEntry[];
  hitLog: IncomingHitSample[];
  lastUpdatedAt: number;
}

const DEFAULT_NAMES: Readonly<Record<DamageSourceTag, string>> = {
  player: 'Rival',
  bot: 'Rival',
  police: 'LAPD',
  vehicle: 'Vehicle',
  explosion: 'Explosion',
  storm: 'The Storm',
  hazard: 'Hazard',
};

const DEFAULT_WEAPONS: Readonly<Record<DamageSourceTag, string>> = {
  player: 'Weapon',
  bot: 'Weapon',
  police: 'Service Weapon',
  vehicle: 'Vehicle Impact',
  explosion: 'Explosion',
  storm: 'Storm',
  hazard: 'Hazard',
};

const cleanNonNeg = (v: number | undefined): number => (v !== undefined && Number.isFinite(v) && v > 0 ? v : 0);
const cleanOptNonNeg = (v: number | undefined): number | undefined => (v !== undefined && Number.isFinite(v) && v >= 0 ? v : undefined);
const cleanOptRank = (v: number | undefined): number | undefined => (v !== undefined && Number.isFinite(v) && v >= 1 ? Math.floor(v) : undefined);
const cleanText = (v: string | undefined): string => (v !== undefined ? v.trim() : '');
const isFiniteVec3 = (p: Vec3 | null | undefined): p is Vec3 =>
  p !== null && p !== undefined && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
const sanitizeVec3 = (p: Vec3 | null | undefined): Vec3 =>
  p ? { x: Number.isFinite(p.x) ? p.x : 0, y: Number.isFinite(p.y) ? p.y : 0, z: Number.isFinite(p.z) ? p.z : 0 } : { x: 0, y: 0, z: 0 };
const dist3 = (a: Vec3, b: Vec3): number => M.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function normalizeDamageSplit(rawDmg: number | undefined, rawSh: number | undefined, rawHp: number | undefined) {
  const dmg = cleanNonNeg(rawDmg), sh = cleanNonNeg(rawSh), hp = cleanNonNeg(rawHp);
  const sum = sh + hp;
  if (sum <= 0) return { damage: dmg, shieldDamage: 0, hpDamage: dmg };
  if (dmg > sum) return { damage: dmg, shieldDamage: sh, hpDamage: hp + (dmg - sum) };
  return { damage: sum, shieldDamage: sh, hpDamage: hp };
}

function resolveKey(source: DamageSourceTag, key: string | undefined, id: number | undefined): string {
  const trimmed = cleanText(key);
  if (trimmed.length > 0) return trimmed;
  if (id !== undefined && Number.isFinite(id)) return `${source}-${Math.trunc(id)}`;
  return `source-${source}`;
}

const resolveName = (source: DamageSourceTag, name: string | undefined): string => cleanText(name) || DEFAULT_NAMES[source];
const resolveWeapon = (source: DamageSourceTag, weapon: string | undefined): string => cleanText(weapon) || DEFAULT_WEAPONS[source];

function pickPrimaryWeapon(weaponDamage: Record<string, number>, fallback: string): string {
  let best = fallback, bestDmg = -1;
  for (const weapon of Object.keys(weaponDamage)) {
    const dmg = weaponDamage[weapon] ?? 0;
    if (dmg > bestDmg) { bestDmg = dmg; best = weapon; }
  }
  return bestDmg > 0 ? best : fallback;
}

function findEntry(entries: readonly DamageLedgerEntry[], key: string): DamageLedgerEntry | undefined {
  for (let i = 0; i < entries.length; i++) {
    if (entries[i]?.attackerKey === key) return entries[i];
  }
  return undefined;
}

function evictLowestEntry(ledger: DamageLedger): void {
  if (ledger.entries.length < DEATH_RECAP.maxEntries) return;
  let dropIdx = 0, dropDmg = Number.POSITIVE_INFINITY, dropTime = Number.POSITIVE_INFINITY;
  for (let i = 0; i < ledger.entries.length; i++) {
    const e = ledger.entries[i];
    if (!e) continue;
    if (e.totalDamage < dropDmg || (e.totalDamage === dropDmg && e.lastTime < dropTime)) {
      dropDmg = e.totalDamage; dropTime = e.lastTime; dropIdx = i;
    }
  }
  const removed = ledger.entries[dropIdx];
  ledger.entries.splice(dropIdx, 1);
  if (removed) ledger.hitLog = ledger.hitLog.filter((h) => h.attackerKey !== removed.attackerKey);
}

function deductRecord(
  entry: DamageLedgerEntry,
  weapon: string,
  damage: number,
  shieldDamage: number,
  hpDamage: number,
  hits: number,
  headshots: number,
): void {
  entry.totalDamage = Math.max(0, entry.totalDamage - damage);
  entry.shieldDamage = Math.max(0, entry.shieldDamage - shieldDamage);
  entry.hpDamage = Math.max(0, entry.hpDamage - hpDamage);
  entry.hits = Math.max(0, entry.hits - hits);
  entry.headshots = Math.max(0, entry.headshots - headshots);
  const nextDmg = Math.max(0, (entry.weaponDamage[weapon] ?? 0) - damage);
  if (nextDmg <= DEATH_RECAP.eps) delete entry.weaponDamage[weapon];
  else entry.weaponDamage[weapon] = nextDmg;
  entry.primaryWeapon = pickPrimaryWeapon(entry.weaponDamage, entry.primaryWeapon);
}

function deductHit(entry: DamageLedgerEntry, hit: IncomingHitSample): void {
  deductRecord(entry, hit.weapon, hit.damage, hit.shieldDamage, hit.hpDamage, 1, hit.headshot ? 1 : 0);
}

function dropExpiredOverflow(entry: DamageLedgerEntry, cutoff: number): void {
  if (entry.overflowLog.length === 0) return;
  const kept: OverflowHitBucket[] = [];
  for (let i = 0; i < entry.overflowLog.length; i++) {
    const rec = entry.overflowLog[i];
    if (!rec) continue;
    if (rec.time < cutoff) {
      deductRecord(entry, rec.weapon, rec.damage, rec.shieldDamage, rec.hpDamage, rec.hits, rec.headshots);
    } else {
      kept.push(rec);
    }
  }
  entry.overflowLog = kept;
}

export function createDamageLedger(): DamageLedger {
  return { entries: [], hitLog: [], lastUpdatedAt: 0 };
}

export function clearDamageLedger(ledger: DamageLedger): void {
  ledger.entries.length = 0;
  ledger.hitLog.length = 0;
  ledger.lastUpdatedAt = 0;
}

export function pruneDamageLedger(ledger: DamageLedger, nowSeconds: number): void {
  if (!Number.isFinite(nowSeconds)) return;
  if (nowSeconds > ledger.lastUpdatedAt) ledger.lastUpdatedAt = nowSeconds;
  const cutoff = nowSeconds - DEATH_RECAP.windowSeconds;

  const keptHits: IncomingHitSample[] = [];
  for (let i = 0; i < ledger.hitLog.length; i++) {
    const hit = ledger.hitLog[i];
    if (!hit) continue;
    if (hit.time < cutoff) {
      const entry = findEntry(ledger.entries, hit.attackerKey);
      if (entry) deductHit(entry, hit);
    } else {
      keptHits.push(hit);
    }
  }
  ledger.hitLog = keptHits;

  const keptEntries: DamageLedgerEntry[] = [];
  for (let i = 0; i < ledger.entries.length; i++) {
    const entry = ledger.entries[i];
    if (!entry) continue;
    dropExpiredOverflow(entry, cutoff);
    if (entry.lastTime >= cutoff && entry.hits > 0 && entry.totalDamage > DEATH_RECAP.eps) keptEntries.push(entry);
  }
  ledger.entries = keptEntries;
}

export function recordIncomingDamage(ledger: DamageLedger, sample: IncomingHitSample): boolean {
  const split = normalizeDamageSplit(sample.damage, sample.shieldDamage, sample.hpDamage);
  if (split.damage <= 0) return false;

  const sampleTime = Number.isFinite(sample.time) ? sample.time : ledger.lastUpdatedAt;
  const isEmpty = ledger.entries.length === 0 && ledger.hitLog.length === 0;
  const now = isEmpty ? sampleTime : Math.max(ledger.lastUpdatedAt, sampleTime);
  if (!isEmpty && sampleTime < now - DEATH_RECAP.windowSeconds) return false;

  pruneDamageLedger(ledger, now);

  const attackerId = Number.isFinite(sample.attackerId) ? Math.trunc(sample.attackerId) : -1;
  const attackerKey = resolveKey(sample.source, sample.attackerKey, attackerId >= 0 ? attackerId : undefined);
  const attackerName = resolveName(sample.source, sample.attackerName);
  const roleText = cleanText(sample.attackerRole);
  const attackerRole = roleText.length > 0 ? roleText : undefined;
  const attackerRank = cleanOptRank(sample.attackerRank);
  const weapon = resolveWeapon(sample.source, sample.weapon);
  const distanceMetres = cleanOptNonNeg(sample.distanceMetres);
  const hasFrom = sample.fromX !== undefined && sample.fromY !== undefined && sample.fromZ !== undefined
    && Number.isFinite(sample.fromX) && Number.isFinite(sample.fromY) && Number.isFinite(sample.fromZ);

  const cleanSample: IncomingHitSample = {
    attackerId, attackerKey, attackerName, attackerRole, attackerRank,
    source: sample.source, weapon,
    damage: split.damage, shieldDamage: split.shieldDamage, hpDamage: split.hpDamage,
    headshot: Boolean(sample.headshot), distanceMetres,
    fromX: hasFrom ? sample.fromX : undefined,
    fromY: hasFrom ? sample.fromY : undefined,
    fromZ: hasFrom ? sample.fromZ : undefined,
    time: sampleTime,
  };

  const existing = findEntry(ledger.entries, attackerKey);
  if (!existing) {
    evictLowestEntry(ledger);
    ledger.entries.push({
      attackerId, attackerKey, attackerName, attackerRole, attackerRank,
      source: sample.source, weaponDamage: { [weapon]: split.damage }, primaryWeapon: weapon,
      totalDamage: split.damage, shieldDamage: split.shieldDamage, hpDamage: split.hpDamage,
      hits: 1, headshots: cleanSample.headshot ? 1 : 0,
      overflowLog: [],
      distanceMetres: distanceMetres ?? null,
      lastFromX: hasFrom && sample.fromX !== undefined ? sample.fromX : null,
      lastFromY: hasFrom && sample.fromY !== undefined ? sample.fromY : null,
      lastFromZ: hasFrom && sample.fromZ !== undefined ? sample.fromZ : null,
      lastTime: sampleTime,
    });
  } else {
    existing.attackerName = attackerName;
    if (attackerRole !== undefined) existing.attackerRole = attackerRole;
    if (attackerRank !== undefined) existing.attackerRank = attackerRank;
    existing.source = sample.source;
    existing.weaponDamage[weapon] = (existing.weaponDamage[weapon] ?? 0) + split.damage;
    existing.primaryWeapon = pickPrimaryWeapon(existing.weaponDamage, weapon);
    existing.totalDamage += split.damage;
    existing.shieldDamage += split.shieldDamage;
    existing.hpDamage += split.hpDamage;
    existing.hits += 1;
    if (cleanSample.headshot) existing.headshots += 1;
    if (distanceMetres !== undefined) existing.distanceMetres = distanceMetres;
    if (hasFrom && sample.fromX !== undefined && sample.fromY !== undefined && sample.fromZ !== undefined) {
      existing.lastFromX = sample.fromX; existing.lastFromY = sample.fromY; existing.lastFromZ = sample.fromZ;
    }
    if (sampleTime > existing.lastTime) existing.lastTime = sampleTime;
  }

  if (ledger.hitLog.length >= DEATH_RECAP.maxHitLog) {
    const evicted = ledger.hitLog.shift();
    if (evicted) {
      const target = findEntry(ledger.entries, evicted.attackerKey);
      if (target) {
        const bucketTime = Math.round(evicted.time * DEATH_RECAP.overflowBucketHz) / DEATH_RECAP.overflowBucketHz;
        const existingBucket = target.overflowLog.find((b) => b.time === bucketTime && b.weapon === evicted.weapon);
        if (existingBucket) {
          existingBucket.damage += evicted.damage;
          existingBucket.shieldDamage += evicted.shieldDamage;
          existingBucket.hpDamage += evicted.hpDamage;
          existingBucket.hits += 1;
          if (evicted.headshot) existingBucket.headshots += 1;
        } else {
          target.overflowLog.push({
            time: bucketTime,
            weapon: evicted.weapon,
            damage: evicted.damage,
            shieldDamage: evicted.shieldDamage,
            hpDamage: evicted.hpDamage,
            hits: 1,
            headshots: evicted.headshot ? 1 : 0,
          });
        }
      }
    }
  }
  ledger.hitLog.push(cleanSample);
  ledger.lastUpdatedAt = now;
  return true;
}

interface CandidateAttacker extends Omit<DeathRecapAttackerSummary, 'share'> {
  readonly lastTime: number;
}

function snapshotActiveEntries(ledger: DamageLedger, cutoff: number): DamageLedgerEntry[] {
  const clones = new Map<string, DamageLedgerEntry>();
  for (let i = 0; i < ledger.entries.length; i++) {
    const src = ledger.entries[i];
    if (!src || src.lastTime < cutoff) continue;
    const copy: DamageLedgerEntry = {
      ...src,
      weaponDamage: { ...src.weaponDamage },
      overflowLog: src.overflowLog.map((b) => ({ ...b })),
    };
    dropExpiredOverflow(copy, cutoff);
    clones.set(copy.attackerKey, copy);
  }
  for (let i = 0; i < ledger.hitLog.length; i++) {
    const hit = ledger.hitLog[i];
    if (!hit || hit.time >= cutoff) continue;
    const entry = clones.get(hit.attackerKey);
    if (entry) deductHit(entry, hit);
  }
  const valid: DamageLedgerEntry[] = [];
  for (const entry of clones.values()) {
    if (entry.hits > 0 && entry.totalDamage > DEATH_RECAP.eps) valid.push(entry);
  }
  return valid;
}

export function buildDeathRecap(
  ledger: DamageLedger,
  killInfo: KillAttribution,
  victimPos: Vec3,
  nowSeconds: number,
): DeathRecapSummary {
  const safeNow = Number.isFinite(nowSeconds) ? nowSeconds : ledger.lastUpdatedAt;
  const safeVictim = sanitizeVec3(victimPos);
  const cutoff = safeNow - DEATH_RECAP.windowSeconds;
  const activeEntries = snapshotActiveEntries(ledger, cutoff);

  const hasExplicitKey = cleanText(killInfo.killerKey).length > 0;
  const killId = killInfo.killerId !== undefined && Number.isFinite(killInfo.killerId) ? Math.trunc(killInfo.killerId) : undefined;
  let killerKey = resolveKey(killInfo.source, killInfo.killerKey, killId);
  if (!hasExplicitKey && killId !== undefined) {
    const byId = activeEntries.find((e) => e.attackerId === killId && e.source === killInfo.source);
    if (byId) killerKey = byId.attackerKey;
  }

  const killRoleText = cleanText(killInfo.killerRole);
  const killRole = killRoleText.length > 0 ? killRoleText : undefined;
  const killRank = cleanOptRank(killInfo.killerRank);
  const explicitPos = isFiniteVec3(killInfo.killerPos) ? { x: killInfo.killerPos.x, y: killInfo.killerPos.y, z: killInfo.killerPos.z } : null;
  const explicitDist = cleanOptNonNeg(killInfo.distanceMetres);
  const explicitWeapon = cleanText(killInfo.weapon);

  const candidates: CandidateAttacker[] = [];
  let matched: CandidateAttacker | null = null;

  for (let i = 0; i < activeEntries.length; i++) {
    const e = activeEntries[i];
    if (!e) continue;
    const isLethal = e.attackerKey === killerKey;
    const entryPos = e.lastFromX !== null && e.lastFromY !== null && e.lastFromZ !== null
      ? { x: e.lastFromX, y: e.lastFromY, z: e.lastFromZ }
      : null;
    const pos = isLethal && explicitPos ? explicitPos : entryPos;
    const dist = isLethal && explicitDist !== undefined
      ? explicitDist
      : e.distanceMetres !== null ? e.distanceMetres : pos ? dist3(pos, safeVictim) : null;

    const item: CandidateAttacker = {
      attackerKey: e.attackerKey,
      attackerName: isLethal && cleanText(killInfo.killerName).length > 0 ? cleanText(killInfo.killerName) : e.attackerName,
      attackerRole: isLethal ? (killRole ?? e.attackerRole) : e.attackerRole,
      attackerRank: isLethal ? (killRank ?? e.attackerRank) : e.attackerRank,
      source: isLethal ? killInfo.source : e.source,
      primaryWeapon: isLethal && explicitWeapon.length > 0 ? explicitWeapon : e.primaryWeapon,
      totalDamage: e.totalDamage, shieldDamage: e.shieldDamage, hpDamage: e.hpDamage,
      hits: e.hits, headshots: e.headshots, distanceMetres: dist, lethal: isLethal,
      lastFromX: pos ? pos.x : e.lastFromX, lastFromY: pos ? pos.y : e.lastFromY, lastFromZ: pos ? pos.z : e.lastFromZ,
      lastTime: isLethal ? Math.max(e.lastTime, safeNow) : e.lastTime,
    };
    if (isLethal) matched = item;
    candidates.push(item);
  }

  if (!matched) {
    const split = normalizeDamageSplit(killInfo.damage, killInfo.shieldDamage, killInfo.hpDamage);
    const dist = explicitDist !== undefined ? explicitDist : explicitPos ? dist3(explicitPos, safeVictim) : null;
    matched = {
      attackerKey: killerKey,
      attackerName: resolveName(killInfo.source, killInfo.killerName),
      attackerRole: killRole, attackerRank: killRank, source: killInfo.source,
      primaryWeapon: resolveWeapon(killInfo.source, killInfo.weapon),
      totalDamage: split.damage, shieldDamage: split.shieldDamage, hpDamage: split.hpDamage,
      hits: 1, headshots: killInfo.headshot ? 1 : 0, distanceMetres: dist, lethal: true,
      lastFromX: explicitPos ? explicitPos.x : null,
      lastFromY: explicitPos ? explicitPos.y : null,
      lastFromZ: explicitPos ? explicitPos.z : null,
      lastTime: safeNow,
    };
    candidates.push(matched);
  }

  candidates.sort((a, b) => {
    if (a.lethal !== b.lethal) return a.lethal ? -1 : 1;
    if (b.totalDamage !== a.totalDamage) return b.totalDamage - a.totalDamage;
    if (b.hits !== a.hits) return b.hits - a.hits;
    if (b.lastTime !== a.lastTime) return b.lastTime - a.lastTime;
    return a.attackerKey < b.attackerKey ? -1 : a.attackerKey > b.attackerKey ? 1 : 0;
  });

  const bounded = candidates.slice(0, DEATH_RECAP.maxEntries);
  let totalDamageTaken = 0, totalShieldDamage = 0, totalHpDamage = 0, totalHits = 0, totalHeadshots = 0;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (!c) continue;
    totalDamageTaken += c.totalDamage;
    totalShieldDamage += c.shieldDamage;
    totalHpDamage += c.hpDamage;
    totalHits += c.hits;
    totalHeadshots += c.headshots;
  }

  const attackers: DeathRecapAttackerSummary[] = bounded.map((c) => ({
    attackerKey: c.attackerKey, attackerName: c.attackerName,
    attackerRole: c.attackerRole, attackerRank: c.attackerRank,
    source: c.source, primaryWeapon: c.primaryWeapon,
    totalDamage: c.totalDamage, shieldDamage: c.shieldDamage, hpDamage: c.hpDamage,
    hits: c.hits, headshots: c.headshots, distanceMetres: c.distanceMetres, lethal: c.lethal,
    share: totalDamageTaken > DEATH_RECAP.eps ? clamp(c.totalDamage / totalDamageTaken, 0, 1) : 0,
    lastFromX: c.lastFromX, lastFromY: c.lastFromY, lastFromZ: c.lastFromZ,
  }));

  let latestHit: IncomingHitSample | null = null;
  for (let i = ledger.hitLog.length - 1; i >= 0; i--) {
    const h = ledger.hitLog[i];
    if (h && h.attackerKey === killerKey && h.time >= cutoff) { latestHit = h; break; }
  }

  const killerPos: Vec3 | null = explicitPos ?? (
    matched.lastFromX !== null && matched.lastFromY !== null && matched.lastFromZ !== null
      ? { x: matched.lastFromX, y: matched.lastFromY, z: matched.lastFromZ }
      : null
  );

  return {
    killerKey: matched.attackerKey,
    killerName: matched.attackerName,
    killerRole: matched.attackerRole,
    killerRank: matched.attackerRank,
    killerSource: matched.source,
    lethalWeapon: explicitWeapon || (latestHit ? latestHit.weapon : matched.primaryWeapon),
    lethalHeadshot: killInfo.headshot !== undefined ? Boolean(killInfo.headshot) : latestHit ? latestHit.headshot : matched.headshots > 0,
    lethalDistanceMetres: explicitDist !== undefined ? explicitDist : matched.distanceMetres ?? (killerPos ? dist3(killerPos, safeVictim) : null),
    totalDamageTaken, totalShieldDamage, totalHpDamage, totalHits, totalHeadshots,
    totalAttackerCount: candidates.length,
    attackers, killerPos,
    victimPos: safeVictim, capturedAt: safeNow,
  };
}

export function createKillCamState(): KillCamState {
  return {
    phase: 'inactive', elapsed: 0, timeScale: DEATH_RECAP.settledTimeScale,
    focusBlend: 0, zoomFov: DEATH_RECAP.baseFov, respawnRemaining: 0, canManualRespawn: false, summary: null,
  };
}

export function resetKillCam(state: KillCamState): void {
  state.phase = 'inactive'; state.elapsed = 0; state.timeScale = DEATH_RECAP.settledTimeScale;
  state.focusBlend = 0; state.zoomFov = DEATH_RECAP.baseFov;
  state.respawnRemaining = 0; state.canManualRespawn = false; state.summary = null;
}

export function triggerKillCam(state: KillCamState, summary: DeathRecapSummary, respawnSeconds: number): void {
  state.phase = 'freeze';
  state.elapsed = 0;
  state.timeScale = DEATH_RECAP.freezeTimeScale;
  state.focusBlend = 0;
  state.zoomFov = DEATH_RECAP.baseFov;
  state.respawnRemaining = cleanNonNeg(respawnSeconds);
  state.canManualRespawn = false;
  state.summary = {
    ...summary,
    victimPos: sanitizeVec3(summary.victimPos),
    killerPos: isFiniteVec3(summary.killerPos)
      ? { x: summary.killerPos.x, y: summary.killerPos.y, z: summary.killerPos.z }
      : null,
  };
}

export function stepKillCam(state: KillCamState, dt: number, liveKillerPos?: Vec3 | null): KillCamState {
  if (state.phase === 'inactive' || state.summary === null) return state;

  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  state.elapsed += safeDt;
  state.respawnRemaining = Math.max(0, state.respawnRemaining - safeDt);
  state.canManualRespawn = state.elapsed >= DEATH_RECAP.minHoldSeconds;

  const totalFocus = DEATH_RECAP.freezeSeconds + DEATH_RECAP.panSeconds;
  if (state.elapsed < DEATH_RECAP.freezeSeconds) {
    state.phase = 'freeze';
    state.focusBlend = smoothstep(0, 1, clamp(state.elapsed / DEATH_RECAP.freezeSeconds, 0, 1)) * DEATH_RECAP.freezeFocusLead;
    state.timeScale = DEATH_RECAP.freezeTimeScale;
  } else if (state.elapsed < totalFocus) {
    state.phase = 'focus';
    const panT = clamp((state.elapsed - DEATH_RECAP.freezeSeconds) / DEATH_RECAP.panSeconds, 0, 1);
    state.focusBlend = lerp(DEATH_RECAP.freezeFocusLead, 1, smoothstep(0, 1, panT));
    state.timeScale = lerp(DEATH_RECAP.freezeTimeScale, DEATH_RECAP.settledTimeScale, smoothstep(0, DEATH_RECAP.timeScaleRampEnd, panT));
  } else {
    state.phase = 'settled';
    state.focusBlend = 1;
    state.timeScale = DEATH_RECAP.settledTimeScale;
  }

  state.zoomFov = lerp(DEATH_RECAP.baseFov, DEATH_RECAP.cameraFov, state.focusBlend);

  if (isFiniteVec3(liveKillerPos)) {
    const prev = state.summary.killerPos;
    if (!prev) {
      state.summary = { ...state.summary, killerPos: { x: liveKillerPos.x, y: liveKillerPos.y, z: liveKillerPos.z } };
    } else if (safeDt > 0) {
      const dx = liveKillerPos.x - prev.x, dy = liveKillerPos.y - prev.y, dz = liveKillerPos.z - prev.z;
      if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > DEATH_RECAP.eps) {
        const alpha = 1 - M.exp(-DEATH_RECAP.killerTrackRate * safeDt);
        state.summary = {
          ...state.summary,
          killerPos: { x: prev.x + dx * alpha, y: prev.y + dy * alpha, z: prev.z + dz * alpha },
        };
      }
    }
  }
  return state;
}

export function computeKillCamPose(state: KillCamState, victimPos: Vec3, fallbackYaw: number): KillCamPose {
  const victim = sanitizeVec3(victimPos);
  const safeYaw = Number.isFinite(fallbackYaw) ? fallbackYaw : 0;
  const victimTarget: Vec3 = { x: victim.x, y: victim.y + DEATH_RECAP.victimFocusHeight, z: victim.z };

  if (state.phase === 'inactive' || state.summary === null) {
    return {
      active: false, phase: 'inactive',
      eye: {
        x: victim.x - M.sin(safeYaw) * DEATH_RECAP.cameraDistance,
        y: victim.y + DEATH_RECAP.cameraHeightOffset,
        z: victim.z - M.cos(safeYaw) * DEATH_RECAP.cameraDistance,
      },
      target: victimTarget, fov: DEATH_RECAP.baseFov,
      timeScale: DEATH_RECAP.settledTimeScale, focusBlend: 0, trackingKiller: false,
    };
  }

  const blend = clamp(Number.isFinite(state.focusBlend) ? state.focusBlend : 0, 0, 1);
  const killer = isFiniteVec3(state.summary.killerPos) ? state.summary.killerPos : null;
  const dx = killer ? killer.x - victim.x : 0;
  const dz = killer ? killer.z - victim.z : 0;
  const horizDist = killer ? M.hypot(dx, dz) : 0;
  const fov = Number.isFinite(state.zoomFov) ? state.zoomFov : DEATH_RECAP.cameraFov;
  const timeScale = Number.isFinite(state.timeScale) ? state.timeScale : DEATH_RECAP.settledTimeScale;

  if (killer && horizDist >= DEATH_RECAP.minKillerDistance) {
    const dirX = dx / horizDist, dirZ = dz / horizDist;
    const orbit = clamp(Math.max(0, state.elapsed - DEATH_RECAP.freezeSeconds) * DEATH_RECAP.orbitAngularSpeed, 0, DEATH_RECAP.orbitMaxAngle);
    const cosO = M.cos(orbit), sinO = M.sin(orbit);
    const rotX = dirX * cosO - dirZ * sinO, rotZ = dirX * sinO + dirZ * cosO;
    let deltaYaw = M.atan2(rotX, rotZ) - safeYaw;
    while (deltaYaw > M.PI) deltaYaw -= M.PI * 2;
    while (deltaYaw < -M.PI) deltaYaw += M.PI * 2;
    const camYaw = safeYaw + deltaYaw * blend;
    const dist = lerp(DEATH_RECAP.cameraDistance * DEATH_RECAP.startDistanceScale, DEATH_RECAP.cameraDistance, blend);
    const height = lerp(DEATH_RECAP.cameraHeightOffset * DEATH_RECAP.startHeightScale, DEATH_RECAP.cameraHeightOffset, blend);
    return {
      active: true, phase: state.phase,
      eye: { x: victim.x - M.sin(camYaw) * dist, y: victim.y + height, z: victim.z - M.cos(camYaw) * dist },
      target: {
        x: lerp(victimTarget.x, killer.x, blend),
        y: lerp(victimTarget.y, killer.y + DEATH_RECAP.cameraFocusHeight, blend),
        z: lerp(victimTarget.z, killer.z, blend),
      },
      fov, timeScale, focusBlend: blend, trackingKiller: true,
    };
  }

  const camYaw = safeYaw + clamp(state.elapsed * DEATH_RECAP.orbitAngularSpeed, 0, DEATH_RECAP.orbitMaxAngle);
  const dist = lerp(DEATH_RECAP.cameraDistance * DEATH_RECAP.startDistanceScale, DEATH_RECAP.fallbackDistance, blend);
  const height = lerp(DEATH_RECAP.cameraHeightOffset * DEATH_RECAP.startHeightScale, DEATH_RECAP.fallbackHeightOffset, blend);
  return {
    active: true, phase: state.phase,
    eye: { x: victim.x - M.sin(camYaw) * dist, y: victim.y + height, z: victim.z - M.cos(camYaw) * dist },
    target: victimTarget, fov, timeScale, focusBlend: blend, trackingKiller: false,
  };
}
