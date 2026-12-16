import { sightLegs } from './world/relief.ts';
import { strikeWorldPoint } from './chassis.ts';
import { M } from './dmath.ts';
import { FOOT_VIEW, footViewPivot } from './foot-view.ts';
import { clamp } from './math.ts';
import { buildPieceBox, damageBuildPiece, rayHitsBuildPiece, type BuildPiece, type BuildState } from './building.ts';
import { activeWeapon, type Inventory } from './inventory.ts';
import { dropEliminationLoot, type LootState, type LootWorldQuery } from './loot.ts';
import { launchPlayerRagdoll, type HitDir, type PlayerState } from './player.ts';
import type { Rng } from './rng.ts';
import { fragDamageFalloff, type ThrowableKind } from './throwables.ts';
import type { TransmissionMode } from './manual-drive.ts';
import type { Vec3 } from './vec.ts';
import { detonateVehicle, damageVehicle } from './vehicle-wreck.ts';
import type { Vehicle } from './vehicles.ts';
import { WEAPONS, weaponDamageAt, type WeaponId } from './weapons.ts';
import type { DoorStyle } from './world/doors.ts';
import { shatterGlassOnShot } from './world/interior-glass.ts';
import { blastWorldDoors, isDoorSkipped } from './world/world-doors.ts';
import {
  blastInteriorProps,
  damageInteriorProp,
  INTERIOR_PROP_BLAST,
  propBlastSpec,
  rayHitInteriorProp,
  type InteriorPropBehavior,
  type InteriorPropHit,
  type InteriorPropKind,
} from './world/interior-props.ts';
import type { Cop } from './world/police.ts';
import type { PursuitDispatchTone } from './world/pursuit-tactics.ts';
import { STOREFRONT, type GlassImpact, type Storefront } from './world/storefront.ts';
import { VEHICLES } from './world/vehicle-contact.ts';
import type { ShotCover, World } from './world.ts';

export const COMBAT_RULES = {
  vehicleTolerance: 0.025,
  hitRadius: 0.52,
  brKillReward: 350,
  buildTieEps: 0.002,
  convergenceLead: 0.6,
  rayMinDist: 0.05,
  headZoneRatio: 0.78,
  legZoneRatio: 0.42,
  minHitHeight: 0.1,
  deathRagdollSpeed: 4.8,
  deathRagdollLift: 3.2,
  deathRagdollDuration: 2.4,
  crouchSpreadScale: 0.72,
  airSpreadShare: 0.75,
  shotgunCenterShare: 0.24,
  shotgunRingMin: 0.38,
  shotgunSectorJitterMin: 0.15,
  shotgunSectorJitterMax: 0.85,
} as const;

