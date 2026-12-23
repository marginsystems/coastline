import { clamp } from '../sim/math.ts';
import { fragDamageFalloff, THROWABLE_DEFS, type ThrowableKind } from '../sim/throwables.ts';
import { WORLD_EVENTS, type WorldEventMarker } from '../sim/world-events.ts';
import type { Vec3 } from '../sim/vec.ts';
import type { WaypointTarget } from './hud/combat-indicators.ts';
import type { MapDot } from './hud/world-hud.ts';

export const EVENT_WAYPOINT = { withinMetres: 250 } as const;

export const CONVOY_COMBAT = {
  halfLength: 3.4,
  halfWidth: 1.25,
  height: 2.4,
  centerLift: 1.15,
  rayEps: 1e-6,
  throwableHullPadding: 2.2,
  fragDamageScale: 1.25,
  empHullDamage: 35,
  ramRadius: 4.5,
  ramMinSpeed: 9.0,
  ramDamagePerMps: 3.2,
  ramMinDamage: 24,
  ramMaxDamage: 95,
  ramCooldownSeconds: 0.9,
} as const;

export interface ConvoyRayHit {
  readonly t: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface ConvoyThrowableHit {
  readonly damage: number;
  readonly empStallSeconds: number;
}

export function rayHitsConvoy(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  marker: WorldEventMarker | null,
  groundY: number,
): ConvoyRayHit | null {
  if (!marker || marker.phase !== 'active' || marker.kind !== 'armored-convoy' || maxDist <= 0) return null;
  const sinY = Math.sin(marker.convoyYaw);
  const cosY = Math.cos(marker.convoyYaw);
  const rx = origin.x - marker.x;
  const ry = origin.y - (groundY + CONVOY_COMBAT.height * 0.5);
  const rz = origin.z - marker.z;

  const lx = rx * cosY - rz * sinY;
  const lz = rx * sinY + rz * cosY;
  const dlx = dir.x * cosY - dir.z * sinY;
  const dlz = dir.x * sinY + dir.z * cosY;

  const halfY = CONVOY_COMBAT.height * 0.5;
  const mins: readonly [number, number, number] = [-CONVOY_COMBAT.halfWidth, -halfY, -CONVOY_COMBAT.halfLength];
  const maxs: readonly [number, number, number] = [CONVOY_COMBAT.halfWidth, halfY, CONVOY_COMBAT.halfLength];
  const ro: readonly [number, number, number] = [lx, ry, lz];
  const rd: readonly [number, number, number] = [dlx, dir.y, dlz];

  let tMin = 0;
  let tMax = maxDist;
  for (let i = 0; i < 3; i++) {
    const o = ro[i] ?? 0;
    const d = rd[i] ?? 0;
    const mn = mins[i] ?? 0;
    const mx = maxs[i] ?? 0;
    if (Math.abs(d) < CONVOY_COMBAT.rayEps) {
      if (o < mn || o > mx) return null;
    } else {
      let t1 = (mn - o) / d;
      let t2 = (mx - o) / d;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return null;
    }
  }
  if (tMin < 0 || tMin > maxDist) return null;
  return {
    t: tMin,
    x: origin.x + dir.x * tMin,
    y: origin.y + dir.y * tMin,
    z: origin.z + dir.z * tMin,
  };
}

export function throwableHitsConvoy(
  throwable: ThrowableKind,
  x: number,
  y: number,
  z: number,
  radius: number,
  marker: WorldEventMarker | null,
  groundY: number,
): ConvoyThrowableHit {
  if (!marker || marker.phase !== 'active' || marker.kind !== 'armored-convoy' || throwable === 'smoke') {
    return { damage: 0, empStallSeconds: 0 };
  }
  const dx = marker.x - x;
  const dy = groundY + CONVOY_COMBAT.centerLift - y;
  const dz = marker.z - z;
  const dist = Math.hypot(dx, dy, dz);
  const reach = Math.max(0, radius) + CONVOY_COMBAT.throwableHullPadding;
  if (dist >= reach) return { damage: 0, empStallSeconds: 0 };

  if (throwable === 'emp') {
    return {
      damage: CONVOY_COMBAT.empHullDamage,
      empStallSeconds: WORLD_EVENTS.convoy.stallSeconds,
    };
  }
  const effectiveDist = Math.max(0, dist - CONVOY_COMBAT.throwableHullPadding);
  const raw = fragDamageFalloff(effectiveDist, Math.max(1, radius), THROWABLE_DEFS.frag.maxVehicleDamage);
  return {
    damage: Math.round(raw * CONVOY_COMBAT.fragDamageScale),
    empStallSeconds: 0,
  };
}

export function computeConvoyRamDamage(
  carX: number,
  carZ: number,
  carSpeed: number,
  marker: WorldEventMarker | null,
): number {
  if (!marker || marker.phase !== 'active' || marker.kind !== 'armored-convoy') return 0;
  if (!Number.isFinite(carSpeed) || carSpeed < CONVOY_COMBAT.ramMinSpeed) return 0;
  const dist = Math.hypot(carX - marker.x, carZ - marker.z);
  if (dist > CONVOY_COMBAT.ramRadius) return 0;
  return Math.round(clamp(carSpeed * CONVOY_COMBAT.ramDamagePerMps, CONVOY_COMBAT.ramMinDamage, CONVOY_COMBAT.ramMaxDamage));
}

export function worldEventMapDot(marker: WorldEventMarker | null): MapDot | null {
  if (!marker || (marker.phase !== 'announce' && marker.phase !== 'active')) return null;
  return {
    x: marker.x,
    z: marker.z,
    kind: 'event',
    flash: true,
    pinToRim: true,
  };
}

export function worldEventWaypoint(marker: WorldEventMarker | null, groundY: number, distance: number): WaypointTarget | null {
  if (distance > EVENT_WAYPOINT.withinMetres) return null;
  if (!marker || (marker.phase !== 'announce' && marker.phase !== 'active')) return null;
  const short =
    marker.kind === 'king-of-the-pier'
      ? 'PIER EVENT'
      : marker.kind === 'armored-convoy'
        ? 'CONVOY'
        : 'VAULT HEIST';
  return {
    kind: 'event',
    label: marker.phase === 'announce' ? `SOON · ${short}` : short,
    x: marker.x,
    y: groundY,
    z: marker.z,
  };
}
