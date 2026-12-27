import {
  archetypeBurstTiming,
  archetypeLoadoutFor,
  beginBotRetreat,
  BOT_TACTICS,
  clearBotRetreat,
  createBotTacticalState,
  decideBotThrowable,
  noteBotDamaged,
  pickStrollGoal,
  pickTacticalRetreatSpot,
  shouldBotRetreatToHeal,
  standsOnRoad,
  wayOffRoad,
  tickBotTacticalState,
  tuneWeaponRangeForArchetype,
  type BotTacticalState,
  type BotThrowableDecision,
} from './bot-tactics.ts';
import {
  BOT_NAMES,
  calmAllBots,
  CITY_LOCAL_TUNE,
  cityLocalAnchorsFor,
  isBotHostile,
  isClearSpot,
  pickClearSpot,
  pickOpenStrafeDir as pickOpenStrafeDirInWorld,
  pickRespawnSpot,
  provokeBotWithAlert,
  provokeNearbyBots,
  type BotSpotWorldQuery,
} from './city-locals.ts';
import { rayHitsBuildPiece, type BuildState } from './building.ts';
import { rayHitsVehicleOBB } from './combat.ts';
import { M } from './dmath.ts';
import { clamp, wrapAngle } from './math.ts';
import { BTN, type InputFrame } from './input.ts';
import { activeWeapon, createInventory, giveFreeroamLoadout, type Inventory } from './inventory.ts';
import { createPlayerState, MOVE, placePlayerOnFoot, type PlayerState } from './player.ts';
import type { Rng } from './rng.ts';
import type { LootState } from './loot.ts';
import { isSegmentBlockedBySmoke, type SmokeCloud } from './throwables.ts';
import type { Vehicle } from './vehicles.ts';
import { VEHICLES } from './world/vehicle-contact.ts';
import { outsideZone, type ZoneState } from './zone.ts';
import { WEAPONS, type Rarity, type WeaponId } from './weapons.ts';
import type { BoxCollider, World } from './world.ts';

export { BOT_NAMES, CITY_LOCAL_TUNE, isBotHostile, type BotSpotWorldQuery } from './city-locals.ts';

export const BOT_LOADOUTS: readonly (readonly [WeaponId, WeaponId])[] = [
  ['ar', 'shotgun'],
  ['smg', 'sniper'],
  ['ar', 'smg'],
  ['sniper', 'shotgun'],
];

export const BOT_TUNE = {
  sightRange: 85,
  engageRange: 64,
  closeSwapRange: 13,
  farSwapRange: 22,
  thinkInterval: 0.3,
  strafeFlipSeconds: 1.4,
  strafeProbeMetres: 1.35,
  aimJitter: 0.085,
  healThresholdHp: 48,
  healCooldownSeconds: 9,
  healAmount: 25,
  disengageRange: 28,
  alertDurationSeconds: 5,
  flankAlertSeconds: 3.8,
  alertArrivalMetres: 8,
  freeroamDropChance: 0.65,
  freeroamDropJitter: 10,
  freeroamSpawnJitter: 16,
  clearSightSkipDot: -3.5,
  clearSightReachPad: 4.5,
  respawnMinHumanDist: 45,
  rareLoadoutChance: 0.16,
  uncommonLoadoutChance: 0.46,
  spawnJitter: 18,
  spawnEdgePad: 30,
  spawnJitterTries: 12,
  spawnClearRadius: 0.45,
  spawnClearBottomLift: 0.15,
  goalClearTries: 6,
  initialBurstSeconds: 0.85,
  panicCloseRange: 8,
  longRangeBurstScaleFrom: 34,
  longRangePauseMult: 1.35,
  pushSprintPad: 6,
  stuckCheckMinGoalDist: 3.5,
  stuckMinMoveMetres: 0.35,
  stuckRepickSeconds: 1.5,
  aheadProbeMetres: 1.1,
  aheadProbeLift: 0.3,
  goalStopMetres: 2.5,
} as const;

export interface BotWeaponProfile {
  readonly preferredMin: number;
  readonly preferredMax: number;
  readonly burstMin: number;
  readonly burstMax: number;
  readonly pauseMin: number;
  readonly pauseMax: number;
  readonly crouchAim: boolean;
}

export const BOT_WEAPON_PROFILES: Readonly<Record<WeaponId, BotWeaponProfile>> = {
  ar: { preferredMin: 14, preferredMax: 34, burstMin: 0.55, burstMax: 1.0, pauseMin: 0.24, pauseMax: 0.44, crouchAim: false },
  smg: { preferredMin: 7, preferredMax: 20, burstMin: 0.75, burstMax: 1.2, pauseMin: 0.2, pauseMax: 0.36, crouchAim: false },
  shotgun: { preferredMin: 4, preferredMax: 12, burstMin: 1.1, burstMax: 1.5, pauseMin: 0.15, pauseMax: 0.25, crouchAim: false },
  sniper: { preferredMin: 24, preferredMax: 60, burstMin: 0.9, burstMax: 1.4, pauseMin: 0.32, pauseMax: 0.55, crouchAim: true },
} as const;

