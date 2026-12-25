import { archetypeLoadoutFor, BOT_TACTICS, clearBotRetreat, recordBotThrow } from './bot-tactics.ts';
import { BOT_TUNE, botThink, giveBotFreeroamLoadout, pickBotRespawnSpot, type BotActor, type TargetView } from './bots.ts';
import { BOUNTY_RULES, type BountyState } from './bounties.ts';
import { BUILD_GRID, type BuildState } from './building.ts';
import type { CarInput } from './car.ts';
import { canClearBody, cityLocalAnchorsFor, hiddenSpots } from './city-locals.ts';
import { DT, TICK_HZ } from './clock.ts';
import { applyCombatDamage, COMBAT_RULES, fireActorWeapon, type CombatTarget, type SimEvent } from './combat.ts';
import { M } from './dmath.ts';
import { createDriftScore, type DriftScore } from './drift-score.ts';
import { createGunplayState, resetGunplayForWeapon, type GunplayState } from './gunplay.ts';
import { BTN, type InputFrame } from './input.ts';
import { consumeThrowable, createInventory, finishReload, giveFreeroamLoadout, startReload, swapWeaponSlot, type Inventory } from './inventory.ts';
import { collectAutoPickups, type LootState } from './loot.ts';
import { createManualDriveState, type ManualDriveState } from './manual-drive.ts';
import { createPlayerState, MOVE, placePlayerOnFoot, stepPlayerOnFoot, stepPlayerRagdoll, type PlayerState } from './player.ts';
import type { Rng } from './rng.ts';
import { computeThrowVelocity, spawnThrowable, THROWABLE_SIM, type ThrowableState } from './throwables.ts';
import { CAR_TUNES, type CarTune, type CarTuneId } from './tuning.ts';
import type { PlayerVehicleId } from './vehicle-catalog.ts';
import { driverSeatWorld, type GaragePerformanceFlags, type Vehicle } from './vehicles.ts';
import type { Police } from './world/police.ts';
import type { Garage } from './world/world.ts';
import type { BoxCollider, CoastlineMapMeta, World } from './world.ts';
import { outsideZone, type ZoneState } from './zone.ts';

export type GameMode = 'freeroam' | 'br';

export const SIM_RULES = {
  cityBotCount: 24, brBotCount: 12, brGraceSeconds: 3, vehicleRamMinSpeed: 11,
  vehicleRamDamagePerSpeed: 3.4, brWinReward: 2500, witnessRange: 95, hornCooldownTicks: 40,
  recoilPitchRecovery: 7, recoilYawRecovery: 12, killReward: 150, chestReward: 100, supplyChestReward: 250, freeroamRespawnSeconds: 2.6, bodyCheckTicks: 12,
} as const;

export interface HumanActor {
  readonly id: number; readonly name: string; readonly player: PlayerState; readonly inv: Inventory; readonly drift: DriftScore;
  kills: number; streak: number; bestStreak: number; cash: number; materials: number; hammerSwingTimer: number; recallCooldown: number; lastVehicleId: number | null; garageVehicleId: number | null;
  openingChestId: number | null; openingRemaining: number; openingTotal: number;
  recoilPitch: number; recoilYaw: number; swayPitch: number; swayYaw: number; bloom: number; readonly gunplay: GunplayState; readonly manualDrive: ManualDriveState; stormCarry: number; place: number;
  garageId: string | null; inBrBeacon: boolean; respawnTimer: number; hornReadyTick: number; tuneId: CarTuneId; vehicleClass: PlayerVehicleId; garageUpgrades: GaragePerformanceFlags; resolvedTune: CarTune;
}

export type InteractPrompt =
  | { readonly kind: 'bench'; readonly label: string }
  | { readonly kind: 'vehicle'; readonly label: string; readonly vehicleId: number }
  | { readonly kind: 'door'; readonly label: string; readonly doorId: number }
  | { readonly kind: 'chest'; readonly label: string; readonly chestId: number; readonly progress: number }
  | { readonly kind: 'weapon'; readonly label: string; readonly itemId: number }
  | { readonly kind: 'garage'; readonly label: string; readonly garage: Garage }
  | null;

