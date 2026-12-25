import { M } from './dmath.ts';
import { clamp } from './math.ts';
import { MOVE, type PlayerState } from './player.ts';
import type { Rng } from './rng.ts';
import { canSee } from './sight.ts';
import { roadSample } from './world/roads.ts';
import type { World } from './world.ts';

export const BOT_NAMES: readonly string[] = [
  'Surfer99', 'PCH_Drift', 'LatigoKid', 'PierSniper', 'MalibuGhost', 'SunsetAce',
  'HarborWolf', 'TopangaFox', 'CanyonRun', 'CoastViper', 'WaveRider', 'CivicHero',
  'ZumaBreeze', 'PointDume', 'CorralLocal', 'PierStroller', 'KananCruiser', 'ElMatador',
  'PalmRunner', 'CoveWalker', 'BluffDrifter', 'BeachBum', 'BayWatch90', 'SolsticeKid',
];

export const CITY_LOCAL_TUNE = {
  provokedDurationSeconds: 32,
  provokedKeepSeconds: 18,
  gunshotProvokeRange: 62,
  attackProvokeRange: 44,
  peacefulPauseMin: 2.0,
  peacefulPauseMax: 5.2,
  peacefulArriveMetres: 4.2,
  peacefulGoalJitter: 7,
  strollMinDist: 16,
  strollMaxDist: 165,
  spawnClearStartMetres: 14,
  sidewalkStepMetres: 56,
  pierStepMetres: 32,
  sidewalkOffsetExtra: 2.15,
  coreMinX: -460,
  coreMaxX: 560,
  coreMinZ: -260,
  coreMaxZ: 580,
  parkRingMetres: 15,
  pauseGestureThreshold: 0.45,
  lieSeconds: 8,
  watchedLieSeconds: 30,
  bodySeenMetres: 30,
  respawnSeenMetres: 45,
  spotsPerTry: 6,
  behindShare: 0.3,
  behindMetres: 6,
} as const;

export interface LocalAnchor {
  readonly x: number;
  readonly z: number;
}

export interface ProvokableBot {
  readonly player: { readonly x: number; readonly z: number; readonly alive: boolean; gesture: 'dance' | 'talk' | 'fold' | null };
  provokedTimer: number;
  peacefulPause: number;
  alertTimer: number;
  cachedTargetId: number | null;
  hasLastSeen: boolean;
  burstWeapon: string | null;
  burstPausing: boolean;
}

export function isBotHostile(bot: { readonly provokedTimer: number }, freeroam: boolean): boolean {
  return !freeroam || bot.provokedTimer > 0;
}

export function provokeBotWithAlert<T extends ProvokableBot>(
  bot: T,
  fromX: number,
  fromZ: number,
  onAlert: (target: T, x: number, z: number) => void,
): void {
  bot.provokedTimer = Math.max(bot.provokedTimer, CITY_LOCAL_TUNE.provokedDurationSeconds);
  bot.peacefulPause = 0;
  bot.player.gesture = null;
  onAlert(bot, fromX, fromZ);
}

export function provokeNearbyBots<T extends ProvokableBot>(
  bots: readonly T[],
  x: number,
  z: number,
  range: number,
  onAlert: (target: T, fromX: number, fromZ: number) => void,
): number {
  let count = 0;
  for (const bot of bots) {
    if (!bot.player.alive) continue;
    if (M.hypot(bot.player.x - x, bot.player.z - z) > range) continue;
    provokeBotWithAlert(bot, x, z, onAlert);
    count++;
  }
  return count;
}

export function calmAllBots<T extends ProvokableBot>(
  bots: readonly T[],
  clearRetreat: (bot: T) => void,
): void {
  for (const bot of bots) {
    bot.provokedTimer = 0;
    bot.alertTimer = 0;
    bot.cachedTargetId = null;
    bot.hasLastSeen = false;
    bot.burstWeapon = null;
    bot.burstPausing = false;
    clearRetreat(bot);
  }
}