export function pickOpenStrafeDir(
  world: Pick<World, 'groundAt' | 'isDeepWater' | 'blockedAt' | 'pushCircleOut'>,
  x: number,
  y: number,
  z: number,
  yaw: number,
  height: number,
  preferred: 1 | -1,
): 1 | -1 {
  return pickOpenStrafeDirInWorld(
    world, x, y, z, yaw, height, preferred,
    BOT_TUNE.strafeProbeMetres, BOT_TUNE.spawnClearRadius, BOT_TUNE.spawnClearBottomLift,
  );
}

export function isClearBotSpot(
  world: Pick<World, 'groundAt' | 'isDeepWater' | 'blockedAt' | 'pushCircleOut'>,
  x: number,
  z: number,
): boolean {
  return isClearSpot(world, x, z, BOT_TUNE.spawnClearRadius, BOT_TUNE.spawnClearBottomLift);
}

export function pickClearBotSpot(
  world: BotSpotWorldQuery,
  anchorX: number,
  anchorZ: number,
  jitter: number,
  rng: Rng,
  tries: number = BOT_TUNE.spawnJitterTries,
): readonly [number, number] {
  return pickClearSpot(
    world, anchorX, anchorZ, jitter, rng, tries,
    BOT_TUNE.spawnEdgePad, BOT_TUNE.spawnClearRadius, BOT_TUNE.spawnClearBottomLift,
  );
}

function rollBotRarity(rng: Rng): Rarity {
  const v = rng.next();
  if (v < BOT_TUNE.rareLoadoutChance) return 'rare';
  if (v < BOT_TUNE.uncommonLoadoutChance) return 'uncommon';
  return 'common';
}

export function giveBotFreeroamLoadout(inv: Inventory, loadoutIndex: number, rng: Rng): void {
  giveFreeroamLoadout(inv);
  const idx = ((loadoutIndex % BOT_LOADOUTS.length) + BOT_LOADOUTS.length) % BOT_LOADOUTS.length;
  const pair = BOT_LOADOUTS[idx] ?? BOT_LOADOUTS[0];
  if (!pair) return;
  const [primary, secondary] = pair;
  inv.slots = [
    { id: primary, rarity: rollBotRarity(rng), mag: WEAPONS[primary].mag },
    { id: secondary, rarity: rollBotRarity(rng), mag: WEAPONS[secondary].mag },
  ];
  inv.activeSlot = 1;
  inv.lastWeaponSlot = 0;
}

export function pickBotRespawnSpot<T extends { readonly x: number; readonly z: number }>(
  spawns: readonly T[],
  avoid: readonly { readonly x: number; readonly z: number }[],
  startIndex: number,
): T | null {
  return pickRespawnSpot(spawns, avoid, startIndex, BOT_TUNE.respawnMinHumanDist);
}

export interface BotActor {
  readonly id: number;
  readonly name: string;
  readonly player: PlayerState;
  readonly inv: Inventory;
  kills: number;
  thinkTimer: number;
  strafeDir: 1 | -1;
  strafeTimer: number;
  goalX: number;
  goalZ: number;
  aimErrorYaw: number;
  aimErrorPitch: number;
  alertTimer: number;
  alertX: number;
  alertZ: number;
  provokedTimer: number;
  peacefulPause: number;
  healCooldown: number;
  cachedTargetId: number | null;
  lastSeenX: number;
  lastSeenZ: number;
  hasLastSeen: boolean;
  burstWeapon: WeaponId | null;
  burstTimer: number;
  burstPausing: boolean;
  progressX: number;
  progressZ: number;
  stuckTimer: number;
  readonly tactics: BotTacticalState;
  readonly skill: number;
  downSeconds?: number;
  bodyCleared?: boolean;
}

export interface TargetView {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx?: number;
  readonly vz?: number;
  readonly driving?: boolean;
  readonly alive: boolean;
  readonly chute: string;
  readonly isBot?: boolean;
}

export interface BotContext {
  readonly freeroam: boolean;
  readonly vehicles?: readonly Vehicle[];
  readonly builds?: BuildState | null;
  readonly solids?: readonly BoxCollider[];
  readonly dropSites?: readonly { readonly x: number; readonly z: number }[];
  readonly smokeClouds?: readonly SmokeCloud[];
  readonly globalThrowCooldown?: number;
  readonly onThrow?: (decision: BotThrowableDecision) => void;
}

export function alertBot(bot: BotActor, fromX: number, fromZ: number): void {
  bot.alertTimer = BOT_TUNE.alertDurationSeconds;
  bot.alertX = fromX;
  bot.alertZ = fromZ;
  bot.thinkTimer = 0;
  noteBotDamaged(bot.tactics);
}