export function carInputFromFrame(frame: InputFrame): CarInput {
  return {
    throttle: (frame.b & BTN.FWD) !== 0 ? 1 : 0,
    brake: (frame.b & BTN.BACK) !== 0 ? 1 : 0,
    steer: ((frame.b & BTN.LEFT) !== 0 ? 1 : 0) - ((frame.b & BTN.RIGHT) !== 0 ? 1 : 0),
    handbrake: (frame.b & BTN.JUMP) !== 0,
    boost: (frame.b & BTN.SPRINT) !== 0,
    dive: (frame.b & BTN.CROUCH) !== 0,
  };
}

export function createHumanActor(
  id: number,
  name: string,
  seatInHero: boolean,
  map: CoastlineMapMeta,
  world: World,
  vehicles: readonly Vehicle[],
): HumanActor {
  const spawn = map.playerSpawns[0] ?? { x: 0, y: 0, z: 220, yaw: 0 };
  const player = createPlayerState(spawn.x, world.groundAt(spawn.x, spawn.z), spawn.z, spawn.yaw);
  const inv = createInventory();
  giveFreeroamLoadout(inv);
  if (seatInHero && vehicles[0] && vehicles[0].driverId === null) {
    const hero = vehicles[0];
    hero.driverId = id;
    const seat = driverSeatWorld(hero);
    player.x = seat.x;
    player.y = seat.y;
    player.z = seat.z;
    player.yaw = hero.car.yaw;
    player.pitch = 0;
    player.mode = { kind: 'driving', vehicleId: hero.id };
  }
  player.shield = 50;
  return {
    id, name, player, inv, drift: createDriftScore(), kills: 0, streak: 0, bestStreak: 0, cash: 500,
    materials: BUILD_GRID.startMaterials, hammerSwingTimer: 0, recallCooldown: 0,
    lastVehicleId: vehicles[0]?.id ?? null, garageVehicleId: id === 1 ? (vehicles[0]?.id ?? null) : null,
    openingChestId: null, openingRemaining: 0, openingTotal: 0,
    recoilPitch: 0, recoilYaw: 0, swayPitch: 0, swayYaw: 0, bloom: 0,
    gunplay: createGunplayState('ar'), manualDrive: createManualDriveState('auto'),
    stormCarry: 0, place: 0, garageId: null, inBrBeacon: false, respawnTimer: 0, hornReadyTick: 0,
    tuneId: 'street', vehicleClass: 'coupe', garageUpgrades: { ecu: false, roadTyres: false }, resolvedTune: CAR_TUNES.street,
  };
}

export function releaseHumanVehicle(h: HumanActor, vehicles: readonly Vehicle[]): void {
  if (h.player.mode.kind === 'driving') {
    const vid = h.player.mode.vehicleId;
    const v = vehicles.find((cand) => cand.id === vid);
    if (v) v.driverId = null;
  } else if (h.player.mode.kind === 'entering-vehicle') {
    const vid = h.player.mode.vehicleId;
    const v = vehicles.find((cand) => cand.id === vid);
    if (v && v.reservedBy === h.id) v.reservedBy = null;
  }
}

export function createEliminationHandler(
  events: SimEvent[],
  ctx: {
    readonly mode: GameMode;
    readonly humans: ReadonlyMap<number, HumanActor>;
    readonly bots: readonly BotActor[];
    readonly bounty: BountyState;
    readonly aliveCount: () => number;
  },
): (killerId: number, victimId: number) => void {
  return (killerId, victimId) => {
    const killer = ctx.humans.get(killerId);
    if (killer && killerId !== victimId) {
      killer.kills++;
      killer.streak++;
      if (killer.streak > killer.bestStreak) killer.bestStreak = killer.streak;
      events.push({ kind: 'streak', actorId: killerId, streak: killer.streak });
      killer.player.shield = Math.min(MOVE.maxShield, killer.player.shield + BOUNTY_RULES.siphonShield);
      const isBounty = ctx.mode === 'freeroam' && ctx.bounty.targetBotId === victimId;
      const claimedName = isBounty ? ctx.bounty.targetName : '';
      if (isBounty) {
        ctx.bounty.targetBotId = null;
        ctx.bounty.targetName = '';
        ctx.bounty.cooldown = BOUNTY_RULES.respawnDelaySeconds;
        ctx.bounty.completed++;
      }
      const streakExtra = killer.streak > 1 ? (killer.streak - 1) * BOUNTY_RULES.streakBonusPerKill : 0;
      const reward = isBounty ? BOUNTY_RULES.reward + streakExtra : (ctx.mode === 'br' ? COMBAT_RULES.brKillReward : SIM_RULES.killReward) + streakExtra;
      killer.cash += reward;
      const reason = isBounty ? `Bounty · ${killer.streak}×` : killer.streak > 1 ? `${killer.streak}× Streak` : 'Elimination';
      if (isBounty) events.push({ kind: 'bounty-claimed', actorId: killerId, targetName: claimedName || 'Target', reward });
      events.push({ kind: 'cash', actorId: killerId, delta: reward, reason });
    } else {
      const killerBot = ctx.bots.find((b) => b.id === killerId);
      if (killerBot) killerBot.kills++;
    }
    const victimHuman = ctx.humans.get(victimId);
    if (victimHuman) victimHuman.streak = 0;
    if (victimHuman && ctx.mode === 'br') {
      victimHuman.place = ctx.aliveCount() + 1;
      events.push({ kind: 'br-result', won: false, place: victimHuman.place, kills: victimHuman.kills, reward: victimHuman.kills * COMBAT_RULES.brKillReward });
    }
  };
}

