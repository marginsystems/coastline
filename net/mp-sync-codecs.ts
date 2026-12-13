import { CAREER_REP, tierForRank, type CareerTier } from '../sim/career-rep.ts';
import {
  COSMETIC_CATALOG,
  type HeadlightTintId,
  type RimFinishId,
  type UnderglowId,
  type WindowTintId,
} from '../sim/garage-cosmetics.ts';
import {
  fragDamageFalloff,
  THROWABLE_DEFS,
  THROWABLE_KINDS,
  type ThrowableKind,
} from '../sim/throwables.ts';

export const MP_SYNC = {
  loadoutVersion: 'v1',
  maxThrowCoord: 10000,
  maxThrowSpeed: 60,
  maxCookSeconds: 6,
  minRank: 1,
  maxRank: 25,
  minDetonateRadius: 1,
  maxDetonateRadius: 20,
  maxCosmeticStrLen: 96,
  maxPaintLen: 24,
  remoteThrowCooldownMs: 250,
  maxRemoteThrowables: 12,
  maxThrowOriginDrift: 8,
  maxThrowVerticalDrift: 4.5,
  senderEyeHeight: 1.2,
} as const;

export interface RemoteLoadoutProfile {
  readonly paint: string;
  readonly underglow: UnderglowId;
  readonly underglowOn: boolean;
  readonly rimFinish: RimFinishId;
  readonly windowTint: WindowTintId;
  readonly headlightTint: HeadlightTintId;
  readonly headlightsOff: boolean;
  readonly careerRank: number;
  readonly careerTier: CareerTier;
}

export interface RemoteThrowPayload {
  readonly tk: ThrowableKind;
  readonly ox: number;
  readonly oy: number;
  readonly oz: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly cook: number;
}

export interface RemoteThrowableDetonatePayload {
  readonly tk: ThrowableKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly r: number;
}