export type SimEvent =
  | { readonly kind: 'mode'; readonly mode: 'freeroam' | 'br' }
  | { readonly kind: 'shot'; readonly actorId: number; readonly weapon: WeaponId; readonly ox: number; readonly oy: number; readonly oz: number; readonly tx: number; readonly ty: number; readonly tz: number; readonly hitActorId: number | null; readonly headshot: boolean; readonly impact: 'actor' | 'vehicle' | 'world' | 'range' | 'remote'; readonly hitStorefront: boolean; readonly vehicleLimit?: number }
  | { readonly kind: 'weapon-fired'; readonly actorId: number; readonly weapon: WeaponId; readonly ox: number; readonly oy: number; readonly oz: number; readonly magRemaining?: number; readonly magCapacity?: number }
  | { readonly kind: 'hit'; readonly shooterId: number; readonly targetId: number; readonly damage: number; readonly headshot: boolean; readonly shieldHit: boolean; readonly shieldBroken: boolean; readonly kill: boolean; readonly x: number; readonly y: number; readonly z: number }
  | { readonly kind: 'vehicle-hit'; readonly shooterId: number; readonly vehicleId: number; readonly copId: number | null; readonly damage: number; readonly x: number; readonly y: number; readonly z: number; readonly destroyed: boolean }
  | { readonly kind: 'vehicle-explode'; readonly vehicleId: number; readonly driverId: number | null; readonly attackerId: number; readonly x: number; readonly y: number; readonly z: number }
  | { readonly kind: 'player-damaged'; readonly targetId: number; readonly damage: number; readonly shieldBroken: boolean; readonly fromX?: number; readonly fromY?: number; readonly fromZ?: number; readonly attackerId?: number; readonly attackerName?: string; readonly weapon?: string; readonly shieldDamage?: number; readonly hpDamage?: number; readonly headshot?: boolean }
  | { readonly kind: 'reload'; readonly actorId: number; readonly weapon: WeaponId; readonly duration: number }
  | { readonly kind: 'reload-cancel'; readonly actorId: number }
  | { readonly kind: 'reload-shell'; readonly actorId: number }
  | { readonly kind: 'active-reload'; readonly actorId: number; readonly perfect: boolean }
  | { readonly kind: 'dry-fire'; readonly actorId: number }
  | { readonly kind: 'kill'; readonly killerId: number; readonly killerName: string; readonly victimId: number; readonly victimName: string; readonly weapon: string; readonly distanceMetres?: number; readonly headshot?: boolean; readonly fromX?: number; readonly fromY?: number; readonly fromZ?: number }
  | { readonly kind: 'vehicle-recall'; readonly actorId: number; readonly delivered: boolean }
  | { readonly kind: 'vehicle-reset'; readonly actorId: number; readonly vehicleId: number }
  | { readonly kind: 'enter-vehicle'; readonly actorId: number; readonly vehicleId: number }
  | { readonly kind: 'exit-vehicle'; readonly actorId: number; readonly vehicleId: number }
  | { readonly kind: 'door'; readonly doorId: number; readonly open: boolean; readonly style?: DoorStyle; readonly barge?: boolean }
  | { readonly kind: 'glass-shatter'; readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly width: number; readonly height: number; readonly nx: number; readonly nz: number }
  | { readonly kind: 'chest-opened'; readonly chestId: number }
  | { readonly kind: 'pickup'; readonly actorId: number; readonly label: string }
  | { readonly kind: 'drift-banked'; readonly actorId: number; readonly points: number; readonly best: boolean }
  | { readonly kind: 'drift-failed'; readonly actorId: number; readonly lost: number }
  | { readonly kind: 'wanted'; readonly level: number }
  | { readonly kind: 'escaped'; readonly level: number; readonly reward: number }
  | { readonly kind: 'busted'; readonly fine: number }
  | { readonly kind: 'ticket'; readonly fine: number }
  | { readonly kind: 'cop-wrecked'; readonly x: number; readonly y: number; readonly z: number }
  | { readonly kind: 'police-dispatch'; readonly line: string; readonly tone: PursuitDispatchTone }
  | { readonly kind: 'spike-hit'; readonly count: number }
  | { readonly kind: 'bounty-claimed'; readonly actorId: number; readonly targetName: string; readonly reward: number }
  | { readonly kind: 'br-result'; readonly won: boolean; readonly place: number; readonly kills: number; readonly reward: number }
  | { readonly kind: 'zone-closing'; readonly phase: number }
  | { readonly kind: 'supply-drop'; readonly stage: 'launched' | 'landed'; readonly x: number; readonly z: number }
  | { readonly kind: 'build-placed'; readonly pieceId: number }
  | { readonly kind: 'build-hit'; readonly shooterId: number; readonly pieceId: number; readonly damage: number; readonly x: number; readonly y: number; readonly z: number; readonly broken: boolean }
  | { readonly kind: 'build-broken'; readonly pieceId: number }
  | { readonly kind: 'cash'; readonly actorId: number; readonly delta: number; readonly reason: string }
  | { readonly kind: 'streak'; readonly actorId: number; readonly streak: number }
  | { readonly kind: 'hammer'; readonly actorId: number; readonly hit: boolean }
  | { readonly kind: 'horn'; readonly vehicleId: number }
  | { readonly kind: 'throwable-thrown'; readonly actorId: number; readonly throwable: ThrowableKind; readonly x: number; readonly y: number; readonly z: number; readonly vx?: number; readonly vy?: number; readonly vz?: number; readonly cookSeconds?: number }
  | { readonly kind: 'throwable-bounce'; readonly throwable: ThrowableKind; readonly x: number; readonly y: number; readonly z: number; readonly speed: number; readonly surface: 'ground' | 'wall' }
  | { readonly kind: 'throwable-detonate'; readonly ownerId: number; readonly throwable: ThrowableKind; readonly x: number; readonly y: number; readonly z: number; readonly radius: number }
  | { readonly kind: 'emp-stall'; readonly vehicleId: number; readonly copId: number | null; readonly duration: number; readonly x: number; readonly y: number; readonly z: number }
  | { readonly kind: 'manual-shift'; readonly actorId: number; readonly action: 'mode' | 'up' | 'down' | 'perfect' | 'blocked'; readonly gear: number; readonly mode: TransmissionMode }
  | { readonly kind: 'launch-control'; readonly actorId: number }
  | { readonly kind: 'interior-prop-hit'; readonly shooterId: number; readonly propId: number; readonly propKind: InteriorPropKind; readonly behavior: InteriorPropBehavior; readonly damage: number; readonly x: number; readonly y: number; readonly z: number; readonly shattered: boolean; readonly detonated: boolean }
  | { readonly kind: 'interior-prop-explode'; readonly propId: number; readonly propKind: InteriorPropKind; readonly attackerId: number; readonly x: number; readonly y: number; readonly z: number; readonly radius: number };

export interface CombatTarget {
  readonly id: number;
  readonly name: string;
  readonly player: PlayerState;
  readonly inv: Inventory;
}

