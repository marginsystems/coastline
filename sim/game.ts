import { approachBench, guidedAction, stepBench } from './bench.ts';
import { overlapsVehicleHeight, fleetPoses, vehicleSurfaces } from './vehicle-surfaces.ts';
import { ejectDriver } from './ejection.ts';
import { createStreetFleet } from './street-fleet.ts';
import { appendCitizenVehiclePoses, createCitizenVehicleBridge, resolveCitizenVehicleContacts, type CitizenVehicleBridge } from './citizen-contacts.ts';
import type { TownCar } from './world/town.ts';
import { recoverActor } from './recovery.ts';
import { stepVehicleTransition } from './boarding.ts';
import { applyPoliceEvents, BOUNTY_RULES, createBountyState, stepBounty, type BountyState } from './bounties.ts';
import { BUILD_GRID, buildPieceBox, createBuildState, damageBuildPiece, syncBuildCover, type BuildState } from './building.ts';
import { createSupplyDropState, stepSupplyDrops, type SupplyDropState } from './supply-drops.ts';
import { M } from './dmath.ts';
import { DT, TICK_HZ } from './clock.ts';
import { createCar, IDLE_INPUT, type CarInput } from './car.ts';
import { applyCombatDamage, COMBAT_RULES, fireActorWeapon, type CombatTarget, type SimEvent } from './combat.ts';
import { createDriftScore, DRIFT_SCORE, settleDriftScore, stepDriftScore, type DriftEvent, type DriftScore } from './drift-score.ts';
import { applyPlayerVehicleClass, processHumanCommands, resolveHumanTune, resolveThrowableEvents, stepHumanFire, stepHumanReload, stepWorldInteriorProps } from './game-commands.ts';
import type { PlayerVehicleId } from './vehicle-catalog.ts';
import { createGunplayState, resetGunplayForWeapon, stepGunplay, type GunplayState } from './gunplay.ts';
import { createManualDriveState, resetManualTransient, type ManualDriveState } from './manual-drive.ts';
import { createHasher } from './hash.ts';
import { stepExpression } from './expression.ts';
import { BTN, pressedSlot, type InputFrame } from './input.ts';
import { activeWeapon, completeHealUse, consumeThrowable, createInventory, finishReload, formatWeaponSwapPrompt, giveFreeroamLoadout, HEAL_BY_SLOT, pickupWeapon, selectHotbar, startReload, swapWeaponSlot, tryStartHeal, type Inventory } from './inventory.ts';
import { addSupplyChest, collectAutoPickups, createLootState, formatChestCashReason, formatWeaponLootLabel, isWeaponUpgrade, LOOT_RULES, nearestClosedChest, nearestWeaponItem, spawnLoot, spillChest, type LootState } from './loot.ts';
import { createPlayerState, launchPlayerRagdoll, MOVE, placePlayerOnFoot, stepPlayerOnFoot, stepPlayerRagdoll, type PlayerState } from './player.ts';
import { createRng, type Rng } from './rng.ts';
import { createRapierPhysics, type Rapier } from './physics.ts';
import { computeThrowVelocity, createThrowableState, spawnThrowable, stepThrowables, THROWABLE_SIM, type ThrowableState } from './throwables.ts';
import { archetypeLoadoutFor, BOT_TACTICS, clearBotRetreat, recordBotThrow } from './bot-tactics.ts';
import { CAR_TUNES, type CarTune, type CarTuneId } from './tuning.ts';
import { IMPACT_RULES, resolveCopPedestrianHits, resolveVehicleActorStrikes, strikeTargetWithVehicle } from './vehicle-impacts.ts';
import { damageDrivenVehicle } from './vehicle-wreck.ts';
import { exitDrivenVehicle } from './jet-flight.ts';
import { driverSeatWorld, spawnVehicles, stepVehicle, stepVehicleWrecks, type GaragePerformanceFlags, type Vehicle } from './vehicles.ts';
import { WEAPONS } from './weapons.ts';
import { clearHeat, createPolice, stepPolice, type Police } from './world/police.ts';
import { garageAt, stepBreakableProps, type Garage, type World as MalibuWorld } from './world/world.ts';
import { stepDoors } from './world/doors.ts';
import { nudgeInteriorProps } from './world/interior-props.ts';
import { closestPointDist, pickDoorPrompt, stepSprintBargeDoor, stepVehicleInteriorInteractions, tryInteractDoor } from './world/world-doors.ts';
import { createWorld, type CoastlineMapMeta, type World } from './world.ts';
import type { Vec3 } from './vec.ts';
import { createZone, outsideZone, stepZone, type ZoneState } from './zone.ts';
import { botThink, calmBots, CITY_LOCAL_TUNE, giveBotFreeroamLoadout, pickBotRespawnSpot, provokeBot, provokeBotsNear, rallyBotsToSpot, spawnBots, type BotActor, type TargetView } from './bots.ts';

export type { SimEvent } from './combat.ts';
export type GameMode = 'freeroam' | 'br';

export const SIM_RULES = {
  cityBotCount: 24, brBotCount: 12, brGraceSeconds: 3, vehicleRamMinSpeed: 11,
  vehicleRamDamagePerSpeed: 3.4, brWinReward: 2500, witnessRange: 95, hornCooldownTicks: 40,
  recoilPitchRecovery: 7, recoilYawRecovery: 12, killReward: 150, chestReward: 100, supplyChestReward: 250, freeroamRespawnSeconds: 2.6,
} as const;

const recoilPitchDecay = M.exp(-SIM_RULES.recoilPitchRecovery * DT);
const recoilYawDecay = M.exp(-SIM_RULES.recoilYawRecovery * DT);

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