export interface RemoteThrowSenderFlat {
  readonly alive: boolean;
  readonly driving?: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface RemoteThrowSenderView {
  readonly driving: boolean;
  readonly player: {
    readonly alive: boolean;
    readonly x: number;
    readonly y: number;
    readonly z: number;
  };
}

export type RemoteThrowSender = RemoteThrowSenderView | RemoteThrowSenderFlat;

export interface RemoteThrowableVictim {
  readonly alive: boolean;
  readonly shield: number;
  readonly recovery?: number;
  readonly mode?: { readonly kind: string };
}

export interface RemoteThrowableDamageResult {
  readonly damage: number;
  readonly hpDamage: number;
  readonly shieldDamage: number;
  readonly vehicleDamage: number;
  readonly empStallSeconds: number;
}

const STOCK_PAINT = COSMETIC_CATALOG.paint[0].id;
const LOADOUT_FIELD_COUNT = 9;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isThrowCoord(v: unknown): v is number {
  return isFiniteNum(v) && Math.abs(v) <= MP_SYNC.maxThrowCoord;
}

function clampRange(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

function round2(n: number): number {
  const r = Math.round(n * 100) / 100;
  return r === 0 ? 0 : r;
}

export function isThrowableKind(v: unknown): v is ThrowableKind {
  return typeof v === 'string' && THROWABLE_KINDS.some((k) => k === v);
}

function isUnderglowId(v: unknown): v is UnderglowId {
  return typeof v === 'string' && COSMETIC_CATALOG.underglow.some((item) => item.id === v);
}

function isRimFinishId(v: unknown): v is RimFinishId {
  return typeof v === 'string' && COSMETIC_CATALOG.rimFinish.some((item) => item.id === v);
}

function isWindowTintId(v: unknown): v is WindowTintId {
  return typeof v === 'string' && COSMETIC_CATALOG.windowTint.some((item) => item.id === v);
}

function isHeadlightTintId(v: unknown): v is HeadlightTintId {
  return typeof v === 'string' && COSMETIC_CATALOG.headlightTint.some((item) => item.id === v);
}

export function isCareerTier(v: unknown): v is CareerTier {
  return typeof v === 'string' && CAREER_REP.tiers.some((entry) => entry.tier === v);
}

function cleanPaint(paint: unknown): string {
  if (typeof paint !== 'string') return STOCK_PAINT;
  const cleaned = paint.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, MP_SYNC.maxPaintLen);
  return cleaned.length > 0 ? cleaned : STOCK_PAINT;
}

function clampRank(rank: number): number {
  if (!Number.isFinite(rank)) return MP_SYNC.minRank;
  return clampRange(Math.floor(rank), MP_SYNC.minRank, MP_SYNC.maxRank);
}

export function defaultRemoteLoadout(fallbackPaint?: string): RemoteLoadoutProfile {
  return {
    paint: cleanPaint(fallbackPaint),
    underglow: 'off',
    underglowOn: false,
    rimFinish: 'alloy',
    windowTint: 'clear',
    headlightTint: 'warm',
    headlightsOff: false,
    careerRank: MP_SYNC.minRank,
    careerTier: tierForRank(MP_SYNC.minRank).tier,
  };
}

export function encodeRemoteLoadout(loadout: RemoteLoadoutProfile): string {
  const underglow: UnderglowId = isUnderglowId(loadout.underglow) ? loadout.underglow : 'off';
  const underglowOn = underglow !== 'off' && Boolean(loadout.underglowOn);
  const rimFinish: RimFinishId = isRimFinishId(loadout.rimFinish) ? loadout.rimFinish : 'alloy';
  const windowTint: WindowTintId = isWindowTintId(loadout.windowTint) ? loadout.windowTint : 'clear';
  const headlightTint: HeadlightTintId = isHeadlightTintId(loadout.headlightTint) ? loadout.headlightTint : 'warm';
  const headlightsOff = Boolean(loadout.headlightsOff);
  const careerRank = clampRank(loadout.careerRank);
  const careerTier = tierForRank(careerRank).tier;
  const encoded = [
    MP_SYNC.loadoutVersion,
    underglow,
    underglowOn ? '1' : '0',
    rimFinish,
    windowTint,
    headlightTint,
    headlightsOff ? '1' : '0',
    String(careerRank),
    careerTier,
  ].join('|');
  return encoded.slice(0, MP_SYNC.maxCosmeticStrLen);
}

export function decodeRemoteLoadout(raw: unknown, fallbackPaint?: string): RemoteLoadoutProfile {
  const fallback = defaultRemoteLoadout(fallbackPaint);
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MP_SYNC.maxCosmeticStrLen) {
    return fallback;
  }
  const parts = raw.split('|');
  if (parts.length !== LOADOUT_FIELD_COUNT || parts[0] !== MP_SYNC.loadoutVersion) {
    return fallback;
  }
  const underglow: UnderglowId = isUnderglowId(parts[1]) ? parts[1] : 'off';
  const underglowOn = parts[2] === '1' && underglow !== 'off';
  const rimFinish: RimFinishId = isRimFinishId(parts[3]) ? parts[3] : 'alloy';
  const windowTint: WindowTintId = isWindowTintId(parts[4]) ? parts[4] : 'clear';
  const headlightTint: HeadlightTintId = isHeadlightTintId(parts[5]) ? parts[5] : 'warm';
  const headlightsOff = parts[6] === '1';
  const rawRank = parts[7];
  const parsedRank = rawRank !== undefined && /^\d+$/.test(rawRank) ? clampRank(Number(rawRank)) : MP_SYNC.minRank;
  const expectedTier = tierForRank(parsedRank).tier;
  const rawTier = parts[8];
  const careerTier: CareerTier = isCareerTier(rawTier) && rawTier === expectedTier ? rawTier : expectedTier;
  return {
    paint: fallback.paint,
    underglow,
    underglowOn,
    rimFinish,
    windowTint,
    headlightTint,
    headlightsOff,
    careerRank: parsedRank,
    careerTier,
  };
}

export function remoteLoadoutEquals(a: RemoteLoadoutProfile, b: RemoteLoadoutProfile): boolean {
  return a.paint === b.paint
    && a.underglow === b.underglow
    && a.underglowOn === b.underglowOn
    && a.rimFinish === b.rimFinish
    && a.windowTint === b.windowTint
    && a.headlightTint === b.headlightTint
    && a.headlightsOff === b.headlightsOff
    && a.careerRank === b.careerRank
    && a.careerTier === b.careerTier;
}