export function provokeBot(bot: BotActor, fromX: number, fromZ: number): void {
  provokeBotWithAlert(bot, fromX, fromZ, alertBot);
}

export function provokeBotsNear(bots: readonly BotActor[], x: number, z: number, range: number): number {
  return provokeNearbyBots(bots, x, z, range, alertBot);
}

export function calmBots(bots: readonly BotActor[]): void {
  calmAllBots(bots, (bot) => clearBotRetreat(bot.tactics));
}

function anchorsForWorld(world: World) {
  return cityLocalAnchorsFor(world, BOT_TUNE.spawnClearRadius, BOT_TUNE.spawnClearBottomLift);
}

export function rallyBotsToSpot(bots: readonly BotActor[], x: number, z: number, maxCount: number, maxRange: number): number {
  const candidates: { readonly bot: BotActor; readonly d: number }[] = [];
  for (const bot of bots) {
    if (!bot.player.alive) continue;
    const d = M.hypot(bot.player.x - x, bot.player.z - z);
    if (d <= maxRange) candidates.push({ bot, d });
  }
  candidates.sort((a, b) => a.d - b.d);
  let rallied = 0;
  for (let i = 0; i < candidates.length && rallied < maxCount; i++) {
    const entry = candidates[i];
    if (!entry) continue;
    alertBot(entry.bot, x, z);
    rallied++;
  }
  return rallied;
}

export function spawnBots(count: number, world: World, rng: Rng, dropIn = false): BotActor[] {
  const bots: BotActor[] = [];
  const spawns = world.map.playerSpawns;
  const localAnchors = dropIn ? [] : anchorsForWorld(world);
  for (let i = 0; i < count; i++) {
    const anchor = !dropIn && localAnchors.length > 0
      ? localAnchors[(i * 3) % localAnchors.length]
      : undefined;
    const spot = anchor ?? spawns[(i + 1) % spawns.length] ?? { x: 0, z: 0 };
    const jitter = anchor ? CITY_LOCAL_TUNE.peacefulGoalJitter : BOT_TUNE.spawnJitter;
    const [x, z] = pickClearBotSpot(world, spot.x, spot.z, jitter, rng);
    const groundY = world.groundAt(x, z);
    const player = createPlayerState(x, groundY, z, rng.range(-M.PI, M.PI));
    placePlayerOnFoot(player, x, groundY, z, player.yaw, dropIn);
    if (!dropIn) player.walking = true;
    const inv = createInventory();
    const id = 100 + i;
    const tactics = createBotTacticalState(id);
    if (!dropIn) {
      giveBotFreeroamLoadout(inv, i, rng);
      const stock = archetypeLoadoutFor(tactics.archetype).throwables;
      inv.throwables = { frag: stock.frag, smoke: stock.smoke, emp: stock.emp };
    }
    bots.push({
      id,
      name: BOT_NAMES[i % BOT_NAMES.length] ?? `Bot${i + 1}`,
      player,
      inv,
      kills: 0,
      thinkTimer: rng.range(0, BOT_TUNE.thinkInterval),
      strafeDir: i % 2 === 0 ? 1 : -1,
      strafeTimer: rng.range(0.6, BOT_TUNE.strafeFlipSeconds),
      goalX: x,
      goalZ: z,
      aimErrorYaw: 0,
      aimErrorPitch: 0,
      alertTimer: 0,
      alertX: x,
      alertZ: z,
      provokedTimer: 0,
      peacefulPause: dropIn || standsOnRoad(world, x, z) ? 0 : rng.range(0, CITY_LOCAL_TUNE.peacefulPauseMin),
      healCooldown: 0,
      cachedTargetId: null,
      lastSeenX: x,
      lastSeenZ: z,
      hasLastSeen: false,
      burstWeapon: null,
      burstTimer: BOT_TUNE.initialBurstSeconds,
      burstPausing: false,
      progressX: x,
      progressZ: z,
      stuckTimer: 0,
      tactics,
      skill: rng.range(0.45, 0.82),
    });
  }
  return bots;
}