export function resetHumansForMode(
  nextMode: GameMode,
  humans: Iterable<HumanActor>,
  map: CoastlineMapMeta,
  world: World,
): void {
  let idx = 0;
  for (const h of humans) {
    const fallbackZ = nextMode === 'br' ? 120 : 220;
    const spot = map.playerSpawns[idx++ % map.playerSpawns.length] ?? { x: 0, y: 0, z: fallbackZ, yaw: 0 };
    h.player.hp = MOVE.maxHp;
    h.player.shield = nextMode === 'br' ? 0 : 50;
    h.player.alive = true;
    h.kills = 0;
    h.streak = 0;
    h.place = 0;
    h.openingChestId = null;
    if (nextMode === 'br') {
      h.inv.slots = [null, null];
      h.inv.activeSlot = 1;
      h.inv.ammo = { light: 0, medium: 0, shells: 0, heavy: 0 };
      h.inv.heals = { small_hp: 0, large_hp: 0, medkit: 0, small_shield: 0, large_shield: 0 };
      h.inv.throwables = { frag: 0, smoke: 0, emp: 0 };
      h.inv.activeThrowable = 'frag';
      h.inv.using = null;
      h.inv.reloading = 0;
    } else {
      giveFreeroamLoadout(h.inv);
    }
    resetGunplayForWeapon(h.gunplay, 'ar');
    h.gunplay.breathStamina = 1;
    h.gunplay.breathExhausted = false;
    h.bloom = 0;
    h.swayPitch = 0;
    h.swayYaw = 0;
    placePlayerOnFoot(h.player, spot.x, world.groundAt(spot.x, spot.z), spot.z, spot.yaw, nextMode === 'br');
  }
}

export interface StepBotContext {
  readonly mode: GameMode;
  readonly tick: number;
  readonly map: CoastlineMapMeta;
  readonly world: World;
  readonly humans: ReadonlyMap<number, HumanActor>;
  readonly targets: readonly CombatTarget[];
  readonly targetViews: readonly TargetView[];
  readonly vehicles: readonly Vehicle[];
  readonly builds: BuildState;
  readonly police: Police;
  readonly loot: LootState;
  readonly zone: ZoneState;
  readonly throwables: ThrowableState;
  readonly dropSites: readonly { readonly x: number; readonly z: number }[];
  readonly rng: Rng;
  readonly elimHandler: (killerId: number, victimId: number) => void;
  readonly events: SimEvent[];
  botGlobalThrowCooldown: number;
  botDynamicColliders: BoxCollider[];
  readonly rebuildDynamicColliders: () => BoxCollider[];
}