export function parseRemoteThrowPayload(raw: unknown): RemoteThrowPayload | null {
  if (!isRecord(raw)) return null;
  const tk = raw['tk'];
  const ox = raw['ox'];
  const oy = raw['oy'];
  const oz = raw['oz'];
  const vx = raw['vx'];
  const vy = raw['vy'];
  const vz = raw['vz'];
  const cook = raw['cook'];
  if (!isThrowableKind(tk)) return null;
  if (!isThrowCoord(ox) || !isThrowCoord(oy) || !isThrowCoord(oz)) return null;
  if (!isFiniteNum(vx) || !isFiniteNum(vy) || !isFiniteNum(vz) || !isFiniteNum(cook)) return null;
  return {
    tk,
    ox,
    oy,
    oz,
    vx: clampRange(vx, -MP_SYNC.maxThrowSpeed, MP_SYNC.maxThrowSpeed),
    vy: clampRange(vy, -MP_SYNC.maxThrowSpeed, MP_SYNC.maxThrowSpeed),
    vz: clampRange(vz, -MP_SYNC.maxThrowSpeed, MP_SYNC.maxThrowSpeed),
    cook: clampRange(cook, 0, MP_SYNC.maxCookSeconds),
  };
}

export function compactRemoteThrowPayload(payload: RemoteThrowPayload): RemoteThrowPayload {
  return {
    tk: payload.tk,
    ox: round2(clampRange(payload.ox, -MP_SYNC.maxThrowCoord, MP_SYNC.maxThrowCoord)),
    oy: round2(clampRange(payload.oy, -MP_SYNC.maxThrowCoord, MP_SYNC.maxThrowCoord)),
    oz: round2(clampRange(payload.oz, -MP_SYNC.maxThrowCoord, MP_SYNC.maxThrowCoord)),
    vx: round2(clampRange(payload.vx, -MP_SYNC.maxThrowSpeed, MP_SYNC.maxThrowSpeed)),
    vy: round2(clampRange(payload.vy, -MP_SYNC.maxThrowSpeed, MP_SYNC.maxThrowSpeed)),
    vz: round2(clampRange(payload.vz, -MP_SYNC.maxThrowSpeed, MP_SYNC.maxThrowSpeed)),
    cook: round2(clampRange(payload.cook, 0, MP_SYNC.maxCookSeconds)),
  };
}

export function parseRemoteDetonatePayload(raw: unknown): RemoteThrowableDetonatePayload | null {
  if (!isRecord(raw)) return null;
  const tk = raw['tk'];
  const x = raw['x'];
  const y = raw['y'];
  const z = raw['z'];
  const r = raw['r'];
  if (!isThrowableKind(tk)) return null;
  if (!isThrowCoord(x) || !isThrowCoord(y) || !isThrowCoord(z) || !isFiniteNum(r)) return null;
  return {
    tk,
    x,
    y,
    z,
    r: clampRange(r, MP_SYNC.minDetonateRadius, MP_SYNC.maxDetonateRadius),
  };
}

export function compactRemoteDetonatePayload(payload: RemoteThrowableDetonatePayload): RemoteThrowableDetonatePayload {
  return {
    tk: payload.tk,
    x: round2(clampRange(payload.x, -MP_SYNC.maxThrowCoord, MP_SYNC.maxThrowCoord)),
    y: round2(clampRange(payload.y, -MP_SYNC.maxThrowCoord, MP_SYNC.maxThrowCoord)),
    z: round2(clampRange(payload.z, -MP_SYNC.maxThrowCoord, MP_SYNC.maxThrowCoord)),
    r: round2(clampRange(payload.r, MP_SYNC.minDetonateRadius, MP_SYNC.maxDetonateRadius)),
  };
}

function readSenderPose(sender: RemoteThrowSender): {
  readonly alive: boolean;
  readonly driving: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
} {
  if ('player' in sender) {
    return {
      alive: sender.player.alive,
      driving: sender.driving,
      x: sender.player.x,
      y: sender.player.y,
      z: sender.player.z,
    };
  }
  return {
    alive: sender.alive,
    driving: Boolean(sender.driving),
    x: sender.x,
    y: sender.y,
    z: sender.z,
  };
}

