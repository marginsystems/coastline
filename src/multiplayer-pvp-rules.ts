import { BUILD_GRID, rayHitsBuildPiece, type BuildKind, type BuildPiece, type BuildState } from '../sim/building.ts';
import { COMBAT_RULES, rayHitsCylinder, rayHitsVehicleOBB } from '../sim/combat.ts';
import { clamp } from '../sim/math.ts';
import type { PlayerState } from '../sim/player.ts';
import type { Vec3 } from '../sim/vec.ts';
import { blastShare, WRECK_BLAST } from '../sim/vehicle-wreck.ts';
import { WEAPONS, weaponDamageAt, type Rarity, type WeaponId } from '../sim/weapons.ts';
import { VEHICLES } from '../sim/world/vehicle-contact.ts';
import type { World } from '../sim/world.ts';
import { OWA_RT, type OwaGameEvent } from '../net/owa-realtime.ts';
import { isIncomingRamGeometryValid } from '../net/ram-collision.ts';
import type { DamageTier } from './hud/damage-numbers.ts';
import type { RemoteActorView } from './net-session.ts';

export const PVP_RULES = {
  killReward: 250,
  mostWantedKills: 3,
  mostWantedReward: 500,
  ramMinSpeed: 4.0,
  ramRadius: 2.3,
  ramCooldownSeconds: 1.2,
  ramDamagePerSpeed: 3.2,
  ramDamageSlack: 1.25,
  ramMinDamage: 12,
  ramMaxDamage: 90,
  carHitDamageShare: 0.35,
  maxOriginDrift: 6.5,
  maxRangeSlack: 3.0,
  losTolerance: 1.05,
  incomingRamSpeedFactor: 0.65,
  incomingRamMaxDist: 8.5,
  incomingRamCooldownMs: 900,
  incomingHitMinRatio: 0.5,
  killCreditWindowMs: 6000,
  dropDedupeRadius: 8,
  clipEps: 0.02,
  maxBuildBreakRange: 346,
  buildBreakLosTolerance: 2.4,
  carBreakRadius: 3.2,
  carBreakHeightTolerance: 2.4,
  incomingBreakCooldownMs: 150,
  buildPlayerClearRadius: 2.2,
  ramVelocityKeep: 0.85,
  ramPushPerSpeed: 0.45,
  ramPushMin: 3,
  ramPushMax: 9,
  ramLiftBase: 3.6,
  ramLiftPerSpeed: 0.24,
  ramLiftMin: 4.2,
  ramLiftMax: 8.8,
  ramMaxHeightGap: 1.9,
  ramCarShake: 0.18,
  ramImpactVolume: 0.45,
  killShieldSiphon: 25,
  hornCooldownMs: 600,
  hornHearingRange: 140,
  hornMaxVolume: 0.65,
  featCooldownMs: 3500,
  boomSenderReach: 16,
  boomCooldownMs: 6000,
  boomDrivingWindowMs: 2500,
  boomLabel: 'Car Explosion',
  remoteBuildHearingRange: 65,
  remoteBreakSparkCount: 12,
  remoteBreakSparkColor: 0xd9a05b,
  shieldPredictWindowMs: 600,
  remoteDetMaxSenderDist: 95,
} as const;

export interface PredictedShieldEntry {
  shield: number;
  lastSync: number;
  at: number;
}

export function consumePredictedShield(
  cache: Map<string, PredictedShieldEntry>,
  peerId: string,
  syncedShield: number,
  damage: number,
  nowMs: number,
): number {
  const prev = cache.get(peerId);
  const expired = !prev || nowMs - prev.at > PVP_RULES.shieldPredictWindowMs;
  const healed = prev !== undefined && syncedShield > prev.lastSync;
  const effective = expired || healed ? syncedShield : Math.min(prev.shield, syncedShield);
  cache.set(peerId, {
    shield: Math.max(0, effective - damage),
    lastSync: syncedShield,
    at: nowMs,
  });
  return effective;
}

