import { approachBench, guidedAction, stepBench } from './bench.ts';
import { fleetPoses, vehicleSurfaces } from './vehicle-surfaces.ts';
import { ejectDriver } from './ejection.ts';
import { injuryName } from './crash-injury.ts';
import { createStreetFleet } from './street-fleet.ts';
import { appendCitizenVehiclePoses, createCitizenVehicleBridge, type CitizenVehicleBridge } from './citizen-contacts.ts';
import { townUser, vehicleUser } from './world/road-users.ts';
import type { TownCar } from './world/town.ts';
import { recoverActor } from './recovery.ts';
import { stepVehicleTransition } from './boarding.ts';
import { applyPoliceEvents, createBountyState, stepBounty, type BountyState } from './bounties.ts';
import { buildPieceBox, createBuildState, damageBuildPiece, syncBuildCover, type BuildState } from './building.ts';
import { createSupplyDropState, stepSupplyDrops, type SupplyDropState } from './supply-drops.ts';
import { M } from './dmath.ts';
import { DT, TICK_HZ } from './clock.ts';
import { createCar, IDLE_INPUT } from './car.ts';
import { applyCombatDamage, COMBAT_RULES, type CombatTarget, type SimEvent } from './combat.ts';
import { DRIFT_SCORE, settleDriftScore, stepDriftScore, type DriftEvent } from './drift-score.ts';
import { applyPlayerVehicleClass, processHumanCommands, resolveHumanTune, resolveThrowableEvents, stepHumanFire, stepHumanReload, stepWorldInteriorProps } from './game-commands.ts';
import type { PlayerVehicleId } from './vehicle-catalog.ts';
import { resetGunplayForWeapon, stepGunplay } from './gunplay.ts';
import { resetManualTransient } from './manual-drive.ts';
import { createHasher } from './hash.ts';
import { stepExpression } from './expression.ts';
import { BTN, pressedSlot, type InputFrame } from './input.ts';
import { activeWeapon, completeHealUse, createInventory, formatWeaponSwapPrompt, HEAL_BY_SLOT, pickupWeapon, selectHotbar, swapWeaponSlot, tryStartHeal, type Inventory } from './inventory.ts';
import { addSupplyChest, collectAutoPickups, createLootState, formatChestCashReason, formatWeaponLootLabel, isWeaponUpgrade, LOOT_RULES, nearestClosedChest, nearestWeaponItem, spawnLoot, spillChest, type LootState } from './loot.ts';
import { launchPlayerRagdoll, MOVE, placePlayerOnFoot, stepPlayerOnFoot, stepPlayerRagdoll, type PlayerState } from './player.ts';
import { createRng, type Rng } from './rng.ts';
import { createRapierPhysics, type Rapier } from './physics.ts';
import { createRapierVehiclePool } from './rapier-vehicle.ts';
import { createThrowableState, stepThrowables, type ThrowableState } from './throwables.ts';
import { IMPACT_RULES, resolveCopPedestrianHits, resolveVehicleActorStrikes, strikeTargetWithVehicle } from './vehicle-impacts.ts';
import { damageDrivenVehicle, stepVehicleBurn } from './vehicle-wreck.ts';
import { driveOrLeave } from './car-exit.ts';
import { exitDrivenVehicle } from './jet-flight.ts';
import { driverSeatWorld, spawnVehicles, stepVehicle, stepVehicleWrecks, type GaragePerformanceFlags, type Vehicle } from './vehicles.ts';
import { clearHeat, createPolice, stepPolice, type Police } from './world/police.ts';
import { garageAt, stepBreakableProps, type World as MalibuWorld } from './world/world.ts';
import { stepDoors } from './world/doors.ts';
import { nudgeInteriorProps } from './world/interior-props.ts';
import { closestPointDist, pickDoorPrompt, stepSprintBargeDoor, stepVehicleInteriorInteractions, tryInteractDoor } from './world/world-doors.ts';
import { createWorld, type CoastlineMapMeta, type World } from './world.ts';
import type { Vec3 } from './vec.ts';
import { createZone, outsideZone, stepZone, type ZoneState } from './zone.ts';
import { calmBots, CITY_LOCAL_TUNE, provokeBot, provokeBotsNear, rallyBotsToSpot, spawnBots, type BotActor, type TargetView } from './bots.ts';
import {
  carInputFromFrame,
  createEliminationHandler,
  createHumanActor,
  releaseHumanVehicle,
  resetHumansForMode,
  SIM_RULES,
  restoreLocal,
  stepSimBot,
  type GameMode,
  type HumanActor,
  type InteractPrompt,
} from './game-actors.ts';

export type { SimEvent } from './combat.ts';
export { carInputFromFrame, SIM_RULES, type GameMode, type HumanActor, type InteractPrompt };