export function validateIncomingRemoteThrow(
  sender: RemoteThrowSender | undefined | null,
  payload: RemoteThrowPayload,
  nowMs: number,
  lastAtMs: number | undefined,
  activeRemoteCount?: number,
): boolean {
  if (!sender || !Number.isFinite(nowMs)) return false;
  if (lastAtMs !== undefined && Number.isFinite(lastAtMs) && nowMs - lastAtMs < MP_SYNC.remoteThrowCooldownMs) {
    return false;
  }
  if (activeRemoteCount !== undefined && (!Number.isFinite(activeRemoteCount) || activeRemoteCount >= MP_SYNC.maxRemoteThrowables)) {
    return false;
  }
  const pose = readSenderPose(sender);
  if (!pose.alive || pose.driving) return false;
  if (!isFiniteNum(pose.x) || !isFiniteNum(pose.y) || !isFiniteNum(pose.z)) return false;
  if (!isThrowableKind(payload.tk)) return false;
  if (!isThrowCoord(payload.ox) || !isThrowCoord(payload.oy) || !isThrowCoord(payload.oz)) return false;
  if (!isFiniteNum(payload.vx) || !isFiniteNum(payload.vy) || !isFiniteNum(payload.vz) || !isFiniteNum(payload.cook)) return false;
  if (payload.cook < 0 || payload.cook > MP_SYNC.maxCookSeconds) return false;
  const speed = Math.hypot(payload.vx, payload.vy, payload.vz);
  if (!Number.isFinite(speed) || speed > MP_SYNC.maxThrowSpeed) return false;
  const horizDrift = Math.hypot(payload.ox - pose.x, payload.oz - pose.z);
  if (horizDrift > MP_SYNC.maxThrowOriginDrift) return false;
  const vertDrift = Math.abs(payload.oy - (pose.y + MP_SYNC.senderEyeHeight));
  if (vertDrift > MP_SYNC.maxThrowVerticalDrift) return false;
  return true;
}

const ZERO_THROWABLE_DAMAGE: RemoteThrowableDamageResult = {
  damage: 0,
  hpDamage: 0,
  shieldDamage: 0,
  vehicleDamage: 0,
  empStallSeconds: 0,
};

export function computeRemoteThrowableDamage(
  kind: ThrowableKind,
  victim: RemoteThrowableVictim,
  dist: number,
  maxDist: number,
): RemoteThrowableDamageResult {
  if (!victim.alive || (victim.recovery ?? 0) > 0) return ZERO_THROWABLE_DAMAGE;
  if (!isFiniteNum(dist) || !isFiniteNum(maxDist) || maxDist <= 0) return ZERO_THROWABLE_DAMAGE;
  if (!isThrowableKind(kind) || kind === 'smoke') return ZERO_THROWABLE_DAMAGE;
  const safeDist = Math.max(0, dist);
  const driving = victim.mode?.kind === 'driving';
  const safeShield = isFiniteNum(victim.shield) ? Math.max(0, victim.shield) : 0;

  if (kind === 'frag') {
    const def = THROWABLE_DEFS.frag;
    const radius = Math.min(maxDist, def.blastRadius, MP_SYNC.maxDetonateRadius);
    if (safeDist >= radius) return ZERO_THROWABLE_DAMAGE;
    if (driving) {
      const rawVeh = fragDamageFalloff(safeDist, radius, def.maxVehicleDamage);
      const vehicleDamage = Math.min(def.maxVehicleDamage, Math.round(rawVeh));
      return {
        damage: 0,
        hpDamage: 0,
        shieldDamage: 0,
        vehicleDamage,
        empStallSeconds: 0,
      };
    }
    const rawActor = fragDamageFalloff(safeDist, radius, def.maxActorDamage);
    const total = Math.min(def.maxActorDamage, Math.round(rawActor));
    const shieldDamage = Math.min(safeShield, total);
    const hpDamage = Math.max(0, total - shieldDamage);
    return {
      damage: total,
      hpDamage,
      shieldDamage,
      vehicleDamage: 0,
      empStallSeconds: 0,
    };
  }

  const emp = THROWABLE_DEFS.emp;
  const radius = Math.min(maxDist, emp.empRadius, MP_SYNC.maxDetonateRadius);
  if (safeDist >= radius) return ZERO_THROWABLE_DAMAGE;
  const rawStrip = fragDamageFalloff(safeDist, radius, emp.maxShieldDamage);
  const shieldDamage = Math.min(safeShield, Math.min(emp.maxShieldDamage, Math.round(rawStrip)));
  return {
    damage: 0,
    hpDamage: 0,
    shieldDamage,
    vehicleDamage: 0,
    empStallSeconds: driving ? emp.vehicleStallSeconds : 0,
  };
}