export function classifyRemoteHitFeedback(
  driving: boolean,
  headshot: boolean,
  shieldBefore: number,
  damage: number,
): { readonly tier: DamageTier; readonly shieldBroken: boolean } {
  if (driving) return { tier: 'vehicle', shieldBroken: false };
  const shieldBroken = shieldBefore > 0 && damage >= shieldBefore;
  const tier: DamageTier = headshot
    ? 'head'
    : shieldBroken
      ? 'shieldBreak'
      : shieldBefore > 0
        ? 'shield'
        : 'body';
  return { tier, shieldBroken };
}

export function incomingCarDamage(validDamage: number, weapon: WeaponId): number {
  const def = WEAPONS[weapon];
  const cap = weaponDamageAt(weapon, 'legendary', 0, 'body') * def.pellets;
  return Math.min(cap, Math.round(validDamage / PVP_RULES.carHitDamageShare));
}

export function incomingBlastDamage(victim: PlayerState, x: number, y: number, z: number): number {
  if (!victim.alive || victim.mode.kind !== 'on-foot' || Math.abs(victim.y - y) > WRECK_BLAST.heightReach) return 0;
  return Math.round(WRECK_BLAST.playerMaxDamage * blastShare(Math.hypot(victim.x - x, victim.z - z), WRECK_BLAST.playerRadius));
}

export function formatPvpElimToast(
  victimName: string,
  payout: number,
  mostWanted: boolean,
  shieldGained: number,
): string {
  const roundedShield = Math.round(shieldGained);
  const siphonPart = roundedShield > 0 ? `  ·  +${roundedShield} SH` : '';
  return `+$${payout}${siphonPart}  ·  ${mostWanted ? 'Most Wanted ' : ''}Eliminated ${victimName}`;
}

export interface RemoteShotHit {
  readonly remote: RemoteActorView;
  readonly t: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly headshot: boolean;
  readonly driving: boolean;
  readonly damage: number;
}

export function checkRemoteShotHit(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  weapon: WeaponId,
  rarity: Rarity,
  remotes: readonly RemoteActorView[],
): RemoteShotHit | null {
  let best: RemoteShotHit | null = null;
  let bestDist = maxDist;
  for (const r of remotes) {
    if (!r.player.alive || !r.owaId) continue;
    if (r.driving) {
      const spec = VEHICLES[r.vehicleKind ?? 'coupe'];
      const th = rayHitsVehicleOBB(origin, dir, bestDist, r.player.x, r.player.y, r.player.z, r.player.yaw, spec.halfWidth, spec.height * 0.5, spec.halfLength);
      if (th !== null) {
        bestDist = th;
        const raw = weaponDamageAt(weapon, rarity, th, 'body');
        best = {
          remote: r,
          t: th,
          x: origin.x + dir.x * th,
          y: origin.y + dir.y * th,
          z: origin.z + dir.z * th,
          headshot: false,
          driving: true,
          damage: Math.max(4, Math.round(raw * PVP_RULES.carHitDamageShare)),
        };
      }
    } else {
      const hit = rayHitsCylinder(origin, dir, bestDist, r.player.x, r.player.y, r.player.z, r.player.height, COMBAT_RULES.hitRadius);
      if (hit) {
        bestDist = hit.t;
        best = {
          remote: r,
          t: hit.t,
          x: origin.x + dir.x * hit.t,
          y: origin.y + dir.y * hit.t,
          z: origin.z + dir.z * hit.t,
          headshot: hit.zone === 'head',
          driving: false,
          damage: weaponDamageAt(weapon, rarity, hit.t, hit.zone),
        };
      }
    }
  }
  return best;
}