export function collectCityLocalAnchors(
  world: World,
  isClear: (x: number, z: number) => boolean,
): LocalAnchor[] {
  const anchors: LocalAnchor[] = [];
  const start = world.map.playerSpawns[0] ?? { x: 0, z: 220 };
  const tryPush = (x: number, z: number): void => {
    if (
      x < CITY_LOCAL_TUNE.coreMinX ||
      x > CITY_LOCAL_TUNE.coreMaxX ||
      z < CITY_LOCAL_TUNE.coreMinZ ||
      z > CITY_LOCAL_TUNE.coreMaxZ
    ) return;
    if (M.hypot(x - start.x, z - start.z) < CITY_LOCAL_TUNE.spawnClearStartMetres) return;
    if (!isClear(x, z)) return;
    anchors.push({ x, z });
  };

  for (const road of world.malibu.roads) {
    if (road.kind !== 'street' && road.kind !== 'pier') continue;
    const step = road.kind === 'pier' ? CITY_LOCAL_TUNE.pierStepMetres : CITY_LOCAL_TUNE.sidewalkStepMetres;
    const offset = road.halfWidth + CITY_LOCAL_TUNE.sidewalkOffsetExtra;
    for (let s = step * 0.5; s < road.length - 18; s += step) {
      const sample = roadSample(road, Math.round(s / road.spacing));
      const side = Math.floor(s / step) % 2 === 0 ? 1 : -1;
      tryPush(sample.x + sample.nx * offset * side, sample.z + sample.nz * offset * side);
      tryPush(sample.x - sample.nx * offset * side, sample.z - sample.nz * offset * side);
    }
  }

  for (const [px, pz] of world.malibu.map.parks) {
    const r = CITY_LOCAL_TUNE.parkRingMetres;
    tryPush(px + r, pz + r * 0.5);
    tryPush(px - r, pz - r * 0.5);
    tryPush(px + r * 0.4, pz - r);
    tryPush(px - r * 0.4, pz + r);
  }

  if (anchors.length === 0) {
    for (let i = 1; i < world.map.playerSpawns.length; i++) {
      const sp = world.map.playerSpawns[i];
      if (sp) anchors.push({ x: sp.x, z: sp.z });
    }
  }
  return anchors;
}

export function pickNearbyLocalAnchor(
  anchors: readonly LocalAnchor[],
  x: number,
  z: number,
  rng: Rng,
): LocalAnchor | null {
  if (anchors.length === 0) return null;
  const near: LocalAnchor[] = [];
  for (const a of anchors) {
    const d = M.hypot(a.x - x, a.z - z);
    if (d >= CITY_LOCAL_TUNE.strollMinDist && d <= CITY_LOCAL_TUNE.strollMaxDist) near.push(a);
  }
  const pool = near.length > 0 ? near : anchors;
  return pool[rng.int(0, pool.length)] ?? pool[0] ?? null;
}

export type BotSpotWorldQuery = Pick<World, 'groundAt' | 'isDeepWater' | 'blockedAt' | 'pushCircleOut' | 'map'>;

export function pickOpenStrafeDir(
  world: Pick<World, 'groundAt' | 'isDeepWater' | 'blockedAt' | 'pushCircleOut'>,
  x: number,
  y: number,
  z: number,
  yaw: number,
  height: number,
  preferred: 1 | -1,
  probe: number,
  clearRadius: number,
  bottomLift: number,
): 1 | -1 {
  const sinY = M.sin(yaw);
  const cosY = M.cos(yaw);
  const isOpen = (dir: 1 | -1): boolean => {
    const px = x - cosY * dir * probe;
    const pz = z + sinY * dir * probe;
    if (world.isDeepWater(px, pz)) return false;
    const bottom = Math.max(y, world.groundAt(px, pz)) + bottomLift;
    if (world.blockedAt(px, bottom, pz, height)) return false;
    return world.pushCircleOut(px, pz, clearRadius, bottom, height) === null;
  };
  if (isOpen(preferred)) return preferred;
  const alt: 1 | -1 = preferred === 1 ? -1 : 1;
  return isOpen(alt) ? alt : preferred;
}

export function isClearSpot(
  world: Pick<World, 'groundAt' | 'isDeepWater' | 'blockedAt' | 'pushCircleOut'>,
  x: number,
  z: number,
  clearRadius: number,
  bottomLift: number,
): boolean {
  if (world.isDeepWater(x, z)) return false;
  const groundY = world.groundAt(x, z);
  const bottom = groundY + bottomLift;
  if (world.blockedAt(x, bottom, z, MOVE.standHeight)) return false;
  return world.pushCircleOut(x, z, clearRadius, bottom, MOVE.standHeight) === null;
}