const recoilPitchDecay = M.exp(-SIM_RULES.recoilPitchRecovery * DT);
const recoilYawDecay = M.exp(-SIM_RULES.recoilYawRecovery * DT);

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
  readonly fallenLocals: Map<number, string>;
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

export function createCoastlineSim(options: { traffic?: TownCar[]; seed?: number; RAPIER?: Rapier | null; malibu?: MalibuWorld; initialMode?: GameMode; startInCar?: boolean } = {}): CoastlineSim {
  const seed = options.seed ?? 4242;
  const world = createWorld(options.malibu);
  const map = world.map;
  if (options.RAPIER) world.phys = createRapierPhysics(options.RAPIER, world.malibu);
  let rng: Rng = createRng(seed + 17);

  const humans = new Map<number, HumanActor>();
  const bots: BotActor[] = [];
  const fallenLocals = new Map<number, string>();
  const vehicles = spawnVehicles(map.vehicleSpawns, world);
  const rapierVehicles = createRapierVehiclePool(world);
  const police = createPolice(world.malibu);
  const citizenBridge = createCitizenVehicleBridge();
  const street = createStreetFleet(world, vehicles, police, options.traffic ?? [], citizenBridge);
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

  const makeHuman = (id: number, name: string, seatInHero: boolean): HumanActor =>
    createHumanActor(id, name, seatInHero, map, world, vehicles);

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

  const releaseHuman = (h: HumanActor): void => releaseHumanVehicle(h, vehicles);

  const allCombatTargets = (): CombatTarget[] => {
    const out: CombatTarget[] = [];
    for (const h of humans.values()) out.push(h);
    for (const b of bots) out.push(b);
    if (mode === 'freeroam') out.push(...street.patrols.targets());
    return out;
  };

  const onEliminated = (events: SimEvent[]) => createEliminationHandler(events, {
    mode, humans, bots, bounty, fallenLocals, aliveCount: () => sim.aliveCount(),
  });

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
    fallenLocals,
    vehicles,
    builds,
    throwables,
    supplyDrops,
    bounty,
    get loot() { return loot; },
    set loot(next) { loot = next; },
    get zone() { return zone; },
    set zone(next) { zone = next; },
    police, street, citizenBridge,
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
      if (h) releaseHuman(h);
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
      if (mode === 'freeroam') for (const b of bots) if (!b.player.alive) fallenLocals.set(b.id, b.name);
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
      } else {
        bots.push(...spawnBots(SIM_RULES.cityBotCount, world, rng.fork(4), false));
        for (const b of bots) restoreLocal(b, fallenLocals);
      }
      resetHumansForMode(nextMode, humans.values(), map, world);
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
        mode, humans, vehicles, builds, throwables, police, world, releaseHumanVehicle: releaseHuman, respawnFreeroamHuman,
      });

      if (modeRequest) events.push(...sim.switchMode(modeRequest));
      const driverFrames = new Map<number, InputFrame>();
      const elimHandler = onEliminated(events);
      const applyCrashInjuries = (h: HumanActor) => {
        const injuries = h.player.ragdoll?.injuries;
        if (!injuries?.pending) return;
        const amount = injuries.pending;
        injuries.pending = 0;
        applyCombatDamage(0, 'Vehicle crash', h, amount, injuryName(injuries), true, vehicles, loot, elimHandler, events, undefined, undefined, true, world);
      };

      stepDoors(world.malibu.doors, DT);
      stepBreakableProps(world.malibu, DT);
      street.refresh(mode === 'freeroam');
      rapierVehicles.syncBeforeStep(vehicles, world);
      const poses = fleetPoses(police.report ? street.fleet.filter(v => !street.isRoomCruiser(v)) : street.fleet);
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
          applyCrashInjuries(h);
          continue;
        }

        const interactPressed = (frame.b & BTN.INTERACT_P) !== 0;

        const wasDriving = p.mode.kind === 'driving';
        if (p.mode.kind === 'entering-vehicle' || p.mode.kind === 'bench') world.dynamicColliders = builds.pieces.map(buildPieceBox);
        const transitioning = stepBench(p, frame, world, street.fleet, DT) || stepVehicleTransition(h.id, p, street.fleet, world, DT, events, frame, street.boardingHooks);
        world.dynamicColliders = [];
        if (!wasDriving && p.mode.kind === 'driving') {
          const entered = vehicles.find((cand) => cand.id === (p.mode.kind === 'driving' ? p.mode.vehicleId : -1));
          resetManualTransient(h.manualDrive, entered?.car.gear ?? 0);
        }
        if (transitioning) continue;

        if (p.mode.kind === 'driving') {
          const vid = p.mode.vehicleId;
          const vehicle = vehicles.find((cand) => cand.id === vid);
          const drive = vehicle ? driveOrLeave(h.id, p, vehicle, frame, interactPressed, world, events, DT) : null;
          if (!vehicle || !drive) {
            resetManualTransient(h.manualDrive);
            if (!vehicle) exitDrivenVehicle(h.id, p, vehicle, world, events);
          } else {
            h.lastVehicleId = vehicle.id; if (vehicle.id === h.garageVehicleId && vehicle.tune !== h.resolvedTune) vehicle.tune = h.resolvedTune;
            driverFrames.set(vehicle.id, drive);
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
            isOfficer: street.patrols.isOfficer, remoteShotClip: sim.remoteShotClip, onEliminated: elimHandler,
          });
        }
      }

      rapierVehicles.syncBeforeStep(vehicles, world);
      for (const vehicle of vehicles) {
        const driverFrame = driverFrames.get(vehicle.id), input = driverFrame ? carInputFromFrame(driverFrame) : IDLE_INPUT;
        const driver = vehicle.driverId !== null ? humans.get(vehicle.driverId) : undefined;
        const onLaunch = driver ? () => events.push({ kind: 'launch-control', actorId: driver.id }) : undefined;
        if (!rapierVehicles.prepareVehicle(vehicle, input, world, DT, sim.wetness, driver?.manualDrive, onLaunch)) {
          stepVehicle(vehicle, input, world, DT, sim.wetness, driver?.manualDrive, onLaunch);
        }
      }
      world.phys?.syncStorefronts();
      world.phys?.stepDynamic(DT);
      rapierVehicles.finishStep(vehicles, world, DT);
      for (const vehicle of vehicles) {
        const driverFrame = driverFrames.get(vehicle.id);
        stepVehicleInteriorInteractions(world.malibu, vehicle, Boolean(driverFrame && (driverFrame.b & BTN.HORN) !== 0), events);
      }
      street.contacts(DT, humans.has(1) ? 1 : humans.keys().next().value ?? -1, (a, b) => rapierVehicles.isDynamic(a.id) && rapierVehicles.isDynamic(b.id), mode === 'freeroam');
      stepVehicleBurn(vehicles, DT, { vehicles, targets: allCombatTargets(), world, loot, onEliminated: elimHandler, events });
      stepVehicleWrecks(vehicles, Array.from(humans.values(), (h) => ({ x: h.player.x, z: h.player.z })), world, DT);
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
      const botCtx = {
        mode, tick: sim.tick, map, world, humans, targets, targetViews, vehicles, builds, police, loot, zone,
        throwables, dropSites, rng, elimHandler, events, botGlobalThrowCooldown,
        botDynamicColliders, rebuildDynamicColliders: buildDynamicColliders,
      };
      const stepBot = (bot: BotActor, canFire: boolean, brStorm: boolean, botDt = DT): void => {
        stepSimBot(bot, canFire, brStorm, botCtx, botDt);
        botGlobalThrowCooldown = botCtx.botGlobalThrowCooldown;
      };

      if (mode === 'freeroam') {
        const humanList = Array.from(humans.values());
        for (const bot of bots) {
          if (bot.bodyCleared) continue;
          if (!bot.player.alive && !fallenLocals.has(bot.id)) fallenLocals.set(bot.id, bot.name);
          const calm = bot.player.alive && !bot.player.ragdoll && bot.player.grounded && bot.alertTimer <= 0 && bot.provokedTimer <= 0 && bot.id !== bounty.targetBotId;
          const distant = calm && humanList.length > 0 && humanList.every((h) => (bot.player.x - h.player.x) ** 2 + (bot.player.z - h.player.z) ** 2 >= 19_600);
          if (!distant) stepBot(bot, true, false, DT);
          else if ((sim.tick + bot.id) % 4 === 0) stepBot(bot, true, false, DT * 4);
        }
        if (!police.report) resolveCopPedestrianHits(police.cops, targets, vehicles, loot, elimHandler, events, world);
        else if (police.pedestrianHit) {
          const hit = police.pedestrianHit;
          delete police.pedestrianHit;
          strikeTargetWithVehicle(0, 'Malibu PD', 'Police Cruiser', sim.primaryHuman(), ...hit, vehicles, loot, elimHandler, events, world);
        }
        if (humans.size === 0) return events;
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
        if (!police.report) applyPoliceEvents(stepPolice(police, world.malibu, policeTarget, DT, () => rng.next(), bottom, !driven, throwables.clouds, { shelter: sim.shelter, headlightsOff: sim.headlightsOff },
          [...citizenBridge.colliders.map(c => vehicleUser(c)), ...(options.traffic ?? []).filter(t => !t.taken).map(townUser)]), primary, driven ?? null, world, events);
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
      }
      for (const v of vehicles) if (v.driverId !== null) {
        const h = humans.get(v.driverId);
        if (!h || !ejectDriver(v, h.player)) continue;
        h.garageId = null;
        h.inv.using = null;
        resetManualTransient(h.manualDrive);
        applyCrashInjuries(h);
      }
      if (mode === 'br' && !sim.brFinished && sim.aliveCount() <= 1) {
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