export function rayHitsCylinder(o: Vec3, d: Vec3, maxDist: number, tx: number, ty: number, tz: number, h: number, r: number): { readonly t: number; readonly zone: 'head' | 'body' | 'legs' } | null {
  if (h <= 0 || r <= 0) return null;
  const minT = COMBAT_RULES.rayMinDist;
  const ocX = o.x - tx;
  const ocZ = o.z - tz;
  const a = d.x * d.x + d.z * d.z;
  let tRadMin = Number.NEGATIVE_INFINITY;
  let tRadMax = Number.POSITIVE_INFINITY;
  if (a > 1e-6) {
    const b = 2 * (ocX * d.x + ocZ * d.z);
    const c = ocX * ocX + ocZ * ocZ - r * r;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const root = Math.sqrt(disc);
    tRadMin = (-b - root) / (2 * a);
    tRadMax = (-b + root) / (2 * a);
  } else if (ocX * ocX + ocZ * ocZ > r * r) {
    return null;
  }

  let tYMin = Number.NEGATIVE_INFINITY;
  let tYMax = Number.POSITIVE_INFINITY;
  if (Math.abs(d.y) > 1e-7) {
    const invY = 1 / d.y;
    const y0 = (ty - o.y) * invY;
    const y1 = (ty + h - o.y) * invY;
    tYMin = Math.min(y0, y1);
    tYMax = Math.max(y0, y1);
  } else if (o.y < ty || o.y > ty + h) {
    return null;
  }

  const tEnter = Math.max(tRadMin, tYMin);
  const tExit = Math.min(tRadMax, tYMax);
  if (tEnter > tExit) return null;
  const tHit = tEnter > minT ? tEnter : tExit > minT ? tExit : null;
  if (tHit === null || tHit >= maxDist) return null;
  const hitY = clamp(o.y + d.y * tHit, ty, ty + h);
  const rel = (hitY - ty) / Math.max(COMBAT_RULES.minHitHeight, h);
  const zone: 'head' | 'body' | 'legs' = rel >= COMBAT_RULES.headZoneRatio ? 'head' : rel <= COMBAT_RULES.legZoneRatio ? 'legs' : 'body';
  return { t: tHit, zone };
}

export function vehicleRayLimit(distance: number, range: number, worldSurface: boolean): number {
  return Math.min(range, worldSurface ? distance + COMBAT_RULES.vehicleTolerance : distance);
}

export function rayHitsVehicleOBB(o: Vec3, d: Vec3, maxDist: number, vx: number, vy: number, vz: number, yaw: number, hw: number, hh: number, hl: number): number | null {
  const s = M.sin(yaw);
  const c = M.cos(yaw);
  const rx = o.x - vx;
  const ry = o.y - (vy + hh);
  const rz = o.z - vz;
  const lx = rx * c - rz * s;
  const lz = rx * s + rz * c;
  const ldx = d.x * c - d.z * s;
  const ldz = d.x * s + d.z * c;
  let tMin = 0.05;
  let tMax = maxDist;
  const axes: readonly (readonly [number, number, number])[] = [
    [lx, ldx, hw],
    [ry, d.y, hh],
    [lz, ldz, hl],
  ];
  for (const [pos, dir, half] of axes) {
    if (Math.abs(dir) < 1e-7) {
      if (pos < -half || pos > half) return null;
      continue;
    }
    const inv = 1 / dir;
    let t1 = (-half - pos) * inv;
    let t2 = (half - pos) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }
  return tMin >= 0.05 && tMin < maxDist ? tMin : null;
}

function hitDirectionFrom(yaw: number, targetX: number, targetZ: number, fromX?: number, fromZ?: number): HitDir {
  if (fromX === undefined || fromZ === undefined) return 'front';
  const dx = fromX - targetX;
  const dz = fromZ - targetZ;
  if (dx * dx + dz * dz < 1e-6) return 'front';
  const s = M.sin(yaw);
  const c = M.cos(yaw);
  const fwd = dx * s + dz * c;
  const right = -dx * c + dz * s;
  if (Math.abs(fwd) >= Math.abs(right)) return fwd >= 0 ? 'front' : 'back';
  return right >= 0 ? 'right' : 'left';
}