export function pickClearSpot(
  world: BotSpotWorldQuery,
  anchorX: number,
  anchorZ: number,
  jitter: number,
  rng: Rng,
  tries: number,
  edgePad: number,
  clearRadius: number,
  bottomLift: number,
): readonly [number, number] {
  const limit = world.map.playableHalf - edgePad;
  for (let attempt = 0; attempt < tries; attempt++) {
    const x = clamp(anchorX + rng.range(-jitter, jitter), -limit, limit);
    const z = clamp(anchorZ + rng.range(-jitter, jitter), -limit, limit);
    if (isClearSpot(world, x, z, clearRadius, bottomLift)) return [x, z];
  }
  const clampedX = clamp(anchorX, -limit, limit);
  const clampedZ = clamp(anchorZ, -limit, limit);
  if (isClearSpot(world, clampedX, clampedZ, clearRadius, bottomLift)) return [clampedX, clampedZ];
  for (const s of world.map.playerSpawns) {
    if (isClearSpot(world, s.x, s.z, clearRadius, bottomLift)) return [s.x, s.z];
  }
  return [clampedX, clampedZ];
}

export function pickRespawnSpot<T extends { readonly x: number; readonly z: number }>(
  spawns: readonly T[],
  avoid: readonly { readonly x: number; readonly z: number }[],
  startIndex: number,
  minHumanDist: number,
): T | null {
  if (spawns.length === 0) return null;
  const start = ((startIndex % spawns.length) + spawns.length) % spawns.length;
  let bestSpot = spawns[start] ?? spawns[0] ?? null;
  let bestMinDist = -1;
  for (let offset = 0; offset < spawns.length; offset++) {
    const spot = spawns[(start + offset) % spawns.length];
    if (!spot) continue;
    let minDist = Number.POSITIVE_INFINITY;
    for (const pt of avoid) {
      const d = M.hypot(spot.x - pt.x, spot.z - pt.z);
      if (d < minDist) minDist = d;
    }
    if (minDist >= minHumanDist) return spot;
    if (minDist > bestMinDist) {
      bestMinDist = minDist;
      bestSpot = spot;
    }
  }
  return bestSpot;
}

type Watcher = Pick<PlayerState, 'x' | 'y' | 'z' | 'yaw' | 'mode'>;
type SightWorld = Pick<World, 'groundAt' | 'shotRayDist'>;

export function turnedAway(viewer: LocalAnchor & { readonly yaw: number }, at: LocalAnchor): boolean {
  const dx = at.x - viewer.x, dz = at.z - viewer.z, gap = M.hypot(dx, dz);
  return gap > CITY_LOCAL_TUNE.behindMetres && dx * M.sin(viewer.yaw) + dz * M.cos(viewer.yaw) < -gap * CITY_LOCAL_TUNE.behindShare;
}

export function canClearBody(world: SightWorld, body: LocalAnchor, downSeconds: number, watchers: readonly Watcher[]): boolean {
  if (downSeconds < CITY_LOCAL_TUNE.lieSeconds) return false;
  return watchers.every((w) => !canSee(world, w, body, { always: CITY_LOCAL_TUNE.bodySeenMetres })
    || downSeconds >= CITY_LOCAL_TUNE.watchedLieSeconds && w.mode.kind === 'on-foot' && turnedAway(w, body));
}

export function hiddenSpots<T extends LocalAnchor>(world: SightWorld, spots: readonly T[], watchers: readonly Watcher[], start: number): T[] {
  const hidden: T[] = [];
  for (let i = 0; i < Math.min(CITY_LOCAL_TUNE.spotsPerTry, spots.length); i++) {
    const spot = spots[(start + i) % spots.length];
    if (spot && !watchers.some((w) => canSee(world, w, spot, { always: CITY_LOCAL_TUNE.respawnSeenMetres }))) hidden.push(spot);
  }
  return hidden;
}

const localAnchorCache = new WeakMap<World, readonly LocalAnchor[]>();

export function cityLocalAnchorsFor(
  world: World,
  clearRadius: number,
  bottomLift: number,
): readonly LocalAnchor[] {
  const cached = localAnchorCache.get(world);
  if (cached) return cached;
  const built = collectCityLocalAnchors(world, (x, z) => isClearSpot(world, x, z, clearRadius, bottomLift));
  localAnchorCache.set(world, built);
  return built;
}