function hasClearSight(
  origin: { readonly x: number; readonly y: number; readonly z: number },
  dir: { readonly x: number; readonly y: number; readonly z: number },
  len: number,
  targetId: number,
  world: World,
  ctx?: BotContext,
): boolean {
  if (world.shotRayDist(origin, dir, len) < len - 0.8) return false;
  const maxReachSq = (len + BOT_TUNE.clearSightReachPad) * (len + BOT_TUNE.clearSightReachPad);
  if (ctx?.vehicles) {
    for (const v of ctx.vehicles) {
      if (v.driverId === targetId) continue;
      const vx = v.car.x - origin.x;
      const vz = v.car.z - origin.z;
      if (vx * vx + vz * vz > maxReachSq) continue;
      if (vx * dir.x + vz * dir.z < BOT_TUNE.clearSightSkipDot) continue;
      const spec = VEHICLES[v.kind];
      const th = rayHitsVehicleOBB(origin, dir, len - 0.6, v.car.x, v.air.y, v.car.z, v.car.yaw, spec.halfWidth, spec.height * 0.5, spec.halfLength);
      if (th !== null) return false;
    }
  }
  if (ctx?.builds && ctx.builds.pieces.length > 0) {
    for (const bp of ctx.builds.pieces) {
      const bx = bp.x - origin.x;
      const bz = bp.z - origin.z;
      if (bx * bx + bz * bz > maxReachSq) continue;
      if (bx * dir.x + bz * dir.z < BOT_TUNE.clearSightSkipDot) continue;
      const tb = rayHitsBuildPiece(origin, dir, len - 0.6, bp);
      if (tb !== null) return false;
    }
  }
  if (ctx?.smokeClouds && ctx.smokeClouds.length > 0) {
    if (isSegmentBlockedBySmoke(
      origin.x, origin.y, origin.z,
      origin.x + dir.x * len, origin.y + dir.y * len, origin.z + dir.z * len,
      ctx.smokeClouds,
    )) return false;
  }
  return true;
}

function pickFreeroamGoal(bot: BotActor, world: World, rng: Rng, ctx?: BotContext, hostile = true): void {
  if (!hostile) {
    const { player } = bot, open = pickStrollGoal(world, player, anchorsForWorld(world), rng, ctx?.solids);
    const goal = open ?? (standsOnRoad(world, player.x, player.z) ? wayOffRoad(world, player, rng, ctx?.solids) : null);
    if (!goal) bot.peacefulPause = Math.max(bot.peacefulPause, BOT_TACTICS.strollLookSeconds);
    bot.goalX = goal?.x ?? player.x;
    bot.goalZ = goal?.z ?? player.z;
    return;
  }
  if (ctx?.dropSites && ctx.dropSites.length > 0 && rng.next() < BOT_TUNE.freeroamDropChance) {
    const drop = ctx.dropSites[rng.int(0, ctx.dropSites.length)];
    if (drop) {
      const [gx, gz] = pickClearBotSpot(world, drop.x, drop.z, BOT_TUNE.freeroamDropJitter, rng, BOT_TUNE.goalClearTries);
      bot.goalX = gx;
      bot.goalZ = gz;
      return;
    }
  }
  const spawns = world.map.playerSpawns;
  const pick = spawns[rng.int(0, spawns.length)] ?? { x: 0, z: 220 };
  const [gx, gz] = pickClearBotSpot(world, pick.x, pick.z, BOT_TUNE.freeroamSpawnJitter, rng, BOT_TUNE.goalClearTries);
  bot.goalX = gx;
  bot.goalZ = gz;
}

function pickClearZoneGoal(bot: BotActor, zone: ZoneState, world: World, rng: Rng): void {
  const maxRad = Math.max(12, zone.r * 0.65);
  for (let attempt = 0; attempt < BOT_TUNE.goalClearTries; attempt++) {
    const ang = rng.range(0, M.PI * 2);
    const rad = rng.range(0, maxRad);
    const gx = zone.cx + M.cos(ang) * rad;
    const gz = zone.cz + M.sin(ang) * rad;
    if (isClearBotSpot(world, gx, gz)) {
      bot.goalX = gx;
      bot.goalZ = gz;
      return;
    }
  }
  const [gx, gz] = pickClearBotSpot(world, zone.nextCx, zone.nextCz, BOT_TUNE.freeroamDropJitter, rng, BOT_TUNE.goalClearTries);
  bot.goalX = gx;
  bot.goalZ = gz;
}

