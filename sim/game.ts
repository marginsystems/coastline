import { ejectDriver } from './ejection.ts';
import { createChassis } from './chassis.ts';
import { createStreetFleet } from './street-fleet.ts';
import type { TownCar } from './world/town.ts';
import { recoverActor } from './recovery.ts';
import { stepVehicleTransition } from './boarding.ts';
import { applyPoliceEvents, BOUNTY_RULES, createBountyState, recallVehicleNear, stepBounty, type BountyState } from './bounties.ts';
import { BUILD_GRID, buildPieceBox, computeBuildPreview, createBuildState, damageBuildPiece, findBuildPieceInFront, placeBuildPiece, type BuildState } from './building.ts';
import { createSupplyDropState, stepSupplyDrops, type SupplyDropState } from './supply-drops.ts';
import { M } from './dmath.ts';
import { clamp } from './math.ts';
import { DT, TICK_HZ } from './clock.ts';
import { createCar, IDLE_INPUT, type CarInput } from './car.ts';
import { applyCombatDamage, COMBAT_RULES, fireActorWeapon, type CombatTarget, type SimEvent } from './combat.ts';
import { createDriftScore, DRIFT_SCORE, settleDriftScore, stepDriftScore, type DriftEvent, type DriftScore } from './drift-score.ts';
import { createHasher } from './hash.ts';
import { stepExpression } from './expression.ts';
import { BTN, pressedSlot, type InputFrame } from './input.ts';
import { activeWeapon, completeHealUse, createInventory, finishReload, formatWeaponSwapPrompt, giveFreeroamLoadout, HEAL_BY_SLOT, pickQuickHeal, pickupWeapon, selectHotbar, startReload, swapWeaponSlot, tryStartHeal, type Inventory } from './inventory.ts';
import { addSupplyChest, collectAutoPickups, createLootState, formatChestCashReason, formatWeaponLootLabel, isWeaponUpgrade, LOOT_RULES, nearestClosedChest, nearestWeaponItem, spawnLoot, spillChest, type LootState } from './loot.ts';
import { createPlayerState, launchPlayerRagdoll, MOVE, placePlayerOnFoot, stepPlayerOnFoot, stepPlayerRagdoll, type PlayerState } from './player.ts';
import { createRng, type Rng } from './rng.ts';
import { createRapierPhysics, type Rapier } from './physics.ts';
import { CAR_TUNES, carTuneFor, type CarTune, type CarTuneId } from './tuning.ts';
import { resolveCopPedestrianHits, strikeTargetWithVehicle } from './vehicle-impacts.ts';
import { damageDrivenVehicle } from './vehicle-wreck.ts';
import { applyGaragePerformance, driverSeatWorld, findSafeExitSpot, resetVehicleToRoad, spawnVehicles, stepVehicle, stepVehicleWrecks, VEHICLE_SIM, vehicleCoverColliders, type GaragePerformanceFlags, type Vehicle } from './vehicles.ts';
import { WEAPONS } from './weapons.ts';
import { clearHeat, copWitnesses, createPolice, reportCrime, stepPolice, type Police } from './world/police.ts';
import { garageAt, stepBreakableProps, type Garage, type World as MalibuWorld } from './world/world.ts';
import { createWorld, type CoastlineMapMeta, type World } from './world.ts';
import type { Vec3 } from './vec.ts';
import { createZone, outsideZone, stepZone, type ZoneState } from './zone.ts';
import { alertBot, botThink, giveBotFreeroamLoadout, pickBotRespawnSpot, rallyBotsToSpot, spawnBots, type BotActor, type TargetView } from './bots.ts';

export type { SimEvent } from './combat.ts';
export type GameMode = 'freeroam' | 'br';

export const SIM_RULES = {
  cityBotCount: 8, brBotCount: 12, brGraceSeconds: 3, vehicleRamMinSpeed: 11,
  vehicleRamDamagePerSpeed: 3.4, brWinReward: 2500, witnessRange: 95, hornCooldownTicks: 40,
  recoilPitchRecovery: 7, recoilYawRecovery: 12, killReward: 150, chestReward: 100, supplyChestReward: 250, freeroamRespawnSeconds: 2.6,
} as const;