export function stepSimBot(bot: BotActor, canFire: boolean, brStorm: boolean, ctx: StepBotContext, botDt = DT): void {
  const { world, humans, targets, targetViews, vehicles, builds, police, loot, zone, throwables, dropSites, rng, elimHandler, events } = ctx;
  if (bot.player.ragdoll) stepPlayerRagdoll(bot.player, world, botDt);
  if (!bot.player.alive) {
    if (brStorm) return;
    bot.downSeconds = (bot.downSeconds ?? 0) + botDt;
    if ((ctx.tick + bot.id) % SIM_RULES.bodyCheckTicks !== 0) return;
    const watchers = Array.from(humans.values(), (h) => h.player);
    if (canClearBody(world, bot.player, bot.downSeconds, watchers)) {
      const anchors = cityLocalAnchorsFor(world, BOT_TUNE.spawnClearRadius, BOT_TUNE.spawnClearBottomLift);
      const spot = pickBotRespawnSpot(hiddenSpots(world, anchors, watchers, rng.int(0, anchors.length)), watchers, 0);
      if (!spot) return;
      bot.downSeconds = 0;
      bot.player.hp = MOVE.maxHp; bot.player.shield = 50; bot.player.alive = true;
      bot.alertTimer = 0; bot.provokedTimer = 0; bot.peacefulPause = 0; bot.cachedTargetId = null; bot.healCooldown = 0; bot.thinkTimer = 0;
      bot.tactics.throwCooldown = 0; bot.tactics.lastDamagedAge = BOT_TACTICS.initialDamagedAge; clearBotRetreat(bot.tactics);
      giveBotFreeroamLoadout(bot.inv, bot.id + ctx.tick, rng);
      const stock = archetypeLoadoutFor(bot.tactics.archetype).throwables;
      bot.inv.throwables = { frag: stock.frag, smoke: stock.smoke, emp: stock.emp };
      placePlayerOnFoot(bot.player, spot.x, world.groundAt(spot.x, spot.z), spot.z, 0, false);
    }
    return;
  }
  if (bot.player.ragdoll) return;
  bot.inv.cooldown = Math.max(0, bot.inv.cooldown - botDt);
  if (bot.inv.reloading > 0) { bot.inv.reloading -= botDt; if (bot.inv.reloading <= 0) finishReload(bot.inv); }
  const bFrame = botThink(bot, targetViews, loot, zone, world, rng, botDt, {
    freeroam: !brStorm, vehicles, builds, solids: ctx.botDynamicColliders, dropSites, smokeClouds: throwables.clouds,
    globalThrowCooldown: ctx.botGlobalThrowCooldown,
    onThrow: canFire ? (decision) => {
      if (throwables.projectiles.length >= THROWABLE_SIM.maxActive) return;
      if (!consumeThrowable(bot.inv, decision.kind)) return;
      const fx = M.sin(decision.aimYaw), fz = M.cos(decision.aimYaw);
      const eyeY = bot.player.y + BOT_TACTICS.throwOriginHeight;
      const wallDist = world.shotRayDist({ x: bot.player.x, y: eyeY, z: bot.player.z }, { x: fx, y: 0, z: fz }, 0.71);
      const reach = Math.max(0.05, Math.min(0.55, wallDist - 0.16));
      const origin = { x: bot.player.x + fx * reach, y: eyeY, z: bot.player.z + fz * reach };
      const vel = computeThrowVelocity(decision.aimYaw, decision.aimPitch, decision.kind, bot.player.vx, bot.player.vz);
      spawnThrowable(throwables, bot.id, bot.name, decision.kind, origin, vel, decision.cookSeconds);
      recordBotThrow(bot.tactics);
      ctx.botGlobalThrowCooldown = BOT_TACTICS.globalThrowCooldownSeconds;
      events.push({ kind: 'throwable-thrown', actorId: bot.id, throwable: decision.kind, x: origin.x, y: origin.y, z: origin.z });
    } : undefined,
  });
  world.dynamicColliders = ctx.botDynamicColliders;
  stepPlayerOnFoot(bot.player, bFrame, world, botDt, false);
  world.dynamicColliders = [];
  collectAutoPickups(bot.id, bot.player, bot.inv, loot, (id, label) => events.push({ kind: 'pickup', actorId: id, label }));
  if ((bFrame.b & BTN.SWAP_P) !== 0) swapWeaponSlot(bot.inv);
  if ((bFrame.b & BTN.RELOAD_P) !== 0) startReload(bot.inv);
  if ((bFrame.b & BTN.FIRE) !== 0 && canFire) {
    const piecesBefore = builds.pieces.length;
    fireActorWeapon(bot, targets, false, brStorm ? 0.015 : 0.02, world, rng, vehicles, ctx.mode === 'freeroam' ? police.cops : [], loot, elimHandler, events, undefined, builds);
    if (piecesBefore > 0 && builds.pieces.length !== piecesBefore) ctx.botDynamicColliders = ctx.rebuildDynamicColliders();
  }
  if (brStorm && outsideZone(zone, bot.player.x, bot.player.z) && ctx.tick % TICK_HZ === 0) {
    applyCombatDamage(0, 'The Storm', bot, zone.dps, 'Storm', true, vehicles, loot, elimHandler, events, undefined, undefined, false, world);
  }
}
