import { buildPieceBox, rayHitsBuildPiece, type BuildState } from './building.ts';
import { M } from './dmath.ts';
import { FOOT_VIEW, footViewPivot } from './foot-view.ts';
import type { Inventory } from './inventory.ts';
import { clamp } from './math.ts';
import type { PlayerState } from './player.ts';
import type { Rng } from './rng.ts';
import type { Vec3 } from './vec.ts';
import type { Vehicle } from './vehicles.ts';
import { WEAPONS, type WeaponId } from './weapons.ts';
import { rayHitInteriorProp } from './world/interior-props.ts';
import type { Cop } from './world/police.ts';
import { sightLegs } from './world/relief.ts';
import { VEHICLES } from './world/vehicle-contact.ts';
import type { World } from './world.ts';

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

export interface CameraAimParams {
  readonly shoulderLeft: boolean;
  readonly recoilPitch?: number;
  readonly recoilYaw?: number;
  readonly spreadOverride?: number;
}

export function convergedAim(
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