export function applyCombatDamage(
  shooterId: number,
  shooterName: string,
  target: CombatTarget,
  amount: number,
  weaponLabel: string,
  bypassShield: boolean,
  vehicles: readonly Vehicle[],
  loot: LootState,
  onEliminated: (killerId: number, victimId: number) => void,
  events: SimEvent[],
  fromX?: number,
  fromZ?: number,
  preserveRagdoll = false,
  world?: LootWorldQuery,
  headshot = false,
  fromY?: number,
): { readonly shieldHit: boolean; readonly shieldBroken: boolean; readonly killed: boolean } {
  const p = target.player;
  if (!p.alive || p.recovery > 0 || amount <= 0) return { shieldHit: false, shieldBroken: false, killed: false };
  p.gesture = null;
  p.lastHit = {
    dir: hitDirectionFrom(p.yaw, p.x, p.z, fromX, fromZ),
    headshot,
    seq: (p.lastHit?.seq ?? 0) + 1,
    running: M.hypot(p.vx, p.vz) > 2.2,
    crouched: p.crouched,
    heavy: amount >= 70 || weaponLabel === 'Shotgun' || weaponLabel === 'Sniper',
  };
  const shieldBefore = p.shield;
  const hpBefore = p.hp;
  let remaining = amount;
  let shieldHit = false;
  let absorbed = 0;
  if (!bypassShield && p.shield > 0) {
    absorbed = Math.min(p.shield, remaining);
    p.shield -= absorbed;
    remaining -= absorbed;
    shieldHit = absorbed > 0;
  }
  const shieldBroken = shieldBefore > 0 && p.shield <= 0;
  p.hp = Math.max(0, p.hp - remaining);
  const hpDamage = Math.max(0, hpBefore - p.hp);
  events.push({
    kind: 'player-damaged',
    targetId: target.id,
    damage: amount,
    shieldBroken,
    fromX,
    fromY,
    fromZ,
    attackerId: shooterId,
    attackerName: shooterName,
    weapon: weaponLabel,
    shieldDamage: absorbed,
    hpDamage,
    headshot,
  });
  if (p.hp > 0) return { shieldHit, shieldBroken, killed: false };
  p.alive = false;
  if (p.grounded && !p.ragdoll) {
    p.vx = p.vy = p.vz = 0;
    p.sliding = p.sprinting = p.wishing = false;
  }
  if (p.mode.kind === 'bench') p.mode = { kind: 'on-foot' };
  if (p.mode.kind !== 'on-foot') {
    const vid = p.mode.vehicleId;
    const v = vehicles.find((cand) => cand.id === vid);
    if (v) {
      if (v.driverId === target.id) v.driverId = null;
      if (v.reservedBy === target.id) v.reservedBy = null;
    }
    p.mode = { kind: 'on-foot' };
  }
  let distanceMetres: number | undefined;
  if (fromX !== undefined && fromZ !== undefined) {
    const dx = p.x - fromX;
    const dz = p.z - fromZ;
    const rawDist = M.hypot(dx, dz);
    distanceMetres = Math.round(rawDist);
    if (preserveRagdoll && p.ragdoll) {
      p.ragdoll.timer = Math.max(p.ragdoll.timer, COMBAT_RULES.deathRagdollDuration);
    } else if (p.ragdoll || !p.grounded) {
      const d = rawDist || 1;
      launchPlayerRagdoll(
        p,
        (dx / d) * COMBAT_RULES.deathRagdollSpeed,
        COMBAT_RULES.deathRagdollLift,
        (dz / d) * COMBAT_RULES.deathRagdollSpeed,
        COMBAT_RULES.deathRagdollDuration,
      );
    }
  }
  const preferShield = shieldBefore > 0 || target.inv.heals.small_shield > 0 || target.inv.heals.large_shield > 0;
  dropEliminationLoot(loot, p.x, p.y, p.z, target.inv, preferShield, world);
  events.push({
    kind: 'kill',
    killerId: shooterId,
    killerName: shooterName,
    victimId: target.id,
    victimName: target.name,
    weapon: weaponLabel,
    ...(distanceMetres !== undefined ? { distanceMetres } : {}),
    ...(headshot ? { headshot: true } : {}),
    ...(fromX !== undefined ? { fromX } : {}),
    ...(fromY !== undefined ? { fromY } : {}),
    ...(fromZ !== undefined ? { fromZ } : {}),
  });
  onEliminated(shooterId, target.id);
  return { shieldHit, shieldBroken, killed: true };
}

export interface CameraAimParams {
  readonly shoulderLeft: boolean;
  readonly recoilPitch?: number;
  readonly recoilYaw?: number;
  readonly spreadOverride?: number;
}