export interface CoastlineSim {
  readonly seed: number;
  readonly tickHz: number;
  readonly dt: number;
  readonly map: CoastlineMapMeta;
  readonly world: World;
  tick: number;
  mode: GameMode;
  wetness: number;
  shelter: number;
  headlightsOff: boolean;
  remoteManagedDrops: boolean;
  remoteShotClip: ((origin: Vec3, dir: Vec3, maxDist: number) => number | null) | null;
  brElapsed: number;
  brFinished: boolean;
  brWinnerName: string | null;
  readonly humans: Map<number, HumanActor>;
  readonly bots: BotActor[];
  readonly vehicles: Vehicle[];
  readonly builds: BuildState;
  readonly throwables: ThrowableState;
  readonly supplyDrops: SupplyDropState;
  readonly bounty: BountyState;
  loot: LootState;
  zone: ZoneState;
  readonly police: Police;
  readonly street: ReturnType<typeof createStreetFleet>;
  readonly citizenBridge: CitizenVehicleBridge;
  addHuman(id: number, name: string): HumanActor;
  removeHuman(id: number): void;
  primaryHuman(): HumanActor;
  switchMode(mode: GameMode): SimEvent[];
  interactPrompt(actorId: number): InteractPrompt;
  setGarageUpgrades(actorId: number, upgrades: GaragePerformanceFlags): void;
  setVehicleClass(actorId: number, vehicleId: PlayerVehicleId): void;
  aliveCount(): number;
  hitActorFromTraffic(actorId: number, carX: number, carZ: number, carVx: number, carVz: number, speed: number): SimEvent[];
  applyExternalDamage(actorId: number, attackerName: string, weaponLabel: string, damage: number, fromX: number, fromZ: number, launch?: { readonly vx: number; readonly vy: number; readonly vz: number }, headshot?: boolean): { readonly killed: boolean; readonly events: SimEvent[] };
  applyExternalVehicleDamage(actorId: number, attackerName: string, damage: number, fromX: number, fromZ: number): { readonly destroyed: boolean; readonly killed: boolean; readonly events: SimEvent[] };
  step(frames: ReadonlyMap<number, InputFrame>): SimEvent[];
  hash(): string;
}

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