export function validateIncomingHit(
  sender: RemoteActorView | undefined,
  victim: PlayerState,
  event: Extract<OwaGameEvent, { k: 'hit' }>,
  world: World,
  builds: BuildState,
): number | null {
  if (!sender || !sender.player.alive || sender.driving || !victim.alive) return null;
  const drift = Math.hypot(event.fx - sender.player.x, event.fz - sender.player.z);
  if (drift > PVP_RULES.maxOriginDrift) return null;
  const eyeY = sender.player.y + (sender.crouched ? 1.05 : 1.48);
  const targetY = victim.y + (victim.crouched ? 0.65 : 1.15);
  const dx = victim.x - sender.player.x;
  const dy = targetY - eyeY;
  const dz = victim.z - sender.player.z;
  const dist = Math.hypot(dx, dy, dz);
  const def = WEAPONS[event.w];
  if (dist > def.range + PVP_RULES.maxRangeSlack) return null;
  if (dist > 1.2) {
    const dir: Vec3 = { x: dx / dist, y: dy / dist, z: dz / dist };
    const eye: Vec3 = { x: sender.player.x, y: eyeY, z: sender.player.z };
    if (world.shotRayDist(eye, dir, dist) < dist - PVP_RULES.losTolerance) return null;
    for (const bp of builds.pieces) {
      const tb = rayHitsBuildPiece(eye, dir, dist - 0.35, bp);
      if (tb !== null) return null;
    }
  }
  const maxPerHit = weaponDamageAt(event.w, 'legendary', Math.max(0, dist - 1), event.hs === 1 ? 'head' : 'body');
  if (maxPerHit <= 0) return null;
  const maxBurst = Math.min(OWA_RT.maxHitDamage, maxPerHit * def.pellets);
  return Math.min(event.d, maxBurst);
}

export function validateIncomingRam(
  sender: RemoteActorView | undefined,
  victim: PlayerState,
  event: Extract<OwaGameEvent, { k: 'ram' }>,
): number | null {
  if (!sender || !sender.player.alive || !sender.driving || !victim.alive || victim.mode.kind !== 'on-foot') return null;
  if (sender.speed < PVP_RULES.ramMinSpeed * PVP_RULES.incomingRamSpeedFactor) return null;
  if (!isIncomingRamGeometryValid(sender.player.x, sender.player.z, sender.speed, sender.vehicleKind, victim.x, victim.z, event.fx, event.fz, PVP_RULES.incomingRamMaxDist, PVP_RULES.maxOriginDrift)) return null;
  const maxDamage = Math.round(
    clamp(sender.speed * PVP_RULES.ramDamagePerSpeed * PVP_RULES.ramDamageSlack, PVP_RULES.ramMinDamage, PVP_RULES.ramMaxDamage),
  );
  return Math.min(event.d, maxDamage);
}

export function validateIncomingBuildBreak(
  sender: RemoteActorView | undefined,
  piece: Pick<BuildPiece, 'x' | 'y' | 'z'>,
  world: World,
): boolean {
  if (!sender || !sender.player.alive) return false;
  if (sender.driving) {
    return Math.hypot(piece.x - sender.player.x, piece.z - sender.player.z) <= PVP_RULES.carBreakRadius
      && Math.abs(piece.y - sender.player.y) <= PVP_RULES.carBreakHeightTolerance;
  }
  const eyeY = sender.player.y + (sender.crouched ? 1.05 : 1.48);
  const dx = piece.x - sender.player.x;
  const dy = piece.y + BUILD_GRID.height * 0.5 - eyeY;
  const dz = piece.z - sender.player.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist > PVP_RULES.maxBuildBreakRange) return false;
  if (dist > BUILD_GRID.hammerReach) {
    const dir: Vec3 = { x: dx / dist, y: dy / dist, z: dz / dist };
    const eye: Vec3 = { x: sender.player.x, y: eyeY, z: sender.player.z };
    if (world.shotRayDist(eye, dir, dist) < dist - PVP_RULES.buildBreakLosTolerance) return false;
  }
  return true;
}

const yawQuarter = (bk: BuildKind, yaw: number): number =>
  bk === 'floor' ? 0 : (((Math.round(yaw / (Math.PI * 0.5)) % 4) + 4) % 4);

export const buildSig = (bk: BuildKind, x: number, y: number, z: number, yaw: number): string =>
  `${bk}:${Math.round(x * 10)}:${Math.round(y * 10)}:${Math.round(z * 10)}:${yawQuarter(bk, yaw)}`;