export function botThink(
  bot: BotActor,
  targets: readonly TargetView[],
  loot: LootState,
  zone: ZoneState,
  world: World,
  rng: Rng,
  dt: number,
  ctx?: BotContext,
): InputFrame {
  const p = bot.player;
  if (!p.alive) return { b: 0, yaw: p.yaw, pitch: p.pitch };

  bot.thinkTimer -= dt;
  bot.strafeTimer -= dt;
  bot.alertTimer = Math.max(0, bot.alertTimer - dt);
  bot.provokedTimer = Math.max(0, bot.provokedTimer - dt);
  bot.peacefulPause = Math.max(0, bot.peacefulPause - dt);
  bot.healCooldown = Math.max(0, bot.healCooldown - dt);
  const hostile = isBotHostile(bot, Boolean(ctx?.freeroam));
  p.walking = !hostile;
  if (hostile) p.gesture = null;
  tickBotTacticalState(bot.tactics, dt);
  if (p.hp >= BOT_TUNE.healThresholdHp && bot.tactics.retreatTimer > 0) clearBotRetreat(bot.tactics);
  const archTiming = archetypeBurstTiming(bot.tactics.archetype, 1, 1, BOT_TUNE.strafeFlipSeconds);
  let strafeFlipped = false;
  if (bot.strafeTimer <= 0) {
    bot.strafeDir = bot.strafeDir === 1 ? -1 : 1;
    bot.strafeTimer = rng.range(0.8, archTiming.strafeFlipSeconds * 1.4);
    strafeFlipped = true;
  }

  if (p.chute !== 'none') {
    const yaw = M.atan2(zone.nextCx - p.x, zone.nextCz - p.z);
    return { b: BTN.ACTIVE | BTN.FWD, yaw, pitch: -0.4 };
  }

  let b: number = BTN.ACTIVE;
  let yaw = p.yaw;
  let pitch = 0;

  const doThink = bot.thinkTimer <= 0;
  if (doThink) {
    bot.thinkTimer = BOT_TUNE.thinkInterval;
    bot.aimErrorYaw = rng.range(-BOT_TUNE.aimJitter, BOT_TUNE.aimJitter) * (1.25 - bot.skill);
    bot.aimErrorPitch = rng.range(-BOT_TUNE.aimJitter * 0.7, BOT_TUNE.aimJitter * 0.7) * (1.25 - bot.skill);

    const hasWeapon = activeWeapon(bot.inv) !== null;
    if (!hasWeapon) {
      let bestDist = Infinity;
      for (const item of loot.items) {
        if (item.payload.kind !== 'weapon') continue;
        const d = M.hypot(item.x - p.x, item.z - p.z);
        if (d < bestDist) {
          bestDist = d;
          bot.goalX = item.x;
          bot.goalZ = item.z;
        }
      }
    } else if (ctx?.freeroam) {
      if (bot.alertTimer > 0 && M.hypot(bot.alertX - p.x, bot.alertZ - p.z) > BOT_TUNE.alertArrivalMetres) {
        bot.goalX = bot.alertX;
        bot.goalZ = bot.alertZ;
      } else {
        bot.alertTimer = 0;
        const inRoad = !hostile && standsOnRoad(world, p.x, p.z);
        const arrive = hostile ? 9 : inRoad ? BOT_TACTICS.strollStopMetres : CITY_LOCAL_TUNE.peacefulArriveMetres;
        if ((hostile || bot.peacefulPause <= 0) && (M.hypot(bot.goalX - p.x, bot.goalZ - p.z) < arrive || world.isDeepWater(bot.goalX, bot.goalZ))) {
          if (!hostile && !inRoad && bot.peacefulPause <= 0) {
            bot.peacefulPause = rng.range(CITY_LOCAL_TUNE.peacefulPauseMin, CITY_LOCAL_TUNE.peacefulPauseMax);
            p.gesture = rng.next() < CITY_LOCAL_TUNE.pauseGestureThreshold ? (rng.next() < 0.5 ? 'fold' : 'talk') : null;
          }
          pickFreeroamGoal(bot, world, rng, ctx, hostile);
        }
      }
    } else if (outsideZone(zone, p.x, p.z) || M.hypot(p.x - zone.nextCx, p.z - zone.nextCz) > zone.nextR * 0.85) {
      const [gx, gz] = pickClearBotSpot(world, zone.nextCx, zone.nextCz, zone.nextR * 0.3, rng, BOT_TUNE.goalClearTries);
      bot.goalX = gx;
      bot.goalZ = gz;
    } else if (bot.alertTimer > 0 && !outsideZone(zone, bot.alertX, bot.alertZ) && M.hypot(bot.alertX - p.x, bot.alertZ - p.z) > BOT_TUNE.alertArrivalMetres) {
      bot.goalX = bot.alertX;
      bot.goalZ = bot.alertZ;
    } else {
      bot.alertTimer = 0;
      if (M.hypot(bot.goalX - p.x, bot.goalZ - p.z) < 8 || !isClearBotSpot(world, bot.goalX, bot.goalZ)) {
        pickClearZoneGoal(bot, zone, world, rng);
      }
    }
  }

  const prevTargetId = bot.cachedTargetId;
  let nearestEnemy: TargetView | null = null;
  let nearestDist: number = BOT_TUNE.sightRange;
  const eye = { x: p.x, y: p.y + 1.45, z: p.z };
  if (!hostile) {
    bot.cachedTargetId = null;
    bot.hasLastSeen = false;
  } else if (doThink) {
    for (const t of targets) {
      if (!t.alive || t.id === bot.id || t.chute !== 'none') continue;
      if (ctx?.freeroam && t.isBot) continue;
      const d = M.hypot(t.x - p.x, t.z - p.z);
      if (d < nearestDist) {
        const dx = t.x - p.x;
        const dy = t.y + 1.2 - eye.y;
        const dz = t.z - p.z;
        const len = M.hypot(dx, dy, dz) || 1;
        if (hasClearSight(eye, { x: dx / len, y: dy / len, z: dz / len }, len, t.id, world, ctx)) {
          nearestDist = d;
          nearestEnemy = t;
        }
      }
    }
    if (!nearestEnemy && prevTargetId !== null && bot.hasLastSeen && bot.alertTimer <= 0 && p.hp >= BOT_TUNE.healThresholdHp) {
      const lost = targets.find((t) => t.id === prevTargetId && t.alive && t.chute === 'none' && (!ctx?.freeroam || !t.isBot)) ?? null;
      if (lost && M.hypot(bot.lastSeenX - p.x, bot.lastSeenZ - p.z) < BOT_TUNE.sightRange) {
        if (ctx?.freeroam || (!outsideZone(zone, p.x, p.z) && !outsideZone(zone, bot.lastSeenX, bot.lastSeenZ))) {
          bot.alertTimer = BOT_TUNE.flankAlertSeconds;
          bot.alertX = bot.lastSeenX;
          bot.alertZ = bot.lastSeenZ;
          bot.goalX = bot.lastSeenX;
          bot.goalZ = bot.lastSeenZ;
        }
      }
      bot.hasLastSeen = false;
    }
    if (!nearestEnemy) bot.hasLastSeen = false;
    bot.cachedTargetId = nearestEnemy ? nearestEnemy.id : null;
  } else if (bot.cachedTargetId !== null) {
    const cached = targets.find((t) => t.id === bot.cachedTargetId && t.alive && t.chute === 'none' && (!ctx?.freeroam || !t.isBot)) ?? null;
    if (cached) {
      const d = M.hypot(cached.x - p.x, cached.z - p.z);
      const dx = cached.x - p.x;
      const dy = cached.y + 1.2 - eye.y;
      const dz = cached.z - p.z;
      const len = M.hypot(dx, dy, dz) || 1;
      if (d < BOT_TUNE.sightRange && hasClearSight(eye, { x: dx / len, y: dy / len, z: dz / len }, len, cached.id, world, ctx)) {
        nearestEnemy = cached;
        nearestDist = d;
      } else {
        if (bot.hasLastSeen && bot.alertTimer <= 0 && p.hp >= BOT_TUNE.healThresholdHp && M.hypot(bot.lastSeenX - p.x, bot.lastSeenZ - p.z) < BOT_TUNE.sightRange && (ctx?.freeroam || (!outsideZone(zone, p.x, p.z) && !outsideZone(zone, bot.lastSeenX, bot.lastSeenZ)))) {
          bot.alertTimer = BOT_TUNE.flankAlertSeconds;
          bot.alertX = bot.lastSeenX;
          bot.alertZ = bot.lastSeenZ;
          bot.goalX = bot.lastSeenX;
          bot.goalZ = bot.lastSeenZ;
        }
        bot.hasLastSeen = false;
        bot.cachedTargetId = null;
      }
    } else {
      bot.hasLastSeen = false;
      bot.cachedTargetId = null;
    }
  }
  if (nearestEnemy) {
    bot.lastSeenX = nearestEnemy.x;
    bot.lastSeenZ = nearestEnemy.z;
    bot.hasLastSeen = true;
    if (ctx?.freeroam) bot.provokedTimer = Math.max(bot.provokedTimer, CITY_LOCAL_TUNE.provokedKeepSeconds);
  }

  const weapon = activeWeapon(bot.inv);
  const altSlot = bot.inv.activeSlot === 1 ? bot.inv.slots[1] : bot.inv.slots[0];
  if (hostile && weapon) {
    const reserve = bot.inv.ammo[WEAPONS[weapon.id].ammo];
    if (weapon.mag === 0 && reserve > 0) {
      if (bot.inv.reloading <= 0) b |= BTN.RELOAD_P;
    } else if (altSlot && bot.inv.reloading <= 0) {
      const altHasAmmo = altSlot.mag > 0 || bot.inv.ammo[WEAPONS[altSlot.id].ammo] > 0;
      const curEmpty = weapon.mag === 0 && reserve === 0;
      const wantClose = nearestEnemy !== null && nearestDist < BOT_TUNE.closeSwapRange && (altSlot.id === 'shotgun' || altSlot.id === 'smg') && weapon.id !== 'shotgun' && weapon.id !== 'smg';
      const wantFar = nearestEnemy !== null && nearestDist > BOT_TUNE.farSwapRange && (altSlot.id === 'ar' || altSlot.id === 'sniper') && (weapon.id === 'shotgun' || weapon.id === 'smg');
      if (altHasAmmo && (curEmpty || wantClose || wantFar)) b |= BTN.SWAP_P;
    }
  }

  if (!nearestEnemy && p.hp < BOT_TUNE.healThresholdHp && bot.healCooldown <= 0) {
    p.hp = Math.min(MOVE.maxHp, p.hp + BOT_TUNE.healAmount);
    bot.healCooldown = BOT_TUNE.healCooldownSeconds;
    clearBotRetreat(bot.tactics);
    b |= BTN.CROUCH;
  }

  if (doThink && nearestEnemy && ctx?.onThrow && bot.inv.reloading <= 0 && !p.ragdoll && !p.swimming) {
    const targetHasBuildCover = Boolean(
      ctx.builds?.pieces.some((bp) => M.hypot(bp.x - nearestEnemy.x, bp.z - nearestEnemy.z) < 4.5),
    );
    const decision = decideBotThrowable({
      archetype: bot.tactics.archetype,
      botX: p.x,
      botY: p.y,
      botZ: p.z,
      botHp: p.hp,
      botMaxHp: MOVE.maxHp,
      stock: bot.inv.throwables,
      throwCooldown: bot.tactics.throwCooldown,
      globalCooldown: ctx.globalThrowCooldown ?? 0,
      targetX: nearestEnemy.x,
      targetY: nearestEnemy.y,
      targetZ: nearestEnemy.z,
      targetVx: nearestEnemy.vx ?? 0,
      targetVz: nearestEnemy.vz ?? 0,
      targetInVehicle: Boolean(nearestEnemy.driving),
      targetMovingSpeed: M.hypot(nearestEnemy.vx ?? 0, nearestEnemy.vz ?? 0),
      hasLineOfSight: true,
      targetHasBuildCover,
      rng,
    });
    if (decision) ctx.onThrow(decision);
  }

  if (nearestEnemy && weapon && weapon.mag > 0) {
    const prof = BOT_WEAPON_PROFILES[weapon.id];
    const tunedRange = tuneWeaponRangeForArchetype(bot.tactics.archetype, prof.preferredMin, prof.preferredMax);
    const burst = archetypeBurstTiming(bot.tactics.archetype, prof.burstMin, prof.burstMax, BOT_TUNE.strafeFlipSeconds);
    const dx = nearestEnemy.x - p.x;
    const dy = nearestEnemy.y + 1.2 - eye.y;
    const dz = nearestEnemy.z - p.z;
    const horiz = M.hypot(dx, dz) || 1;
    yaw = wrapAngle(M.atan2(dx, dz) + bot.aimErrorYaw);
    pitch = clamp(M.atan2(dy, horiz) + bot.aimErrorPitch, -1.1, 1.1);
    if (prevTargetId === null || bot.burstWeapon !== weapon.id) {
      bot.burstPausing = false;
      bot.burstTimer = rng.range(burst.burstMin, burst.burstMax);
      bot.burstWeapon = weapon.id;
    }
    bot.stuckTimer = 0;
    bot.progressX = p.x;
    bot.progressZ = p.z;
    if (nearestDist < BOT_TUNE.engageRange) {
      bot.burstTimer -= dt;
      if (bot.burstTimer <= 0) {
        bot.burstPausing = !bot.burstPausing;
        if (bot.burstPausing) {
          const rangeMult = nearestDist > BOT_TUNE.longRangeBurstScaleFrom ? BOT_TUNE.longRangePauseMult : 1;
          bot.burstTimer = rng.range(prof.pauseMin, prof.pauseMax) * rangeMult;
        } else {
          bot.burstTimer = rng.range(burst.burstMin, burst.burstMax);
          bot.aimErrorYaw = rng.range(-BOT_TUNE.aimJitter, BOT_TUNE.aimJitter) * (1.25 - bot.skill);
          bot.aimErrorPitch = rng.range(-BOT_TUNE.aimJitter * 0.7, BOT_TUNE.aimJitter * 0.7) * (1.25 - bot.skill);
        }
      }
      const firingNow = !bot.burstPausing || nearestDist <= BOT_TUNE.panicCloseRange;
      if (firingNow) b |= BTN.FIRE | BTN.FIRE_P;
      const retreating = shouldBotRetreatToHeal(p.hp, MOVE.maxHp, nearestDist, true, bot.tactics);
      if (retreating && bot.tactics.coverGoalX === null) {
        const cover = pickTacticalRetreatSpot(
          p.x,
          p.z,
          nearestEnemy.x,
          nearestEnemy.z,
          (ctx?.vehicles ?? []).map((v) => ({ x: v.car.x, z: v.car.z })),
          (cx, cz) => isClearBotSpot(world, cx, cz),
        );
        if (cover) beginBotRetreat(bot.tactics, cover);
      }
      if (doThink || strafeFlipped) {
        const preferDir: 1 | -1 = retreating && bot.tactics.coverGoalX !== null && bot.tactics.coverGoalZ !== null
          ? ((bot.tactics.coverGoalX - p.x) * -M.cos(yaw) + (bot.tactics.coverGoalZ - p.z) * M.sin(yaw) >= 0 ? 1 : -1)
          : bot.strafeDir;
        const openDir = pickOpenStrafeDir(world, p.x, p.y, p.z, yaw, p.height, preferDir);
        if (openDir !== bot.strafeDir) {
          bot.strafeDir = openDir;
          bot.strafeTimer = rng.range(0.8, burst.strafeFlipSeconds);
        }
      }
      const wounded = p.hp < BOT_TUNE.healThresholdHp && nearestDist < BOT_TUNE.disengageRange;
      const steadyCrouch = (prof.crouchAim || burst.preferCrouch) && firingNow && !wounded && !retreating && nearestDist >= tunedRange.min;
      if (steadyCrouch) {
        b |= BTN.CROUCH;
      } else {
        b |= bot.strafeDir === 1 ? BTN.RIGHT : BTN.LEFT;
      }
      if (wounded || retreating || nearestDist < tunedRange.min) {
        b |= BTN.BACK;
      } else if (nearestDist > tunedRange.max) {
        b |= BTN.FWD;
        if (!firingNow && nearestDist > tunedRange.max + BOT_TUNE.pushSprintPad) b |= BTN.SPRINT;
      }
    } else {
      b |= BTN.FWD | BTN.SPRINT;
    }
  } else if (nearestEnemy && weapon) {
    const dx = nearestEnemy.x - p.x;
    const dy = nearestEnemy.y + 1.2 - eye.y;
    const dz = nearestEnemy.z - p.z;
    const horiz = M.hypot(dx, dz) || 1;
    yaw = wrapAngle(M.atan2(dx, dz));
    pitch = clamp(M.atan2(dy, horiz), -1.1, 1.1);
    if (doThink || strafeFlipped) bot.strafeDir = pickOpenStrafeDir(world, p.x, p.y, p.z, yaw, p.height, bot.strafeDir);
    b |= bot.strafeDir === 1 ? BTN.RIGHT : BTN.LEFT;
    b |= BTN.BACK;
  } else {
    bot.burstWeapon = null;
    bot.burstPausing = false;
    bot.burstTimer = BOT_TUNE.initialBurstSeconds;
    if (bot.tactics.retreatTimer > 0 && bot.tactics.coverGoalX !== null && bot.tactics.coverGoalZ !== null) {
      bot.goalX = bot.tactics.coverGoalX;
      bot.goalZ = bot.tactics.coverGoalZ;
    }
    if (!hostile && bot.peacefulPause > 0 && bot.alertTimer <= 0) {
      bot.stuckTimer = 0;
      bot.progressX = p.x;
      bot.progressZ = p.z;
    } else {
      const preDist = M.hypot(bot.goalX - p.x, bot.goalZ - p.z);
      if (doThink) {
        if (preDist > (hostile ? BOT_TUNE.stuckCheckMinGoalDist : BOT_TACTICS.strollStopMetres) && M.hypot(p.x - bot.progressX, p.z - bot.progressZ) < BOT_TUNE.stuckMinMoveMetres) {
          bot.stuckTimer += BOT_TUNE.thinkInterval;
          if (bot.stuckTimer >= BOT_TUNE.stuckRepickSeconds) {
            bot.stuckTimer = 0;
            bot.strafeDir = bot.strafeDir === 1 ? -1 : 1;
            bot.alertTimer = 0;
            if (ctx?.freeroam) pickFreeroamGoal(bot, world, rng, ctx, hostile);
            else pickClearZoneGoal(bot, zone, world, rng);
          }
        } else {
          bot.stuckTimer = 0;
        }
        bot.progressX = p.x;
        bot.progressZ = p.z;
      }
      const gx = bot.goalX - p.x;
      const gz = bot.goalZ - p.z;
      const goalDist = M.hypot(gx, gz);
      if (goalDist > (hostile ? BOT_TUNE.goalStopMetres : BOT_TACTICS.strollStopMetres)) {
        yaw = M.atan2(gx, gz);
        p.gesture = null;
        b |= hostile ? (BTN.FWD | BTN.SPRINT) : BTN.FWD;
        const aheadX = p.x + M.sin(yaw) * BOT_TUNE.aheadProbeMetres;
        const aheadZ = p.z + M.cos(yaw) * BOT_TUNE.aheadProbeMetres;
        const aheadWater = world.isDeepWater(aheadX, aheadZ);
        if (aheadWater || world.blockedAt(aheadX, p.y + BOT_TUNE.aheadProbeLift, aheadZ, p.height)) {
          bot.strafeDir = pickOpenStrafeDir(world, p.x, p.y, p.z, yaw, p.height, bot.strafeDir);
          b |= bot.strafeDir === 1 ? BTN.RIGHT : BTN.LEFT;
          if (!aheadWater && hostile) b |= BTN.JUMP_P;
        }
      }
    }
    if (!weapon) b |= BTN.INTERACT_P;
  }

  return { b, yaw, pitch };
}