function convergedAim(
  shooter: CombatTarget,
  cam: CameraAimParams,
  world: World,
  targets: readonly CombatTarget[],
  vehicles: readonly Vehicle[],
  cops: readonly Cop[],
  builds: BuildState | null,
  range: number,
  extraShotClip: ((origin: Vec3, dir: Vec3, maxDist: number) => number | null) | null = null,
): { readonly origin: Vec3; readonly yaw: number; readonly pitch: number } {
  const p = shooter.player;
  const viewYaw = p.yaw + (cam.recoilYaw ?? 0);
  const viewPitch = clamp(p.pitch + (cam.recoilPitch ?? 0), -1.35, 1.35);
  const sinY = M.sin(viewYaw);
  const cosY = M.cos(viewYaw);
  const cosP = M.cos(viewPitch);
  const sinP = M.sin(viewPitch);
  const sideSign = cam.shoulderLeft ? -1 : 1;
  const eye = { x: p.x, y: p.y + (p.crouched ? FOOT_VIEW.crouchEyeHeight : FOOT_VIEW.eyeHeight), z: p.z };
  const pivot = footViewPivot(world, eye, sinY, cosY, sideSign);
  const camDir: Vec3 = { x: sinY * cosP, y: sinP, z: cosY * cosP };
  const origin: Vec3 = {
    x: p.x - cosY * 0.2 * sideSign + sinY * 0.32,
    y: p.y + (p.crouched ? 0.96 : 1.46),
    z: p.z + sinY * 0.2 * sideSign + cosY * 0.32,
  };
  const lead = COMBAT_RULES.convergenceLead;
  const castOrigin: Vec3 = { x: pivot.x + camDir.x * lead, y: pivot.y + camDir.y * lead, z: pivot.z + camDir.z * lead };
  const look = (castOrigin: Vec3, camDir: Vec3, length: number): { readonly best: number; readonly directTargetHit: boolean } => {
    let best = world.shotRayDist(castOrigin, camDir, length);
    let directTargetHit = false;
    if (builds) {
      for (const bp of builds.pieces) {
        const box = buildPieceBox(bp);
        if (castOrigin.x >= box.minX && castOrigin.x <= box.maxX && castOrigin.y >= box.minY && castOrigin.y <= box.maxY && castOrigin.z >= box.minZ && castOrigin.z <= box.maxZ) continue;
        const tb = rayHitsBuildPiece(castOrigin, camDir, best, bp);
        if (tb !== null) {
          best = tb;
          directTargetHit = true;
        }
      }
    }
    for (const t of targets) {
      if (t.id === shooter.id || !t.player.alive) continue;
      const h = rayHitsCylinder(castOrigin, camDir, best, t.player.x, t.player.y, t.player.z, t.player.height, COMBAT_RULES.hitRadius);
      if (h) {
        best = h.t;
        directTargetHit = true;
      }
    }
    for (const v of vehicles) {
      const spec = VEHICLES[v.kind];
      const th = rayHitsVehicleOBB(castOrigin, camDir, best, v.car.x, v.air.y, v.car.z, v.car.yaw, spec.halfWidth, spec.height * 0.5, spec.halfLength);
      if (th !== null) {
        best = th;
        directTargetHit = true;
      }
    }
    for (const cop of cops) {
      if (cop.mode === 'wrecked') continue;
      const spec = VEHICLES.cruiser;
      const th = rayHitsVehicleOBB(castOrigin, camDir, best, cop.x, world.groundAt(cop.x, cop.z), cop.z, cop.yaw, spec.halfWidth, spec.height * 0.5, spec.halfLength);
      if (th !== null) {
        best = th;
        directTargetHit = true;
      }
    }
    if (world.malibu?.interiorProps) {
      const tp = rayHitInteriorProp(world.malibu.interiorProps, castOrigin, camDir, best);
      if (tp !== null) {
        best = tp.t;
        directTargetHit = true;
      }
    }
    if (extraShotClip) {
      const tr = extraShotClip(castOrigin, camDir, best);
      if (tr !== null && tr < best) {
        best = tr;
        directTargetHit = true;
      }
    }
    return { best, directTargetHit };
  };
  let aim: Vec3 = { x: castOrigin.x + camDir.x * range, y: castOrigin.y + camDir.y * range, z: castOrigin.z + camDir.z * range };
  let directTargetHit = false;
  for (const leg of sightLegs(castOrigin, camDir, range)) {
    const seen = look(leg.origin, leg.dir, leg.length);
    aim = { x: leg.origin.x + leg.dir.x * seen.best, y: leg.origin.y + leg.dir.y * seen.best, z: leg.origin.z + leg.dir.z * seen.best };
    directTargetHit = seen.directTargetHit;
    if (directTargetHit || seen.best < leg.length) break;
  }
  let { x: aimX, y: aimY, z: aimZ } = aim;
  const ahead = (aimX - origin.x) * camDir.x + (aimY - origin.y) * camDir.y + (aimZ - origin.z) * camDir.z;
  const minAhead = directTargetHit ? 0.35 : 2.2;
  if (ahead < minAhead) {
    const push = minAhead - ahead;
    aimX += camDir.x * push;
    aimY += camDir.y * push;
    aimZ += camDir.z * push;
  }
  const dx = aimX - origin.x;
  const dy = aimY - origin.y;
  const dz = aimZ - origin.z;
  const horiz = M.hypot(dx, dz) || 1e-4;
  return { origin, yaw: M.atan2(dx, dz), pitch: clamp(M.atan2(dy, horiz), -1.42, 1.42) };
}

export function computeShotSpread(
  weaponId: WeaponId,
  bloom: number,
  speed: number,
  ads: boolean,
  crouched: boolean,
  sliding: boolean,
  grounded: boolean,
): number {
  const def = WEAPONS[weaponId];
  const moveAdd = speed > 1 ? def.moveSpread : 0;
  const airAdd = !grounded ? def.moveSpread * COMBAT_RULES.airSpreadShare : 0;
  const crouchMult = crouched && !sliding && weaponId !== 'shotgun' ? COMBAT_RULES.crouchSpreadScale : 1;
  return (def.spread + bloom + moveAdd + airAdd) * crouchMult * (ads ? def.adsSpread : 1);
}

export function pelletSpreadOffset(
  pelletIndex: number,
  pelletCount: number,
  spread: number,
  rng: Rng,
): { readonly yaw: number; readonly pitch: number } {
  if (spread <= 0) return { yaw: 0, pitch: 0 };
  if (pelletCount <= 1) {
    const angle = rng.range(0, M.PI * 2);
    const radius = Math.sqrt(rng.next()) * spread;
    return { yaw: M.cos(angle) * radius, pitch: M.sin(angle) * radius };
  }
  if (pelletIndex === 0) {
    const angle = rng.range(0, M.PI * 2);
    const radius = rng.range(0, COMBAT_RULES.shotgunCenterShare) * spread;
    return { yaw: M.cos(angle) * radius, pitch: M.sin(angle) * radius };
  }
  const ringCount = pelletCount - 1;
  const sector = pelletIndex - 1;
  const angle = ((sector + rng.range(COMBAT_RULES.shotgunSectorJitterMin, COMBAT_RULES.shotgunSectorJitterMax)) / ringCount) * M.PI * 2;
  const radius = rng.range(COMBAT_RULES.shotgunRingMin, 1) * spread;
  return { yaw: M.cos(angle) * radius, pitch: M.sin(angle) * radius };
}