export function createCoastlineSim(options: { traffic?: TownCar[]; seed?: number; RAPIER?: Rapier | null; malibu?: MalibuWorld; initialMode?: GameMode; startInCar?: boolean } = {}): CoastlineSim {
  const seed = options.seed ?? 4242;
  const world = createWorld(options.malibu);
  const map = world.map;
  if (options.RAPIER) world.phys = createRapierPhysics(options.RAPIER, world.malibu);
  let rng: Rng = createRng(seed + 17);

  const humans = new Map<number, HumanActor>();
  const bots: BotActor[] = [];
  const vehicles = spawnVehicles(map.vehicleSpawns, world);
  const police = createPolice(world.malibu);
  const street = createStreetFleet(world, vehicles, police, options.traffic ?? []);
  const footProxyCar = createCar(world.malibu.loopTrack);
  const builds = createBuildState();
  const actionFor = (p: PlayerState) => guidedAction(p, street.nearest(p), world, street.fleet, humans);
  const throwables = createThrowableState();
  let botGlobalThrowCooldown = 0;
  const supplyDrops = createSupplyDropState();
  const bounty = createBountyState();
  let loot = createLootState(map.lootSpots, map.chestSpots, rng.fork(1), world);
  let zone = createZone(map.brRadius, rng.fork(2), map.brCenterX, map.brCenterZ);
  let mode: GameMode = options.initialMode ?? 'freeroam';

  const makeHuman = (id: number, name: string, seatInHero: boolean): HumanActor => {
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
      recoilPitch: 0, recoilYaw: 0, swayPitch: 0, swayYaw: 0, bloom: 0, gunplay: createGunplayState('ar'), manualDrive: createManualDriveState('auto'), stormCarry: 0, place: 0, garageId: null, inBrBeacon: false, respawnTimer: 0, hornReadyTick: 0, tuneId: 'street', vehicleClass: 'coupe', garageUpgrades: { ecu: false, roadTyres: false }, resolvedTune: CAR_TUNES.street,
    };
  };

  const startInCar = options.startInCar ?? mode === 'freeroam';
  humans.set(1, makeHuman(1, 'Driver', startInCar));
  bots.push(...spawnBots(SIM_RULES.cityBotCount, world, rng.fork(4), false));
  for (const b of bots) b.player.shield = 50;

  const resetVehicles = (): void => {
    const fresh = spawnVehicles(map.vehicleSpawns, world);
    vehicles.length = 0;
    vehicles.push(...fresh);
    const h1 = humans.get(1);
    if (h1) { h1.garageVehicleId = vehicles[0]?.id ?? null; if (h1.vehicleClass !== 'coupe') applyPlayerVehicleClass(h1, h1.vehicleClass, vehicles, world); else if (vehicles[0]) { vehicles[0].tune = h1.resolvedTune; vehicles[0].car.armorScale = h1.resolvedTune.armorScale ?? 1; } }
  };

  const releaseHumanVehicle = (h: HumanActor): void => {
    if (h.player.mode.kind === 'driving') {
      const vid = h.player.mode.vehicleId;
      const v = vehicles.find((cand) => cand.id === vid);
      if (v) v.driverId = null;
    } else if (h.player.mode.kind === 'entering-vehicle') {
      const vid = h.player.mode.vehicleId;
      const v = vehicles.find((cand) => cand.id === vid);
      if (v && v.reservedBy === h.id) v.reservedBy = null;
    }
  };

  const allCombatTargets = (): CombatTarget[] => {
    const out: CombatTarget[] = [];
    for (const h of humans.values()) out.push(h);
    for (const b of bots) out.push(b);
    if (mode === 'freeroam') out.push(...street.patrols.targets());
    return out;
  };

  const onEliminated = (events: SimEvent[]) => (killerId: number, victimId: number): void => {
    const killer = humans.get(killerId);
    if (killer && killerId !== victimId) {
      killer.kills++;
      killer.streak++;
      if (killer.streak > killer.bestStreak) killer.bestStreak = killer.streak;
      events.push({ kind: 'streak', actorId: killerId, streak: killer.streak });
      killer.player.shield = Math.min(MOVE.maxShield, killer.player.shield + BOUNTY_RULES.siphonShield);
      const isBounty = mode === 'freeroam' && bounty.targetBotId === victimId;
      const claimedName = isBounty ? bounty.targetName : '';
      if (isBounty) {
        bounty.targetBotId = null;
        bounty.targetName = '';
        bounty.cooldown = BOUNTY_RULES.respawnDelaySeconds;
        bounty.completed++;
      }
      const streakExtra = killer.streak > 1 ? (killer.streak - 1) * BOUNTY_RULES.streakBonusPerKill : 0;
      const reward = isBounty ? BOUNTY_RULES.reward + streakExtra : (mode === 'br' ? COMBAT_RULES.brKillReward : SIM_RULES.killReward) + streakExtra;
      killer.cash += reward;
      const reason = isBounty ? `Bounty · ${killer.streak}×` : killer.streak > 1 ? `${killer.streak}× Streak` : 'Elimination';
      if (isBounty) events.push({ kind: 'bounty-claimed', actorId: killerId, targetName: claimedName || 'Target', reward });
      events.push({ kind: 'cash', actorId: killerId, delta: reward, reason });
    } else {
      const killerBot = bots.find((b) => b.id === killerId);
      if (killerBot) killerBot.kills++;
    }
    const victimHuman = humans.get(victimId);
    if (victimHuman) victimHuman.streak = 0;
    if (victimHuman && mode === 'br') {
      victimHuman.place = sim.aliveCount() + 1;
      events.push({ kind: 'br-result', won: false, place: victimHuman.place, kills: victimHuman.kills, reward: victimHuman.kills * COMBAT_RULES.brKillReward });
    }
  };

  const tryAutoPickups = (actorId: number, player: PlayerState, inv: Inventory, events: SimEvent[]): void => {
    collectAutoPickups(actorId, player, inv, loot, (id, label) => events.push({ kind: 'pickup', actorId: id, label }));
  };

  const sim: CoastlineSim = {
    seed,
    tickHz: TICK_HZ,
    dt: DT,
    map,
    world,
    tick: 0,
    mode,
    wetness: 0,
    shelter: 0,
    headlightsOff: false,
    remoteManagedDrops: false,
    remoteShotClip: null,
    brElapsed: 0,
    brFinished: false,
    brWinnerName: null,
    humans,
    bots,
    vehicles,
    builds,
    throwables,
    supplyDrops,
    bounty,
    get loot() { return loot; },
    set loot(next) { loot = next; },
    get zone() { return zone; },
    set zone(next) { zone = next; },
    police, street, citizenBridge: createCitizenVehicleBridge(),
    addHuman(id, name) {
      const existing = humans.get(id);
      if (existing) return existing;
      const created = makeHuman(id, name, false);
      if (mode === 'br') {
        const spot = map.playerSpawns[id % map.playerSpawns.length] ?? { x: 0, y: 0, z: 120, yaw: 0 };
        placePlayerOnFoot(created.player, spot.x, world.groundAt(spot.x, spot.z), spot.z, spot.yaw, true);
        Object.assign(created.inv, createInventory());
        created.player.shield = 0;
      }
      humans.set(id, created);
      return created;
    },
    removeHuman(id) {
      const h = humans.get(id);
      if (h) releaseHumanVehicle(h);
      humans.delete(id);
    },
    primaryHuman() {
      const first = humans.get(1) ?? humans.values().next().value;
      if (!first) throw new Error('no human actor in sim');
      return first;
    },
    setGarageUpgrades(actorId, upgrades) {
      const h = humans.get(actorId);
      if (!h) return;
      h.garageUpgrades = { ...upgrades };
      resolveHumanTune(h);
      const v = h.garageVehicleId !== null ? vehicles.find((cand) => cand.id === h.garageVehicleId) : undefined; if (v) { v.tune = h.resolvedTune; v.car.armorScale = h.resolvedTune.armorScale ?? 1; }
    },
    setVehicleClass(actorId, vehicleId) { const h = humans.get(actorId); if (h) applyPlayerVehicleClass(h, vehicleId, vehicles, world); },
    switchMode(nextMode) {
      mode = nextMode;
      sim.mode = nextMode;
      rng = createRng(seed + sim.tick + (nextMode === 'br' ? 997 : 31));
      resetVehicles();
      street.reset();
      throwables.projectiles.length = 0;
      throwables.clouds.length = 0;
      botGlobalThrowCooldown = 0;
      const firstCar = vehicles[0]?.car ?? footProxyCar;
      clearHeat(police, world.malibu, firstCar);
      loot = createLootState(map.lootSpots, map.chestSpots, rng.fork(10), world);
      zone = createZone(map.brRadius, rng.fork(20), map.brCenterX, map.brCenterZ);
      sim.brElapsed = 0;
      sim.brFinished = false;
      sim.brWinnerName = null;
      bots.length = 0;
      bounty.targetBotId = null;
      bounty.targetName = '';
      for (const h of humans.values()) resetManualTransient(h.manualDrive, 0);

      if (nextMode === 'br') {
        bots.push(...spawnBots(SIM_RULES.brBotCount, world, rng.fork(30), true));
        let idx = 0;
        for (const h of humans.values()) {
          const spot = map.playerSpawns[idx++ % map.playerSpawns.length] ?? { x: 0, y: 0, z: 120, yaw: 0 };
          h.player.hp = MOVE.maxHp;
          h.player.shield = 0;
          h.player.alive = true;
          h.kills = 0;
          h.streak = 0;
          h.place = 0;
          h.openingChestId = null;
          h.inv.slots = [null, null];
          h.inv.activeSlot = 1;
          h.inv.ammo = { light: 0, medium: 0, shells: 0, heavy: 0 };
          h.inv.heals = { small_hp: 0, large_hp: 0, medkit: 0, small_shield: 0, large_shield: 0 };
          h.inv.throwables = { frag: 0, smoke: 0, emp: 0 };
          h.inv.activeThrowable = 'frag';
          h.inv.using = null;
          h.inv.reloading = 0;
          resetGunplayForWeapon(h.gunplay, 'ar');
          h.gunplay.breathStamina = 1; h.gunplay.breathExhausted = false;
          h.bloom = 0; h.swayPitch = 0; h.swayYaw = 0;
          placePlayerOnFoot(h.player, spot.x, world.groundAt(spot.x, spot.z), spot.z, spot.yaw, true);
        }
      } else {
        bots.push(...spawnBots(SIM_RULES.cityBotCount, world, rng.fork(4), false));
        for (const b of bots) b.player.shield = 50;
        let idx = 0;
        for (const h of humans.values()) {
          const spawn = map.playerSpawns[idx++ % map.playerSpawns.length] ?? { x: 0, y: 0, z: 220, yaw: 0 };
          h.player.hp = MOVE.maxHp;
          h.player.shield = 50;
          h.player.alive = true;
          h.kills = 0;
          h.streak = 0;
          h.place = 0;
          h.openingChestId = null;
          giveFreeroamLoadout(h.inv);
          resetGunplayForWeapon(h.gunplay, 'ar');
          h.gunplay.breathStamina = 1; h.gunplay.breathExhausted = false;
          h.bloom = 0; h.swayPitch = 0; h.swayYaw = 0;
          placePlayerOnFoot(h.player, spawn.x, world.groundAt(spawn.x, spawn.z), spawn.z, spawn.yaw, false);
        }
      }
      return [{ kind: 'mode', mode: nextMode }];
    },
    aliveCount() {
      let alive = 0;
      for (const h of humans.values()) if (h.player.alive) alive++;
      for (const b of bots) if (b.player.alive) alive++;
      return alive;
    },
    hitActorFromTraffic(actorId, carX, carZ, carVx, carVz, speed) {
      const evts: SimEvent[] = [];
      const target = humans.get(actorId) ?? bots.find((b) => b.id === actorId);
      if (target) strikeTargetWithVehicle(0, 'Traffic', 'Malibu Traffic', target, carX, carZ, carVx, carVz, speed, vehicles, loot, onEliminated(evts), evts, world);
      return evts;
    },
    applyExternalDamage(actorId, attackerName, weaponLabel, damage, fromX, fromZ, launch, headshot = false) {
      const evts: SimEvent[] = [];
      const target = humans.get(actorId);
      if (!target || !target.player.alive || target.player.recovery > 0 || damage <= 0) return { killed: false, events: evts };
      const wasOnFoot = !('vehicleId' in target.player.mode);
      const res = applyCombatDamage(0, attackerName, target, damage, weaponLabel, false, vehicles, loot, onEliminated(evts), evts, fromX, fromZ, false, world, headshot);
      if (launch && wasOnFoot) launchPlayerRagdoll(target.player, launch.vx, launch.vy, launch.vz, res.killed ? 2.4 : 1.35);
      return { killed: res.killed, events: evts };
    },
    applyExternalVehicleDamage(actorId, attackerName, damage, fromX, fromZ) {
      const events: SimEvent[] = [], target = humans.get(actorId), scene = { vehicles, targets: allCombatTargets(), world, loot, onEliminated: onEliminated(events), events };
      return { ...(target ? damageDrivenVehicle(target, damage, { id: 0, name: attackerName }, fromX, fromZ, scene) : { destroyed: false, killed: false }), events };
    },
    interactPrompt(actorId) {
      const h = humans.get(actorId);
      if (!h || !h.player.alive || h.player.recovery > 0) return null;
      const p = h.player;
      if (p.mode.kind === 'entering-vehicle' || p.mode.kind === 'exiting-vehicle') return null;
      if (p.mode.kind === 'driving') {
        const g = garageAt(world.malibu, p.x, p.z);
        if (g && mode === 'freeroam') return { kind: 'garage', label: `Garage · ${g.name}`, garage: g };
        return null;
      }
      if (p.ragdoll) return null;
      if (p.mode.kind === 'bench') return p.mode.phase === 'rise' ? null
        : { kind: 'bench', label: p.mode.progress ? '[F] Stand up' : '[F] Cancel' };
      world.dynamicColliders = builds.pieces.map(buildPieceBox);
      const action = actionFor(p);
      world.dynamicColliders = [];
      if (action?.kind === 'bench') return { kind: 'bench', label: '[F] Sit on bench' };
      const chest = nearestClosedChest(loot, p.x, p.y, p.z);
      const item = nearestWeaponItem(loot, p.x, p.y, p.z);
      const otherDist = closestPointDist(p, [action ? action.vehicle.car : null, chest, item?.payload.kind === 'weapon' ? item : null]);
      const doorPrompt = pickDoorPrompt(world.malibu, p, otherDist);
      if (doorPrompt) return doorPrompt;
      if (action) return { kind: 'vehicle', label: street.label(action.vehicle), vehicleId: action.vehicle.id };
      if (chest) {
        const progress = h.openingChestId === chest.id && h.openingTotal > 0 ? 1 - h.openingRemaining / h.openingTotal : 0;
        return { kind: 'chest', label: chest.special ? '[Hold F] Open Rare Chest' : '[Hold F] Open Chest', chestId: chest.id, progress };
      }
      if (item && item.payload.kind === 'weapon') {
        return { kind: 'weapon', label: formatWeaponSwapPrompt(h.inv, item.payload.weapon, item.payload.rarity), itemId: item.id };
      }
      return null;
    },
    step(frames) {
      const events: SimEvent[] = []; sim.tick++;

      const respawnFreeroamHuman = (target: HumanActor): void => {
        recoverActor(target, world);
        resetGunplayForWeapon(target.gunplay, activeWeapon(target.inv)?.id ?? 'ar');
        resetManualTransient(target.manualDrive, 0);
        target.gunplay.breathStamina = 1; target.gunplay.breathExhausted = false;
        target.bloom = 0; target.swayPitch = 0; target.swayYaw = 0;
        if (target === sim.primaryHuman()) { clearHeat(police, world.malibu, target.player); calmBots(bots); }
      };

      const modeRequest = processHumanCommands(frames, events, {
        mode, humans, vehicles, builds, throwables, police, world, releaseHumanVehicle, respawnFreeroamHuman,
      });

      if (modeRequest) events.push(...sim.switchMode(modeRequest));
      const driverFrames = new Map<number, InputFrame>();
      const elimHandler = onEliminated(events);

      stepDoors(world.malibu.doors, DT);
      street.refresh(mode === 'freeroam');
      const poses = fleetPoses(street.fleet);
      if (mode === 'freeroam') appendCitizenVehiclePoses(poses, sim.citizenBridge.colliders, humans, bots, world.groundAt);
      world.vehicleSurfaces = vehicleSurfaces(poses);
      syncBuildCover(builds, world);
      world.phys?.syncVehicles(poses, null, world.vehicleSurfaces);

      for (const h of humans.values()) {
        const frame = frames.get(h.id) ?? { b: 0, yaw: h.player.yaw, pitch: h.player.pitch };
        const p = h.player;
        if (p.recovery > 0) { p.recovery = Math.max(0, p.recovery - DT); continue; }
        h.inv.cooldown = Math.max(0, h.inv.cooldown - DT);
        h.hammerSwingTimer = Math.max(0, h.hammerSwingTimer - DT);
        h.recallCooldown = Math.max(0, h.recallCooldown - DT);
        h.recoilPitch *= recoilPitchDecay;
        h.recoilYaw *= recoilYawDecay;
        if (p.mode.kind !== 'on-foot' || !p.alive || p.ragdoll !== null) {
          h.gunplay.burstRemaining = 0;
          stepGunplay(h.gunplay, activeWeapon(h.inv)?.id ?? h.gunplay.weaponId, DT, false, false, false);
          h.bloom = h.gunplay.bloom;
          h.swayPitch = 0;
          h.swayYaw = 0;
        }

        const reloadBeforeSwap = h.inv.reloading > 0;
        if (h.inv.using) {
          if (!p.alive) h.inv.using = null;
          else h.inv.using.remaining -= DT;
          if (h.inv.using && h.inv.using.remaining <= 0) {
            const done = completeHealUse(h.inv, p.hp, p.shield, MOVE.maxHp, MOVE.maxShield);
            if (done) { p.hp = done.hp; p.shield = done.shield; }
          }
        }

        stepExpression(p, h.inv, frame.b);
        const slotReq = pressedSlot(frame.b);
        if (slotReq >= 1 && slotReq <= 7) {
          const reqHeal = HEAL_BY_SLOT[slotReq];
          if (reqHeal && p.mode.kind === 'on-foot' && p.alive && !p.ragdoll) {
            if (!tryStartHeal(h.inv, reqHeal, p.hp, p.shield, MOVE.maxHp, MOVE.maxShield) && !h.inv.using) selectHotbar(h.inv, slotReq);
          } else selectHotbar(h.inv, slotReq);
        }
        if ((frame.b & BTN.SWAP_P) !== 0) swapWeaponSlot(h.inv);
        if (reloadBeforeSwap && h.inv.reloading <= 0) events.push({ kind: 'reload-cancel', actorId: h.id });
        stepHumanReload(h, frame, events);

        if (p.ragdoll) {
          stepPlayerRagdoll(p, world, DT);
          continue;
        }

        const interactPressed = (frame.b & BTN.INTERACT_P) !== 0;

        const wasDriving = p.mode.kind === 'driving';
        if (p.mode.kind === 'entering-vehicle' || p.mode.kind === 'bench') world.dynamicColliders = builds.pieces.map(buildPieceBox);
        const transitioning = stepBench(p, frame, world, street.fleet, DT) || stepVehicleTransition(h.id, p, street.fleet, world, DT, events, frame);
        world.dynamicColliders = [];
        if (!wasDriving && p.mode.kind === 'driving') {
          const entered = vehicles.find((cand) => cand.id === (p.mode.kind === 'driving' ? p.mode.vehicleId : -1));
          resetManualTransient(h.manualDrive, entered?.car.gear ?? 0);
        }
        if (transitioning) continue;

        if (p.mode.kind === 'driving') {
          const vid = p.mode.vehicleId;
          const vehicle = vehicles.find((cand) => cand.id === vid);
          if (!vehicle || interactPressed) {
            resetManualTransient(h.manualDrive);
            exitDrivenVehicle(h.id, p, vehicle, world, events);
          } else {
            h.lastVehicleId = vehicle.id; if (vehicle.id === h.garageVehicleId && vehicle.tune !== h.resolvedTune) vehicle.tune = h.resolvedTune;
            driverFrames.set(vehicle.id, frame);
            if ((frame.b & BTN.HORN) !== 0 && sim.tick >= h.hornReadyTick) {
              h.hornReadyTick = sim.tick + SIM_RULES.hornCooldownTicks;
              events.push({ kind: 'horn', vehicleId: vehicle.id });
            }
          }
        } else if (p.alive) {
          const builtBoxes = world.fallCover;
          world.dynamicColliders = [...world.vehicleSurfaces, ...builtBoxes];
          stepPlayerOnFoot(p, frame, world, DT, h.inv.using !== null);
          world.dynamicColliders = [];
          if (M.hypot(p.vx, p.vz) >= 0.25) nudgeInteriorProps(world.malibu.interiorProps, p.x, p.y, p.z, p.vx, p.vz, 0.38, p.height);
          if (p.sprinting) stepSprintBargeDoor(world.malibu, p, events);
          tryAutoPickups(h.id, p, h.inv, events);
          h.inBrBeacon = false;

          if (interactPressed) {
            world.dynamicColliders = builtBoxes;
            const action = actionFor(p);
            const chestNear = nearestClosedChest(loot, p.x, p.y, p.z);
            const itemNear = nearestWeaponItem(loot, p.x, p.y, p.z);
            const otherDist = closestPointDist(p, [action?.kind === 'vehicle' ? action.vehicle.car : null, chestNear, itemNear?.payload.kind === 'weapon' ? itemNear : null]);
            const didDoor = (!action || action.kind !== 'bench') && tryInteractDoor(world.malibu, p, otherDist, events, (t) => placePlayerOnFoot(p, t.x, t.y, t.z, t.yaw, false));
            const started = !didDoor && (action?.kind === 'bench' || (action && street.board(h.id, p, action.vehicle, frame.b, events)));
            world.dynamicColliders = [];
            if (didDoor) {
              h.inv.using = null; h.openingChestId = null;
            } else if (action) {
              if (started) {
                if (action.kind === 'bench') approachBench(p, action, frame.b);
                else h.lastVehicleId = action.vehicle.id;
                h.inv.using = null; h.openingChestId = null;
              }
            } else if (chestNear) {
              const dur = chestNear.special ? LOOT_RULES.specialChestSeconds : LOOT_RULES.chestOpenSeconds;
              h.openingChestId = chestNear.id; h.openingRemaining = dur; h.openingTotal = dur;
            } else if (itemNear && itemNear.payload.kind === 'weapon') {
              const dropped = pickupWeapon(h.inv, itemNear.payload.weapon, itemNear.payload.rarity, itemNear.payload.mag, true);
              const idx = loot.items.indexOf(itemNear);
              if (idx >= 0) loot.items.splice(idx, 1);
              events.push({ kind: 'pickup', actorId: h.id, label: formatWeaponLootLabel(itemNear.payload.weapon, itemNear.payload.rarity, isWeaponUpgrade(itemNear.payload.weapon, itemNear.payload.rarity, dropped)) });
              if (dropped) spawnLoot(loot, p.x, p.y, p.z, { kind: 'weapon', weapon: dropped.id, rarity: dropped.rarity, mag: dropped.mag }, true);
            }
          }

          if (h.openingChestId !== null) {
            const chest = loot.chests.find((c) => c.id === h.openingChestId);
            const stillHolding = (frame.b & BTN.INTERACT) !== 0 && (frame.b & BTN.FIRE) === 0;
            const inReach = chest && !chest.opened && M.hypot(chest.x - p.x, chest.z - p.z) <= LOOT_RULES.chestOpenRadius + 0.3;
            if (!chest || !stillHolding || !inReach) {
              h.openingChestId = null;
              h.openingRemaining = 0;
            } else {
              h.openingRemaining -= DT;
              if (h.openingRemaining <= 0) {
                const spilled = spillChest(loot, chest, rng, world);
                h.openingChestId = null;
                const bonus = chest.special ? SIM_RULES.supplyChestReward : SIM_RULES.chestReward;
                h.cash += bonus;
                events.push({ kind: 'chest-opened', chestId: chest.id }, { kind: 'cash', actorId: h.id, delta: bonus, reason: formatChestCashReason(chest.special, spilled) });
              }
            }
          }

          const healSlot = HEAL_BY_SLOT[h.inv.activeSlot];
          if (healSlot && (frame.b & BTN.FIRE_P) !== 0) {
            tryStartHeal(h.inv, healSlot, p.hp, p.shield, MOVE.maxHp, MOVE.maxShield);
          }

          stepHumanFire(h, frame, events, {
            mode, brElapsed: sim.brElapsed, brGraceSeconds: SIM_RULES.brGraceSeconds, witnessRange: SIM_RULES.witnessRange,
            targets: allCombatTargets, bots, vehicles, builds, police, loot, world, rng,
            isOfficer: (id) => street.patrols.isOfficer(id), remoteShotClip: sim.remoteShotClip, onEliminated: elimHandler,
          });
        }
      }

      for (const vehicle of vehicles) {
        const driverFrame = driverFrames.get(vehicle.id), input = driverFrame ? carInputFromFrame(driverFrame) : IDLE_INPUT;
        const driver = vehicle.driverId !== null ? humans.get(vehicle.driverId) : undefined;
        stepVehicle(
          vehicle, input, world, DT, sim.wetness, driver?.manualDrive,
          driver ? () => events.push({ kind: 'launch-control', actorId: driver.id }) : undefined,
        );
        stepVehicleInteriorInteractions(world.malibu, vehicle, Boolean(driverFrame && (driverFrame.b & BTN.HORN) !== 0), events);
      }
      street.contacts(DT, humans.has(1) ? 1 : humans.keys().next().value ?? -1);
      if (mode === 'freeroam') resolveCitizenVehicleContacts(vehicles, sim.citizenBridge.colliders, sim.citizenBridge.onImpact);
      stepVehicleWrecks(vehicles, Array.from(humans.values(), (h) => ({ x: h.player.x, z: h.player.z })), world, DT);
      stepBreakableProps(world.malibu, DT);
      for (const h of humans.values()) {
        const vid = h.player.mode.kind === 'driving' ? h.player.mode.vehicleId : null;
        const v = vid !== null ? vehicles.find((cand) => cand.id === vid) ?? null : null;
        let dEvt: DriftEvent | null = null;
        if (!v) {
          h.garageId = null;
          if (h.drift.active) {
            const lastV = h.lastVehicleId !== null ? vehicles.find((cand) => cand.id === h.lastVehicleId) : null;
            const canBank = h.player.alive && h.player.ragdoll === null && (!lastV || (lastV.hp > 0 && lastV.car.impact <= DRIFT_SCORE.failImpact));
            dEvt = settleDriftScore(h.drift, canBank);
          }
        } else {
          const seat = driverSeatWorld(v);
          h.player.x = seat.x; h.player.y = seat.y; h.player.z = seat.z;
          h.player.vx = v.car.vx; h.player.vz = v.car.vz; h.player.yaw = v.car.yaw;
          dEvt = stepDriftScore(h.drift, { slip: v.car.slip, speed: v.car.speed, onRoad: v.car.onRoad, grounded: !v.air.airborne, impact: v.car.impact }, DT);
          const nearG = garageAt(world.malibu, v.car.x, v.car.z);
          h.garageId = nearG ? nearG.id : null;
          if (v.car.speed >= IMPACT_RULES.minHitSpeed) {
            resolveVehicleActorStrikes(h.id, h.name, 'Malibu Coupe', v, allCombatTargets(), vehicles, loot, elimHandler, events, world, (t) => {
              if (mode === 'freeroam') { const ramBot = bots.find((b) => b.id === t.id); if (ramBot) { provokeBot(ramBot, v.car.x, v.car.z); provokeBotsNear(bots, t.player.x, t.player.z, CITY_LOCAL_TUNE.attackProvokeRange); } }
            });
            for (let i = builds.pieces.length - 1; i >= 0; i--) {
              const bp = builds.pieces[i];
              if (!bp) continue;
              if (M.hypot(bp.x - v.car.x, bp.z - v.car.z) < 2.4 && Math.abs(bp.y - v.air.y) < 2.2) {
                if (damageBuildPiece(builds, bp.id, 200, world)) events.push({ kind: 'build-broken', pieceId: bp.id });
              }
            }
          }
        }
        if (dEvt?.kind === 'bank') {
          h.cash += Math.round(dEvt.points * 0.25);
          events.push({ kind: 'drift-banked', actorId: h.id, points: dEvt.points, best: dEvt.best });
        } else if (dEvt?.kind === 'fail') {
          events.push({ kind: 'drift-failed', actorId: h.id, lost: dEvt.lost });
        }
      }

      const dropTick = stepSupplyDrops(supplyDrops, world, rng, DT, !sim.remoteManagedDrops);
      if (dropTick.launched) events.push({ kind: 'supply-drop', stage: 'launched', x: dropTick.launched.x, z: dropTick.launched.z });
      for (const landed of dropTick.landed) {
        addSupplyChest(loot, landed.x, landed.groundY, landed.z, landed.yaw);
        if (mode === 'freeroam') rallyBotsToSpot(bots, landed.x, landed.z, 2, 180);
        events.push({ kind: 'supply-drop', stage: 'landed', x: landed.x, z: landed.z });
      }

      const throwEvents = stepThrowables(throwables, world, DT);
      if (throwEvents.length > 0) {
        resolveThrowableEvents(throwEvents, events, {
          mode, targets: allCombatTargets(), bots, vehicles, builds, police, loot, world, onEliminated: elimHandler,
        });
      }
      if (world.malibu.interiorProps.activeIds.size > 0) {
        stepWorldInteriorProps(DT, events, { mode, targets: allCombatTargets(), bots, vehicles, builds, police, loot, world, onEliminated: elimHandler });
      }

      const targets = allCombatTargets(), botIds = new Set(bots.map((b) => b.id));
      botGlobalThrowCooldown = Math.max(0, botGlobalThrowCooldown - DT);
      const targetViews: TargetView[] = targets.map((t) => ({ id: t.id, x: t.player.x, y: t.player.y, z: t.player.z, vx: t.player.vx, vz: t.player.vz, driving: t.player.mode.kind === 'driving', alive: t.player.alive, chute: t.player.chute, isBot: botIds.has(t.id) }));
      const botVehicles = world.vehicleSurfaces.filter((s) => M.hypot(s.vx, s.vz) < IMPACT_RULES.minHitSpeed);
      const buildDynamicColliders = () => builds.pieces.length === 0 ? botVehicles : [...botVehicles, ...builds.pieces.map((bp) => buildPieceBox(bp))];
      let botDynamicColliders = buildDynamicColliders();
      const dropSites = supplyDrops.active.map((d) => ({ x: d.x, z: d.z }));
      const stepBot = (bot: BotActor, canFire: boolean, brStorm: boolean, botDt = DT): void => {
        if (bot.player.ragdoll) stepPlayerRagdoll(bot.player, world, botDt);
        if (!bot.player.alive) {
          if (!brStorm && sim.tick % 480 === (bot.id * 37) % 480) {
            const spot = pickBotRespawnSpot(map.playerSpawns, Array.from(humans.values(), (h) => h.player), bot.id + sim.tick) ?? { x: 14, y: 0, z: 248, yaw: 0 };
            bot.player.hp = MOVE.maxHp; bot.player.shield = 50; bot.player.alive = true;
            bot.alertTimer = 0; bot.provokedTimer = 0; bot.peacefulPause = 0; bot.cachedTargetId = null; bot.healCooldown = 0; bot.thinkTimer = 0;
            bot.tactics.throwCooldown = 0; bot.tactics.lastDamagedAge = BOT_TACTICS.initialDamagedAge; clearBotRetreat(bot.tactics);
            giveBotFreeroamLoadout(bot.inv, bot.id + sim.tick, rng);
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
          freeroam: !brStorm, vehicles, builds, dropSites, smokeClouds: throwables.clouds, globalThrowCooldown: botGlobalThrowCooldown,
          onThrow: canFire ? (decision) => {
            if (throwables.projectiles.length >= THROWABLE_SIM.maxActive || !consumeThrowable(bot.inv, decision.kind)) return;
            const fx = M.sin(decision.aimYaw), fz = M.cos(decision.aimYaw), eyeY = bot.player.y + BOT_TACTICS.throwOriginHeight;
            const reach = Math.max(0.05, Math.min(0.55, world.shotRayDist({ x: bot.player.x, y: eyeY, z: bot.player.z }, { x: fx, y: 0, z: fz }, 0.71) - 0.16));
            const origin = { x: bot.player.x + fx * reach, y: eyeY, z: bot.player.z + fz * reach };
            const vel = computeThrowVelocity(decision.aimYaw, decision.aimPitch, decision.kind, bot.player.vx, bot.player.vz);
            spawnThrowable(throwables, bot.id, bot.name, decision.kind, origin, vel, decision.cookSeconds);
            recordBotThrow(bot.tactics);
            botGlobalThrowCooldown = BOT_TACTICS.globalThrowCooldownSeconds;
            events.push({ kind: 'throwable-thrown', actorId: bot.id, throwable: decision.kind, x: origin.x, y: origin.y, z: origin.z });
          } : undefined,
        });
        world.dynamicColliders = botDynamicColliders; stepPlayerOnFoot(bot.player, bFrame, world, botDt, false); world.dynamicColliders = [];
        tryAutoPickups(bot.id, bot.player, bot.inv, events);
        if ((bFrame.b & BTN.SWAP_P) !== 0) swapWeaponSlot(bot.inv);
        if ((bFrame.b & BTN.RELOAD_P) !== 0) startReload(bot.inv);
        if ((bFrame.b & BTN.FIRE) !== 0 && canFire) {
          const piecesBefore = builds.pieces.length;
          fireActorWeapon(bot, targets, false, brStorm ? 0.015 : 0.02, world, rng, vehicles, mode === 'freeroam' ? police.cops : [], loot, elimHandler, events, undefined, builds);
          if (piecesBefore > 0 && builds.pieces.length !== piecesBefore) botDynamicColliders = buildDynamicColliders();
        }
        if (brStorm && outsideZone(zone, bot.player.x, bot.player.z) && sim.tick % TICK_HZ === 0) {
          applyCombatDamage(0, 'The Storm', bot, zone.dps, 'Storm', true, vehicles, loot, elimHandler, events, undefined, undefined, false, world);
        }
      };

      if (mode === 'freeroam') {
        const humanList = Array.from(humans.values());
        for (const bot of bots) {
          const calm = bot.player.alive && !bot.player.ragdoll && bot.player.grounded && bot.alertTimer <= 0 && bot.provokedTimer <= 0 && bot.id !== bounty.targetBotId;
          const distant = calm && humanList.length > 0 && humanList.every((h) => (bot.player.x - h.player.x) ** 2 + (bot.player.z - h.player.z) ** 2 >= 19_600);
          if (!distant) stepBot(bot, true, false, DT);
          else if ((sim.tick + bot.id) % 4 === 0) stepBot(bot, true, false, DT * 4);
        }
        resolveCopPedestrianHits(police.cops, targets, vehicles, loot, elimHandler, events, world); if (humans.size === 0) return events;
        const primary = sim.primaryHuman();
        stepBounty(bounty, bots, primary.player.x, primary.player.z, DT);
        if (!primary.player.alive) {
          primary.respawnTimer += DT;
          if (primary.respawnTimer >= SIM_RULES.freeroamRespawnSeconds) { primary.respawnTimer = 0; respawnFreeroamHuman(primary); }
        } else primary.respawnTimer = 0;
        const driven = primary.player.mode.kind === 'driving' ? vehicles.find((cand) => cand.id === (primary.player.mode.kind === 'driving' ? primary.player.mode.vehicleId : -1)) : null;
        let policeTarget = driven?.car, bottom = driven?.air.y ?? primary.player.y;
        if (!policeTarget) {
          footProxyCar.x = primary.player.x; footProxyCar.z = primary.player.z; footProxyCar.vx = primary.player.vx; footProxyCar.vz = primary.player.vz;
          footProxyCar.yaw = primary.player.yaw; footProxyCar.speed = footProxyCar.forwardSpeed = M.hypot(primary.player.vx, primary.player.vz);
          policeTarget = footProxyCar; bottom = primary.player.y;
        }
        applyPoliceEvents(stepPolice(police, world.malibu, policeTarget, DT, () => rng.next(), bottom, !driven, throwables.clouds, { shelter: sim.shelter, headlightsOff: sim.headlightsOff }), primary, driven ?? null, world, events);
        street.patrols.step(primary, street.fleet, vehicles, loot, rng, elimHandler, events);
      } else {
        sim.brElapsed += DT;
        if (stepZone(zone, map.brRadius, rng, DT)) events.push({ kind: 'zone-closing', phase: zone.phase + 1 });
        for (const bot of bots) stepBot(bot, sim.brElapsed >= SIM_RULES.brGraceSeconds, true);
        for (const h of humans.values()) {
          if (!h.player.alive || !outsideZone(zone, h.player.x, h.player.z)) continue;
          h.stormCarry += zone.dps * DT;
          if (h.stormCarry >= 1) {
            const dmg = Math.floor(h.stormCarry);
            h.stormCarry -= dmg;
            applyCombatDamage(0, 'The Storm', h, dmg, 'Storm', true, vehicles, loot, elimHandler, events, undefined, undefined, false, world);
          }
        }
        if (!sim.brFinished && sim.aliveCount() <= 1) {
          sim.brFinished = true;
          for (const h of humans.values()) {
            if (!h.player.alive) continue;
            h.place = 1;
            h.cash += SIM_RULES.brWinReward;
            sim.brWinnerName = h.name;
            events.push({ kind: 'br-result', won: true, place: 1, kills: h.kills, reward: SIM_RULES.brWinReward + h.kills * COMBAT_RULES.brKillReward });
          }
          if (!sim.brWinnerName) sim.brWinnerName = bots.find((b) => b.player.alive)?.name ?? 'Storm';
        }
      }
      for (const v of vehicles) if (v.driverId !== null) {
        const h = humans.get(v.driverId);
        if (h && ejectDriver(v, h.player)) { h.garageId = null; h.inv.using = null; resetManualTransient(h.manualDrive); }
      }
      return events;
    },
    hash() {
      const h = createHasher(); h.int(sim.tick); h.str(mode);
      for (const human of humans.values()) {
        h.int(human.id); h.num(human.player.x); h.num(human.player.y); h.num(human.player.z); h.num(human.player.hp); h.str(human.player.mode.kind);
      }
      for (const v of vehicles) { h.int(v.id); h.num(v.car.x); h.num(v.car.z); h.num(v.car.yaw); }
      for (const b of bots) { h.int(b.id); h.num(b.player.x); h.num(b.player.z); h.num(b.player.hp); }
      return h.hex();
    },
  };
  if (mode === 'br') sim.switchMode('br');
  return sim;
}