const recoilPitchDecay = M.exp(-SIM_RULES.recoilPitchRecovery * DT);
const recoilYawDecay = M.exp(-SIM_RULES.recoilYawRecovery * DT);

export interface HumanActor {
  readonly id: number; readonly name: string; readonly player: PlayerState; readonly inv: Inventory; readonly drift: DriftScore;
  kills: number; streak: number; bestStreak: number; cash: number; materials: number; hammerSwingTimer: number; recallCooldown: number; lastVehicleId: number | null;
  openingChestId: number | null; openingRemaining: number; openingTotal: number;
  recoilPitch: number; recoilYaw: number; bloom: number; stormCarry: number; place: number;
  garageId: string | null; inBrBeacon: boolean; respawnTimer: number; hornReadyTick: number; tuneId: CarTuneId; garageUpgrades: GaragePerformanceFlags; resolvedTune: CarTune;
}

export type InteractPrompt =
  | { readonly kind: 'vehicle'; readonly label: string; readonly vehicleId: number }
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
  remoteManagedDrops: boolean;
  remoteShotClip: ((origin: Vec3, dir: Vec3, maxDist: number) => number | null) | null;
  brElapsed: number;
  brFinished: boolean;
  brWinnerName: string | null;
  readonly humans: Map<number, HumanActor>;
  readonly bots: BotActor[];
  readonly vehicles: Vehicle[];
  readonly builds: BuildState;
  readonly supplyDrops: SupplyDropState;
  readonly bounty: BountyState;
  loot: LootState;
  zone: ZoneState;
  readonly police: Police;
  readonly street: ReturnType<typeof createStreetFleet>;
  addHuman(id: number, name: string): HumanActor;
  removeHuman(id: number): void;
  primaryHuman(): HumanActor;
  switchMode(mode: GameMode): SimEvent[];
  interactPrompt(actorId: number): InteractPrompt;
  setGarageUpgrades(actorId: number, upgrades: GaragePerformanceFlags): void;
  aliveCount(): number;
  hitActorFromTraffic(actorId: number, carX: number, carZ: number, carVx: number, carVz: number, speed: number): SimEvent[];
  applyExternalDamage(actorId: number, attackerName: string, weaponLabel: string, damage: number, fromX: number, fromZ: number, launch?: { readonly vx: number; readonly vy: number; readonly vz: number }): { readonly killed: boolean; readonly events: SimEvent[] };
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
      lastVehicleId: vehicles[0]?.id ?? null,
      openingChestId: null, openingRemaining: 0, openingTotal: 0,
      recoilPitch: 0, recoilYaw: 0, bloom: 0, stormCarry: 0, place: 0, garageId: null, inBrBeacon: false, respawnTimer: 0, hornReadyTick: 0, tuneId: 'street', garageUpgrades: { ecu: false, roadTyres: false }, resolvedTune: CAR_TUNES.street,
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
    remoteManagedDrops: false,
    remoteShotClip: null,
    brElapsed: 0,
    brFinished: false,
    brWinnerName: null,
    humans,
    bots,
    vehicles,
    builds,
    supplyDrops,
    bounty,
    get loot() { return loot; },
    set loot(next) { loot = next; },
    get zone() { return zone; },
    set zone(next) { zone = next; },
    police, street,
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
      h.resolvedTune = applyGaragePerformance(carTuneFor(h.tuneId), h.garageUpgrades);
      if (h.player.mode.kind === 'driving') { const v = vehicles.find((cand) => cand.id === (h.player.mode.kind === 'driving' ? h.player.mode.vehicleId : -1)); if (v) { v.tune = h.resolvedTune; v.car.armorScale = h.resolvedTune.armorScale ?? 1; } }
    },
    switchMode(nextMode) {
      mode = nextMode;
      sim.mode = nextMode;
      rng = createRng(seed + sim.tick + (nextMode === 'br' ? 997 : 31));
      resetVehicles();
      street.reset();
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
          h.inv.using = null;
          h.inv.reloading = 0;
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
    applyExternalDamage(actorId, attackerName, weaponLabel, damage, fromX, fromZ, launch) {
      const evts: SimEvent[] = [];
      const target = humans.get(actorId);
      if (!target || !target.player.alive || target.player.recovery > 0 || damage <= 0) return { killed: false, events: evts };
      const wasOnFoot = target.player.mode.kind === 'on-foot';
      const res = applyCombatDamage(0, attackerName, target, damage, weaponLabel, false, vehicles, loot, onEliminated(evts), evts, fromX, fromZ, false, world);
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
      const veh = street.nearest(p);
      if (veh) return { kind: 'vehicle', label: street.label(veh), vehicleId: veh.id };
      const chest = nearestClosedChest(loot, p.x, p.y, p.z);
      if (chest) {
        const progress = h.openingChestId === chest.id && h.openingTotal > 0 ? 1 - h.openingRemaining / h.openingTotal : 0;
        return { kind: 'chest', label: chest.special ? '[Hold F] Open Rare Chest' : '[Hold F] Open Chest', chestId: chest.id, progress };
      }
      const item = nearestWeaponItem(loot, p.x, p.y, p.z);
      if (item && item.payload.kind === 'weapon') {
        return { kind: 'weapon', label: formatWeaponSwapPrompt(h.inv, item.payload.weapon, item.payload.rarity), itemId: item.id };
      }
      return null;
    },
    step(frames) {
      const events: SimEvent[] = []; sim.tick++;

      const respawnFreeroamHuman = (target: HumanActor): void => {
        recoverActor(target, world);
        if (target === sim.primaryHuman()) clearHeat(police, world.malibu, target.player);
      };

      let modeRequest: GameMode | null = null;
      for (const h of humans.values()) {
        const frame = frames.get(h.id) ?? { b: 0, yaw: h.player.yaw, pitch: h.player.pitch };
        if (frame.cmd?.kind === 'join-br' && mode !== 'br') modeRequest = 'br';
        if (frame.cmd?.kind === 'leave-br' && mode !== 'freeroam') modeRequest = 'freeroam';
        if (h.player.recovery > 0) continue;
        if (frame.cmd?.kind === 'respawn' && mode === 'freeroam' && !h.player.alive) {
          releaseHumanVehicle(h);
          respawnFreeroamHuman(h);
        }
        if (frame.cmd?.kind === 'reset-car' && h.player.mode.kind === 'driving') {
          const v = vehicles.find((cand) => cand.id === (h.player.mode.kind === 'driving' ? h.player.mode.vehicleId : -1));
          if (v) {
            resetVehicleToRoad(v, world, vehicles);
            events.push({ kind: 'vehicle-reset', actorId: h.id, vehicleId: v.id });
            const rd = settleDriftScore(h.drift, false);
            if (rd?.kind === 'fail') events.push({ kind: 'drift-failed', actorId: h.id, lost: rd.lost });
          }
        }
        if (frame.cmd?.kind === 'recall-car' && h.player.mode.kind === 'on-foot' && h.player.alive && h.recallCooldown <= 0) {
          const target = (h.lastVehicleId !== null ? vehicles.find((cand) => cand.id === h.lastVehicleId) : undefined) ?? vehicles[0];
          const delivered = target !== undefined && recallVehicleNear(target, h.player.x, h.player.z, world, vehicles);
          if (delivered) h.recallCooldown = BOUNTY_RULES.recallCooldownSeconds;
          events.push({ kind: 'vehicle-recall', actorId: h.id, delivered });
        }
        if (frame.cmd?.kind === 'quick-heal' && h.player.mode.kind === 'on-foot' && h.player.alive && !h.player.ragdoll) {
          const pick = pickQuickHeal(h.inv, h.player.hp, h.player.shield, MOVE.maxHp, MOVE.maxShield);
          if (pick) tryStartHeal(h.inv, pick, h.player.hp, h.player.shield, MOVE.maxHp, MOVE.maxShield);
        }
        if (frame.cmd?.kind === 'repair' && h.player.mode.kind === 'driving') {
          const v = vehicles.find((cand) => cand.id === (h.player.mode.kind === 'driving' ? h.player.mode.vehicleId : -1));
          if (v) { v.hp = VEHICLE_SIM.maxHp; v.car.damage = 0; v.car.structure = createChassis(v.kind); clearHeat(police, world.malibu, v.car); }
        }
        if (frame.cmd?.kind === 'tune') { h.tuneId = frame.cmd.tuneId; h.resolvedTune = applyGaragePerformance(carTuneFor(h.tuneId), h.garageUpgrades); }
        if (frame.cmd?.kind === 'place-build' && h.player.mode.kind === 'on-foot' && h.player.alive) {
          if (h.materials >= BUILD_GRID.materialCost) {
            const preview = computeBuildPreview(frame.cmd.buildKind, h.player.x, h.player.y, h.player.z, h.player.yaw, frame.cmd.rotSteps, world, builds, vehicles);
            const placed = placeBuildPiece(builds, preview, h.id);
            if (placed) {
              h.materials -= BUILD_GRID.materialCost;
              h.hammerSwingTimer = 0.28;
              events.push({ kind: 'build-placed', pieceId: placed.id });
            }
          }
        }
        if (frame.cmd?.kind === 'hammer-swing' && h.player.mode.kind === 'on-foot' && h.player.alive && h.hammerSwingTimer <= 0) {
          h.hammerSwingTimer = 0.36;
          const cp = M.cos(h.player.pitch);
          const dir = { x: M.sin(h.player.yaw) * cp, y: M.sin(h.player.pitch), z: M.cos(h.player.yaw) * cp };
          const hitPiece = findBuildPieceInFront(builds, { x: h.player.x, y: h.player.y + BUILD_GRID.hammerEyeHeight, z: h.player.z }, dir, BUILD_GRID.hammerReach);
          if (hitPiece) {
            const broken = damageBuildPiece(builds, hitPiece.id, BUILD_GRID.hammerDamage);
            h.materials += BUILD_GRID.harvestReward;
            if (broken) events.push({ kind: 'build-broken', pieceId: hitPiece.id });
            events.push({ kind: 'hammer', actorId: h.id, hit: true });
          } else {
            h.materials += 6;
            events.push({ kind: 'hammer', actorId: h.id, hit: false });
          }
        }
      }

      if (modeRequest) events.push(...sim.switchMode(modeRequest));
      const driverFrames = new Map<number, InputFrame>();
      const elimHandler = onEliminated(events);

      street.refresh(mode === 'freeroam');
      if (world.phys) {
        world.phys.syncBuiltPieces(builds.pieces, builds.version);
        world.phys.syncVehicles(street.fleet.map((v) => ({ id: v.id, kind: v.kind, x: v.car.x, y: v.air.y, z: v.car.z, yaw: v.car.yaw })));
      }

      for (const h of humans.values()) {
        const frame = frames.get(h.id) ?? { b: 0, yaw: h.player.yaw, pitch: h.player.pitch };
        const p = h.player;
        if (p.recovery > 0) { p.recovery = Math.max(0, p.recovery - DT); continue; }
        h.inv.cooldown = Math.max(0, h.inv.cooldown - DT);
        h.hammerSwingTimer = Math.max(0, h.hammerSwingTimer - DT);
        h.recallCooldown = Math.max(0, h.recallCooldown - DT);
        h.recoilPitch *= recoilPitchDecay;
        h.recoilYaw *= recoilYawDecay;
        h.bloom = Math.max(0, h.bloom - 0.08 * DT);

        if (h.inv.reloading > 0) {
          h.inv.reloading -= DT;
          if (h.inv.reloading <= 0) finishReload(h.inv);
        }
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
        if ((frame.b & BTN.RELOAD_P) !== 0 && p.mode.kind === 'on-foot' && p.alive && !p.ragdoll) {
          if (startReload(h.inv)) {
            const w = activeWeapon(h.inv);
            if (w) events.push({ kind: 'reload', actorId: h.id, weapon: w.id, duration: h.inv.reloadTotal });
          }
        }

        if (p.ragdoll) {
          stepPlayerRagdoll(p, world, DT);
          continue;
        }

        const interactPressed = (frame.b & BTN.INTERACT_P) !== 0;

        if (p.mode.kind === 'entering-vehicle') world.dynamicColliders = builds.pieces.map((bp) => buildPieceBox(bp));
        const transitioning = stepVehicleTransition(h.id, p, street.fleet, world, DT, events, frame);
        world.dynamicColliders = [];
        if (transitioning) continue;

        if (p.mode.kind === 'driving') {
          const vid = p.mode.vehicleId;
          const vehicle = vehicles.find((cand) => cand.id === vid);
          if (!vehicle || interactPressed) {
            if (vehicle) {
              vehicle.driverId = null;
              const exit = findSafeExitSpot(vehicle, world, MOVE.standHeight);
              p.mode = { kind: 'exiting-vehicle', vehicleId: vehicle.id, progress: 0, duration: MOVE.exitSeconds, exitX: exit.x, exitY: exit.y, exitZ: exit.z };
            } else {
              p.mode = { kind: 'on-foot' };
            }
          } else {
            h.lastVehicleId = vehicle.id; if (vehicle.tune !== h.resolvedTune) vehicle.tune = h.resolvedTune;
            driverFrames.set(vehicle.id, frame);
            if ((frame.b & BTN.HORN) !== 0 && sim.tick >= h.hornReadyTick) {
              h.hornReadyTick = sim.tick + SIM_RULES.hornCooldownTicks;
              events.push({ kind: 'horn', vehicleId: vehicle.id });
            }
          }
        } else if (p.alive) {
          const builtBoxes = builds.pieces.map((bp) => buildPieceBox(bp));
          world.dynamicColliders = [...vehicleCoverColliders(street.fleet), ...builtBoxes];
          stepPlayerOnFoot(p, frame, world, DT, h.inv.using !== null);
          world.dynamicColliders = [];
          tryAutoPickups(h.id, p, h.inv, events);
          h.inBrBeacon = false;

          if (interactPressed) {
            const veh = street.nearest(p);
            if (veh) {
              world.dynamicColliders = builtBoxes;
              const started = street.board(h.id, p, veh, frame.b, events);
              world.dynamicColliders = [];
              if (started) {
                h.lastVehicleId = veh.id;
                h.inv.using = null;
                h.openingChestId = null;
              }
            } else {
              const chest = nearestClosedChest(loot, p.x, p.y, p.z);
              if (chest) {
                const dur = chest.special ? LOOT_RULES.specialChestSeconds : LOOT_RULES.chestOpenSeconds;
                h.openingChestId = chest.id;
                h.openingRemaining = dur;
                h.openingTotal = dur;
              } else {
                const wItem = nearestWeaponItem(loot, p.x, p.y, p.z);
                if (wItem && wItem.payload.kind === 'weapon') {
                  const dropped = pickupWeapon(h.inv, wItem.payload.weapon, wItem.payload.rarity, wItem.payload.mag, true);
                  const idx = loot.items.indexOf(wItem);
                  if (idx >= 0) loot.items.splice(idx, 1);
                  events.push({ kind: 'pickup', actorId: h.id, label: formatWeaponLootLabel(wItem.payload.weapon, wItem.payload.rarity, isWeaponUpgrade(wItem.payload.weapon, wItem.payload.rarity, dropped)) });
                  if (dropped) spawnLoot(loot, p.x, p.y, p.z, { kind: 'weapon', weapon: dropped.id, rarity: dropped.rarity, mag: dropped.mag }, true);
                }
              }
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

          const activeW = activeWeapon(h.inv);
          const canShoot = activeW && p.chute === 'none' && !p.swimming && !p.mantle && (mode === 'freeroam' || sim.brElapsed >= SIM_RULES.brGraceSeconds);
          const trigger = activeW ? (WEAPONS[activeW.id].auto ? (frame.b & BTN.FIRE) !== 0 : (frame.b & BTN.FIRE_P) !== 0) : false;
          if (canShoot && trigger && activeW) {
            if (activeW.mag <= 0 && h.inv.reloading <= 0) {
              if (startReload(h.inv)) events.push({ kind: 'reload', actorId: h.id, weapon: activeW.id, duration: h.inv.reloadTotal });
              else if ((frame.b & BTN.FIRE_P) !== 0) events.push({ kind: 'dry-fire', actorId: h.id });
            } else {
              const eventsBeforeShot = events.length;
              const adsHeld = (frame.b & BTN.ADS) !== 0;
              const fired = fireActorWeapon(
                h, allCombatTargets(), adsHeld, h.bloom, world, rng, vehicles, mode === 'freeroam' ? police.cops : [], loot, elimHandler, events,
                { shoulderLeft: (frame.b & BTN.SHOULDER_L) !== 0, recoilPitch: h.recoilPitch, recoilYaw: h.recoilYaw }, builds,
                h.id === 1 ? sim.remoteShotClip : null,
              );
              if (fired) {
                const def = WEAPONS[activeW.id];
                const adsScale = adsHeld ? 0.72 : 1;
                h.recoilPitch = Math.min(0.28, h.recoilPitch + def.recoilUp * adsScale);
                h.recoilYaw = clamp(h.recoilYaw + rng.range(-def.recoilSide, def.recoilSide) * adsScale, -0.1, 0.1);
                h.bloom = Math.min(0.042, h.bloom + 0.0045);
                if (activeW.mag <= 0 && startReload(h.inv)) {
                  events.push({ kind: 'reload', actorId: h.id, weapon: activeW.id, duration: h.inv.reloadTotal });
                }
                let hitCop = false, copWrecked = false, hitCivilian = false;
                for (let ei = eventsBeforeShot; ei < events.length; ei++) {
                  const ev = events[ei];
                  if (ev?.kind === 'hit') { const hitBot = bots.find((b) => b.id === ev.targetId); if (hitBot) alertBot(hitBot, p.x, p.z); else if (street.patrols.isOfficer(ev.targetId)) hitCop = true; }
                  else if (ev?.kind === 'vehicle-hit') { if (ev.copId !== null) hitCop = true; else hitCivilian = true; }
                  else if (ev?.kind === 'cop-wrecked') copWrecked = true;
                }
                if (mode === 'freeroam' && copWrecked) { h.cash += BOUNTY_RULES.copTakedownReward; events.push({ kind: 'cash', actorId: h.id, delta: BOUNTY_RULES.copTakedownReward, reason: 'Cruiser Takedown' }); }
                if (mode === 'freeroam' && (copWrecked || hitCop || hitCivilian)) {
                  const seen = copWrecked || hitCop || copWitnesses(police, p.x, p.z, SIM_RULES.witnessRange);
                  const crime = reportCrime(police, copWrecked ? 'wrecked-cop' : hitCop ? 'hit-cop' : 'hit-traffic', seen);
                  if (crime?.kind === 'wanted') events.push({ kind: 'wanted', level: crime.level });
                }
              }
            }
          }
        }
      }

      for (const vehicle of vehicles) {
        const driverFrame = driverFrames.get(vehicle.id), input = driverFrame ? carInputFromFrame(driverFrame) : IDLE_INPUT;
        stepVehicle(vehicle, input, world, DT, sim.wetness);
      }
      street.contacts(DT, humans.has(1) ? 1 : humans.keys().next().value ?? -1);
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
          if (v.car.speed >= 3.6) {
            for (const t of allCombatTargets()) {
              if (!t.player.alive) continue;
              if (M.hypot(t.player.x - v.car.x, t.player.z - v.car.z) < 2.25 && Math.abs(t.player.y - v.air.y) < 1.8) {
                strikeTargetWithVehicle(h.id, h.name, 'Malibu Coupe', t, v.car.x, v.car.z, v.car.vx, v.car.vz, v.car.speed, vehicles, loot, elimHandler, events, world);
              }
            }
            for (let i = builds.pieces.length - 1; i >= 0; i--) {
              const bp = builds.pieces[i];
              if (!bp) continue;
              if (M.hypot(bp.x - v.car.x, bp.z - v.car.z) < 2.4 && Math.abs(bp.y - v.air.y) < 2.2) {
                if (damageBuildPiece(builds, bp.id, 200)) events.push({ kind: 'build-broken', pieceId: bp.id });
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

      const targets = allCombatTargets();
      const targetViews: TargetView[] = targets.map((t) => ({ id: t.id, x: t.player.x, y: t.player.y, z: t.player.z, alive: t.player.alive, chute: t.player.chute }));
      const dropSites = supplyDrops.active.map((d) => ({ x: d.x, z: d.z }));
      const stepBot = (bot: BotActor, canFire: boolean, brStorm: boolean): void => {
        if (bot.player.ragdoll) stepPlayerRagdoll(bot.player, world, DT);
        if (!bot.player.alive) {
          if (!brStorm && sim.tick % 480 === (bot.id * 37) % 480) {
            const spot = pickBotRespawnSpot(map.playerSpawns, Array.from(humans.values(), (h) => h.player), bot.id + sim.tick) ?? { x: 14, y: 0, z: 248, yaw: 0 };
            bot.player.hp = MOVE.maxHp; bot.player.shield = 50; bot.player.alive = true;
            bot.alertTimer = 0; bot.cachedTargetId = null; bot.healCooldown = 0; bot.thinkTimer = 0;
            giveBotFreeroamLoadout(bot.inv, bot.id + sim.tick, rng); placePlayerOnFoot(bot.player, spot.x, world.groundAt(spot.x, spot.z), spot.z, 0, false);
          }
          return;
        }
        if (bot.player.ragdoll) return;
        bot.inv.cooldown = Math.max(0, bot.inv.cooldown - DT);
        if (bot.inv.reloading > 0) { bot.inv.reloading -= DT; if (bot.inv.reloading <= 0) finishReload(bot.inv); }
        const bFrame = botThink(bot, targetViews, loot, zone, world, rng, DT, { freeroam: !brStorm, vehicles, builds, dropSites });
        world.dynamicColliders = [...vehicleCoverColliders(street.fleet), ...builds.pieces.map((bp) => buildPieceBox(bp))]; stepPlayerOnFoot(bot.player, bFrame, world, DT, false); world.dynamicColliders = [];
        tryAutoPickups(bot.id, bot.player, bot.inv, events);
        if ((bFrame.b & BTN.SWAP_P) !== 0) swapWeaponSlot(bot.inv);
        if ((bFrame.b & BTN.RELOAD_P) !== 0) startReload(bot.inv);
        if ((bFrame.b & BTN.FIRE) !== 0 && canFire) {
          fireActorWeapon(bot, targets, false, brStorm ? 0.015 : 0.02, world, rng, vehicles, mode === 'freeroam' ? police.cops : [], loot, elimHandler, events, undefined, builds);
        }
        if (brStorm && outsideZone(zone, bot.player.x, bot.player.z) && sim.tick % TICK_HZ === 0) {
          applyCombatDamage(0, 'The Storm', bot, zone.dps, 'Storm', true, vehicles, loot, elimHandler, events, undefined, undefined, false, world);
        }
      };

      if (mode === 'freeroam') {
        for (const bot of bots) stepBot(bot, true, false);
        resolveCopPedestrianHits(police.cops, targets, vehicles, loot, elimHandler, events, world); if (humans.size === 0) return events;
        const primary = sim.primaryHuman();
        stepBounty(bounty, bots, primary.player.x, primary.player.z, DT);
        if (!primary.player.alive) {
          primary.respawnTimer += DT;
          if (primary.respawnTimer >= SIM_RULES.freeroamRespawnSeconds) {
            primary.respawnTimer = 0;
            respawnFreeroamHuman(primary);
          }
        } else primary.respawnTimer = 0;
        const driven = primary.player.mode.kind === 'driving'
          ? vehicles.find((cand) => cand.id === (primary.player.mode.kind === 'driving' ? primary.player.mode.vehicleId : -1))
          : null;
        let policeTarget = driven?.car;
        let bottom = driven?.air.y ?? primary.player.y;
        if (!policeTarget) {
          footProxyCar.x = primary.player.x; footProxyCar.z = primary.player.z;
          footProxyCar.vx = primary.player.vx; footProxyCar.vz = primary.player.vz;
          footProxyCar.yaw = primary.player.yaw;
          footProxyCar.speed = footProxyCar.forwardSpeed = M.hypot(primary.player.vx, primary.player.vz);
          policeTarget = footProxyCar; bottom = primary.player.y;
        }
        applyPoliceEvents(stepPolice(police, world.malibu, policeTarget, DT, () => rng.next(), bottom, !driven), primary, driven ?? null, world, events);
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
        if (h && ejectDriver(v, h.player)) { h.garageId = null; h.inv.using = null; }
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