export function fireActorWeapon(
  shooter: CombatTarget,
  targets: readonly CombatTarget[],
  ads: boolean,
  bloom: number,
  world: World,
  rng: Rng,
  vehicles: readonly Vehicle[],
  cops: readonly Cop[],
  loot: LootState,
  onEliminated: (killerId: number, victimId: number) => void,
  events: SimEvent[],
  cameraAim?: CameraAimParams,
  builds: BuildState | null = null,
  extraShotClip: ((origin: Vec3, dir: Vec3, maxDist: number) => number | null) | null = null,
): boolean {
  const slot = activeWeapon(shooter.inv);
  if (!slot || shooter.inv.cooldown > 0 || shooter.inv.reloading > 0 || slot.mag <= 0) return false;
  const def = WEAPONS[slot.id];
  slot.mag--;
  shooter.inv.cooldown = def.interval;
  shooter.inv.using = null;

  const p = shooter.player;
  const aimed = cameraAim
    ? convergedAim(shooter, cameraAim, world, targets, vehicles, cops, builds, def.range, extraShotClip)
    : { origin: { x: p.x, y: p.y + (p.crouched ? 0.95 : 1.52), z: p.z }, yaw: p.yaw, pitch: p.pitch };
  const origin = aimed.origin;
  events.push({ kind: 'weapon-fired', actorId: shooter.id, weapon: slot.id, ox: origin.x, oy: origin.y, oz: origin.z, magRemaining: slot.mag, magCapacity: def.mag });
  const spreadBase = cameraAim?.spreadOverride ?? computeShotSpread(slot.id, bloom, M.hypot(p.vx, p.vz), ads, p.crouched, p.sliding, p.grounded);
  const cover: ShotCover = { storefront: null };
  let shatters: Map<Storefront, GlassImpact> | undefined;

  for (let pellet = 0; pellet < def.pellets; pellet++) {
    const off = pelletSpreadOffset(pellet, def.pellets, spreadBase, rng);
    const yaw = aimed.yaw + off.yaw;
    const pitch = clamp(aimed.pitch + off.pitch, -1.45, 1.45);
    const cp = M.cos(pitch);
    const dir: Vec3 = { x: M.sin(yaw) * cp, y: M.sin(pitch), z: M.cos(yaw) * cp };
    const wallDist = world.shotRayDist(origin, dir, def.range, cover);

    let bestDist = wallDist;
    let hitBuild: BuildPiece | null = null;
    if (builds && builds.pieces.length > 0) {
      let buildDist = Math.min(def.range, wallDist + COMBAT_RULES.buildTieEps);
      for (const bp of builds.pieces) {
        const tBuild = rayHitsBuildPiece(origin, dir, buildDist, bp);
        if (tBuild !== null) {
          buildDist = tBuild;
          hitBuild = bp;
        }
      }
      if (hitBuild && buildDist > wallDist + COMBAT_RULES.buildTieEps) hitBuild = null;
      if (hitBuild) bestDist = Math.min(wallDist, buildDist);
    }

    let hitRemote = false;
    if (extraShotClip) {
      const clipped = extraShotClip(origin, dir, bestDist);
      if (clipped !== null && clipped < bestDist) {
        bestDist = clipped;
        hitBuild = null;
        cover.storefront = null;
        hitRemote = true;
      }
    }

    let hitTarget: { readonly target: CombatTarget; readonly zone: 'head' | 'body' | 'legs' } | null = null;
    let hitVehicle: Vehicle | null = null;
    let hitCop: Cop | null = null;
    let hitProp: InteriorPropHit | null = null;

    for (const t of targets) {
      if (t.id === shooter.id || !t.player.alive) continue;
      const hit = rayHitsCylinder(origin, dir, bestDist, t.player.x, t.player.y, t.player.z, t.player.height, COMBAT_RULES.hitRadius);
      if (hit) {
        bestDist = hit.t;
        hitTarget = { target: t, zone: hit.zone };
        hitBuild = null;
        hitRemote = false;
      }
    }

    let vehicleLimit = vehicleRayLimit(bestDist, def.range, bestDist === wallDist && !hitBuild && !hitTarget && !hitRemote && !cover.storefront);
    for (const v of vehicles) {
      const spec = VEHICLES[v.kind];
      const tHit = rayHitsVehicleOBB(origin, dir, vehicleLimit, v.car.x, v.air.y, v.car.z, v.car.yaw, spec.halfWidth, spec.height * 0.5, spec.halfLength);
      if (tHit !== null) {
        bestDist = tHit;
        vehicleLimit = tHit;
        hitTarget = null;
        hitVehicle = v;
        hitCop = null;
        hitBuild = null;
        hitRemote = false;
      }
    }

    for (const cop of cops) {
      if (cop.mode === 'wrecked') continue;
      const spec = VEHICLES.cruiser;
      const tHit = rayHitsVehicleOBB(origin, dir, vehicleLimit, cop.x, world.groundAt(cop.x, cop.z), cop.z, cop.yaw, spec.halfWidth, spec.height * 0.5, spec.halfLength);
      if (tHit !== null) {
        bestDist = tHit;
        vehicleLimit = tHit;
        hitTarget = null;
        hitVehicle = null;
        hitCop = cop;
        hitBuild = null;
        hitRemote = false;
      }
    }

    const propReg = world.malibu?.interiorProps;
    if (propReg) {
      const ph = rayHitInteriorProp(propReg, origin, dir, bestDist);
      if (ph !== null) {
        bestDist = ph.t;
        hitProp = ph;
        hitTarget = null;
        hitVehicle = null;
        hitCop = null;
        hitBuild = null;
        hitRemote = false;
        cover.storefront = null;
      }
    }

    const tx = origin.x + dir.x * bestDist;
    const ty = origin.y + dir.y * bestDist;
    const tz = origin.z + dir.z * bestDist;
    const shatteredGlass =
      !hitTarget && !hitVehicle && !hitCop && !hitRemote && !hitBuild && !hitProp && cover.storefront === null && wallDist < def.range && world.malibu
        ? shatterGlassOnShot(world.malibu, origin, dir, bestDist, events, (d) => isDoorSkipped(world.malibu.storefronts, world.malibu.looseMotions, d, undefined, world.malibu.doors))
        : false;

    events.push({
      kind: 'shot',
      actorId: shooter.id,
      weapon: slot.id,
      ox: origin.x,
      oy: origin.y,
      oz: origin.z,
      tx,
      ty,
      tz,
      hitActorId: hitTarget ? hitTarget.target.id : null,
      headshot: hitTarget?.zone === 'head',
      impact: hitTarget ? 'actor' : hitVehicle || hitCop ? 'vehicle' : hitRemote ? 'remote' : hitProp || hitBuild || wallDist < def.range ? 'world' : 'range',
      vehicleLimit,
      hitStorefront: (cover.storefront !== null || shatteredGlass) && !hitTarget && !hitVehicle && !hitCop && !hitRemote && !hitBuild && !hitProp,
    });

    if (hitTarget) {
      const dmg = weaponDamageAt(slot.id, slot.rarity, bestDist, hitTarget.zone);
      const res = applyCombatDamage(
        shooter.id,
        shooter.name,
        hitTarget.target,
        dmg,
        def.name,
        false,
        vehicles,
        loot,
        onEliminated,
        events,
        origin.x,
        origin.z,
        false,
        world,
        hitTarget.zone === 'head',
        origin.y,
      );
      events.push({
        kind: 'hit',
        shooterId: shooter.id,
        targetId: hitTarget.target.id,
        damage: dmg,
        headshot: hitTarget.zone === 'head',
        shieldHit: res.shieldHit,
        shieldBroken: res.shieldBroken,
        kill: res.killed,
        x: tx,
        y: ty,
        z: tz,
      });
    } else if (hitBuild && builds) {
      const dmg = weaponDamageAt(slot.id, slot.rarity, bestDist, 'body');
      const broken = damageBuildPiece(builds, hitBuild.id, dmg, world);
      events.push({ kind: 'build-hit', shooterId: shooter.id, pieceId: hitBuild.id, damage: dmg, x: tx, y: ty, z: tz, broken });
      if (broken) events.push({ kind: 'build-broken', pieceId: hitBuild.id });
    } else if (hitVehicle) {
      const dmg = weaponDamageAt(slot.id, slot.rarity, bestDist, 'body');
      strikeWorldPoint(hitVehicle.car, hitVehicle.air.y, tx, ty, tz, dmg);
      const destroyed = damageVehicle(hitVehicle, dmg);
      events.push({ kind: 'vehicle-hit', shooterId: shooter.id, vehicleId: hitVehicle.id, copId: null, damage: dmg, x: tx, y: ty, z: tz, destroyed });
      if (destroyed) detonateVehicle(hitVehicle, origin.x, origin.z, shooter, { vehicles, targets, world, loot, onEliminated, events });
    } else if (hitCop) {
      const dmg = weaponDamageAt(slot.id, slot.rarity, bestDist, 'body');
      hitCop.health = Math.max(0, hitCop.health - dmg / 40);
      const destroyed = hitCop.health <= 0;
      if (destroyed) {
        hitCop.mode = 'wrecked';
        hitCop.speed = 0;
        hitCop.wreckSeconds = 25;
      }
      strikeWorldPoint(hitCop, world.groundAt(hitCop.x, hitCop.z), tx, ty, tz, dmg);
      events.push({ kind: 'vehicle-hit', shooterId: shooter.id, vehicleId: -1, copId: hitCop.id, damage: dmg, x: tx, y: ty, z: tz, destroyed });
      if (destroyed) events.push({ kind: 'cop-wrecked', x: hitCop.x, y: world.groundAt(hitCop.x, hitCop.z), z: hitCop.z });
    } else if (hitProp && propReg) {
      const dmg = weaponDamageAt(slot.id, slot.rarity, bestDist, 'body');
      const res = damageInteriorProp(propReg, hitProp.id, dmg, dir.x, dir.y, dir.z, shooter.id);
      if (res.hit) {
        events.push({
          kind: 'interior-prop-hit',
          shooterId: shooter.id,
          propId: hitProp.id,
          propKind: res.kind,
          behavior: res.behavior,
          damage: dmg,
          x: tx,
          y: ty,
          z: tz,
          shattered: res.shattered,
          detonated: res.detonated,
        });
        if (res.detonated) {
          const blast = propBlastSpec(res.kind);
          events.push({
            kind: 'interior-prop-explode',
            propId: hitProp.id,
            propKind: res.kind,
            attackerId: shooter.id,
            x: res.x,
            y: res.y,
            z: res.z,
            radius: blast.radius,
          });
          blastInteriorProps(propReg, res.x, res.y, res.z, blast.radius, blast.impulse, blast.damage, shooter.id, hitProp.id);
          blastWorldDoors(world.malibu, res.x, res.y, res.z, blast.radius, events);
          for (const t of targets) {
            if (!t.player.alive || t.player.recovery > 0) continue;
            const d = M.hypot(M.hypot(t.player.x - res.x, t.player.z - res.z), t.player.y + 0.9 - res.y);
            const bDmg = Math.round(fragDamageFalloff(d, blast.radius, blast.damage));
            if (bDmg <= 0) continue;
            const bRes = applyCombatDamage(
              shooter.id, shooter.name, t, bDmg, 'Explosion', false, vehicles, loot, onEliminated, events,
              res.x, res.z, false, world, false, res.y,
            );
            if (t.player.mode.kind === 'on-foot') {
              const bx = t.player.x - res.x;
              const bz = t.player.z - res.z;
              const hd = M.hypot(bx, bz);
              const share = Math.max(0.25, 1 - d / blast.radius);
              launchPlayerRagdoll(
                t.player,
                (hd > 1e-3 ? bx / hd : 0) * 9.5 * share,
                4.8 * share,
                (hd > 1e-3 ? bz / hd : 1) * 9.5 * share,
                bRes.killed ? 2.2 : 1.1,
              );
            }
          }
          for (const v of vehicles) {
            if (v.hp <= 0) continue;
            const vd = M.hypot(M.hypot(v.car.x - res.x, v.car.z - res.z), v.air.y + 0.7 - res.y);
            const vDmg = Math.round(fragDamageFalloff(vd, blast.radius, INTERIOR_PROP_BLAST.vehicleDamage));
            if (vDmg <= 0) continue;
            const destroyed = damageVehicle(v, vDmg);
            events.push({ kind: 'vehicle-hit', shooterId: shooter.id, vehicleId: v.id, copId: null, damage: vDmg, x: v.car.x, y: v.air.y + 0.8, z: v.car.z, destroyed });
            if (destroyed) detonateVehicle(v, res.x, res.z, shooter, { vehicles, targets, world, loot, onEliminated, events });
          }
          for (const cop of cops) {
            if (cop.mode === 'wrecked') continue;
            const cd = M.hypot(cop.x - res.x, cop.z - res.z);
            const cDmg = Math.round(fragDamageFalloff(cd, blast.radius, INTERIOR_PROP_BLAST.vehicleDamage));
            if (cDmg <= 0) continue;
            cop.health = Math.max(0, cop.health - Math.max(1, Math.round(cDmg / INTERIOR_PROP_BLAST.copDamageDivisor)));
            const destroyed = cop.health <= 0;
            if (destroyed) { cop.mode = 'wrecked'; cop.speed = 0; cop.wreckSeconds = 0; }
            const cy = world.groundAt(cop.x, cop.z);
            events.push({ kind: 'vehicle-hit', shooterId: shooter.id, vehicleId: -1, copId: cop.id, damage: cDmg, x: cop.x, y: cy + 0.8, z: cop.z, destroyed });
            if (destroyed) events.push({ kind: 'cop-wrecked', x: cop.x, y: cy, z: cop.z });
          }
          if (builds) {
            for (let bi = builds.pieces.length - 1; bi >= 0; bi--) {
              const bp = builds.pieces[bi];
              if (!bp) continue;
              const bd = M.hypot(M.hypot(bp.x - res.x, bp.z - res.z), bp.y + 1.2 - res.y);
              const bpDmg = Math.round(fragDamageFalloff(bd, blast.radius, INTERIOR_PROP_BLAST.buildDamage));
              if (bpDmg <= 0) continue;
              const broken = damageBuildPiece(builds, bp.id, bpDmg, world);
              events.push({ kind: 'build-hit', shooterId: shooter.id, pieceId: bp.id, damage: bpDmg, x: bp.x, y: bp.y + 1.2, z: bp.z, broken });
              if (broken) events.push({ kind: 'build-broken', pieceId: bp.id });
            }
          }
        }
      }
    } else if (cover.storefront && !shatters?.has(cover.storefront)) {
      const pane = cover.storefront;
      const speed = STOREFRONT.shotShardSpeed;
      (shatters ??= new Map()).set(pane, {
        u: (tx - pane.x) * pane.nz - (tz - pane.z) * pane.nx,
        y: ty,
        inwardSpeed: Math.abs(dir.x * pane.nx + dir.z * pane.nz) * speed,
        lateralSpeed: (dir.x * pane.nz - dir.z * pane.nx) * speed,
      });
    }
  }
  if (shatters) {
    for (const [pane, impact] of shatters) pane.impact = impact;
    world.phys?.syncStorefronts();
  }
  return true;
}
