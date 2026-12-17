import type { MedalRecords } from '../../sim/activity-medals.ts';
import { createChassis } from '../../sim/chassis.ts';
import type { CarInput, CarState } from '../../sim/car.ts';
import type { CoastlineSim } from '../../sim/game.ts';
import { applyArmoryPurchase } from '../../sim/garage-armory.ts';
import {
  COSMETICS_STORAGE,
  findUnderglowCosmetic,
  parseGarageCosmetics,
  selectCosmetic,
  serializeGarageCosmetics,
  STOCK_PAINTS,
  type GarageCosmetics,
} from '../../sim/garage-cosmetics.ts';
import type { Inventory } from '../../sim/inventory.ts';
import { carTuneFor, type CarTuneId } from '../../sim/tuning.ts';
import {
  computeVehicleSpecs,
  parseVehicleCollection,
  previewVehicleSpecs,
  purchaseOrSelectVehicle,
  serializeVehicleCollection,
  STARTER_VEHICLE_ID,
  VEHICLE_COLLECTION,
  type PlayerVehicleId,
} from '../../sim/vehicle-catalog.ts';
import type { GaragePerformanceFlags } from '../../sim/vehicles.ts';
import { buildGraph, findRoute, spotNear, type Route } from '../../sim/world/gps.ts';
import { GARAGE_UPGRADES, type GarageProgress, type GarageUpgradeId } from '../../sim/world/garage-upgrades.ts';
import { bustShare, evadeShare, pullOverShare } from '../../sim/world/police.ts';
import { garageAt, nearestRoadTo, type Garage, type World as MalibuWorld } from '../../sim/world/world.ts';
import { whenBootSettled } from '../boot-gate.ts';
import type { WaypointTarget } from '../hud/combat-indicators.ts';
import { createWorldHud, type GarageChoice, type MapDot } from '../hud/world-hud.ts';
import type { WorldMapFrame, WorldMapHooks, WorldMapOverlay } from '../hud/world-map.ts';
import { readStorage, writeStorage } from '../page.ts';
import { PAINT_STORAGE_KEY } from '../world/car-model.ts';
import { buildGarageDestinations, withOffRoadLeg, type GarageDestination } from './garage-destinations.ts';
import { createGarageExitState, stepGarageExit } from './garage-exit.ts';
import { createGarageLedger } from './garage-progress.ts';

const LIMITS = {
  garageEnterSpeed: 9,
  garageCooldownSeconds: 4.5,
  garagePromptMetres: 22,
  garagePromptMaxSpeed: 10,
  routeEverySeconds: 0.75,
  roadLabelEverySeconds: 0.12,
  arrivalMetres: 30,
  repairDamageThreshold: 0.04,
} as const;

export interface GarageSessionHooks {
  toast(text: string, tone: 'good' | 'best' | 'bad'): void;
  onStartSound(): void;
  onClickSound(): void;
  onRepair(carDamaged: boolean): void;
  onCarbonSpoiler(fitted: boolean): void;
  onPerformanceUpgrades?(upgrades: GaragePerformanceFlags): void;
  onCashChange?(cash: number): void;
  onCosmetics?(cosmetics: GarageCosmetics, underglowOn: boolean, headlightsOff: boolean): void;
  onTuneSelect?(tuneId: CarTuneId): void;
  getTune?(): CarTuneId;
  getLoadout?(): { readonly inv: Inventory; readonly materials: number };
  onArmoryMaterials?(materialsDelta: number): void;
  getCareerRank?(): number;
  onVehicleClass?(vehicleId: PlayerVehicleId): void;
}

export interface GarageSession {
  readonly inGarage: boolean;
  readonly hatchOpen: boolean;
  readonly carbonSpoiler: boolean;
  readonly sportSuspension: boolean;
  readonly cash: number;
  readonly mapOpen: boolean;
  readonly cosmetics: GarageCosmetics;
  readonly underglowActive: boolean;
  readonly headlightsOff: boolean;
  readonly activeVehicleId: PlayerVehicleId;
  toggleUnderglow(): { readonly active: boolean; readonly message: string };
  toggleHeadlights(): boolean;
  syncTune(tuneId: CarTuneId): void;
  toggleMap(): void;
  closeMap(): void;
  onMapClose(handler: () => void): void;
  onGarageClose(handler: () => void): void;
  gpsWaypoint(groundAt: (x: number, z: number) => number): WaypointTarget | null;
  bankDrift(points: number): number;
  adjustCash(delta: number): number;
  flash(text: string, tone: 'wanted' | 'clear' | 'busted' | 'ticket'): void;
  step(car: CarState, airborne: boolean, input: CarInput, dt: number, driving: boolean): void;
  updateHud(
    sim: CoastlineSim,
    focusX: number,
    focusZ: number,
    focusYaw: number,
    surface: string,
    speed: number,
    driving: boolean,
    dt: number,
    extraDots?: readonly MapDot[],
    medals?: Readonly<MedalRecords>,
  ): void;
}

export function createGarageSession(world: MalibuWorld, hudRoot: HTMLElement, hooks: GarageSessionHooks): GarageSession {
  const graph = buildGraph(world);
  const hud = createWorldHud(world);
  hudRoot.append(hud.element);
  const storage = { read: readStorage, write: writeStorage };
  const ledger = createGarageLedger(storage);
  const perfFlags = (p: GarageProgress): GaragePerformanceFlags => ({
    ecu: p.fitted.includes('ecu'),
    roadTyres: p.fitted.includes('tyres'),
    brakes: p.fitted.includes('brakes'),
    nitro: p.fitted.includes('nitro'),
    armor: p.fitted.includes('armor'),
  });
  const initialProgress = ledger.garage();
  let carbonSpoiler = initialProgress.fitted.includes('carbon-spoiler');
  let vehicleCollection = parseVehicleCollection(readStorage(VEHICLE_COLLECTION.storageKey));
  const rawCosmetics = readStorage(COSMETICS_STORAGE.storageKey);
  let cosmetics = parseGarageCosmetics(rawCosmetics);
  if (rawCosmetics === null) {
    const legacyPaint = readStorage(PAINT_STORAGE_KEY);
    const stock = STOCK_PAINTS.find((p) => p.id === legacyPaint);
    if (stock) cosmetics = { ...cosmetics, paint: stock.id };
    else if (vehicleCollection.active === STARTER_VEHICLE_ID) cosmetics = { ...cosmetics, paint: 'olive' };
  }
  let underglowOn = cosmetics.underglow !== 'off';
  let headlightsOff = false;
  let hoveredUpgrade: GarageUpgradeId | null = null;
  let hoveredVehicle: PlayerVehicleId | null = null;
  const saveCosmetics = (): void => {
    writeStorage(COSMETICS_STORAGE.storageKey, serializeGarageCosmetics(cosmetics));
    writeStorage(PAINT_STORAGE_KEY, cosmetics.paint);
  };
  const saveVehicles = (): void => {
    writeStorage(VEHICLE_COLLECTION.storageKey, serializeVehicleCollection(vehicleCollection));
  };
  const currentTuneId = (): CarTuneId => hooks.getTune?.() ?? 'street';
  const refreshSpecs = (): void => {
    const tune = carTuneFor(currentTuneId());
    const fitted = ledger.garage().fitted;
    const activeId = vehicleCollection.active;
    if (hoveredVehicle) {
      const sample = previewVehicleSpecs(activeId, hoveredVehicle, tune, fitted);
      hud.updateSpecs(sample.current, sample.preview);
    } else if (hoveredUpgrade) {
      const current = computeVehicleSpecs(activeId, tune, fitted);
      const nextFitted = fitted.includes(hoveredUpgrade)
        ? fitted.filter((id) => id !== hoveredUpgrade)
        : [...fitted, hoveredUpgrade];
      hud.updateSpecs(current, computeVehicleSpecs(activeId, tune, nextFitted));
    } else {
      hud.updateSpecs(computeVehicleSpecs(activeId, tune, fitted), null);
    }
    hud.setGarageTune(tune.id);
  };
  const refreshGaragePanels = (): void => {
    const progress = ledger.garage();
    hud.updateGarage(progress);
    hud.updateCosmetics(cosmetics, progress.cash);
    hud.updateVehicles(vehicleCollection, progress.cash, hooks.getCareerRank?.() ?? 1);
    const loadout = hooks.getLoadout?.();
    if (loadout) hud.updateArmory(loadout.inv, loadout.materials, progress.cash);
    refreshSpecs();
  };
  hooks.onCarbonSpoiler(carbonSpoiler);
  hooks.onPerformanceUpgrades?.(perfFlags(initialProgress));
  hooks.onCosmetics?.(cosmetics, underglowOn, headlightsOff);

  type ActiveDestination =
    | GarageDestination
    | { readonly kind: 'pin'; readonly label: string; readonly x: number; readonly z: number };

  const places = buildGarageDestinations(world);
  const placeId = (p: ActiveDestination): string => (p.kind === 'garage' ? p.garage.id : p.kind === 'place' ? p.id : '');
  const placeLabel = (p: ActiveDestination): string => (p.kind === 'garage' ? p.garage.name : p.label);
  const placePoint = (p: ActiveDestination): { x: number; z: number } => (p.kind === 'garage' ? { x: p.garage.x, z: p.garage.z } : { x: p.x, z: p.z });

  let garage: Garage | null = null;
  let hatchOpen = false;
  let garageCooldown: number = LIMITS.garageCooldownSeconds;
  let mustLeavePad = false;
  const garageExit = createGarageExitState();
  let destination: ActiveDestination | null = null;
  let route: Route | null = null;
  let routeIn = 0;
  let roadLabelIn = 0;
  let roadLabel = 'Main Street';
  let mapElapsed = 0;
  let lastFocusX = 0;
  let lastFocusZ = 0;
  let hasFocus = false;
  const dots: MapDot[] = [];
  const mapCloseHandlers: (() => void)[] = [];
  const garageCloseHandlers: (() => void)[] = [];

  const recomputeRoute = (fx: number, fz: number): void => {
    const target = destination ? placePoint(destination) : null;
    if (!target) {
      route = null;
      return;
    }
    const start = spotNear(world, fx, fz);
    const goal = spotNear(world, target.x, target.z);
    const roadRoute = start && goal ? findRoute(graph, start, goal) : null;
    route = withOffRoadLeg(roadRoute, fx, fz, target) ?? {
      points: [[fx, fz], [target.x, target.z]],
      metres: Math.hypot(target.x - fx, target.z - fz),
    };
  };

  const clearDestination = (notify: boolean): void => {
    const hadDest = destination !== null;
    destination = null;
    route = null;
    hud.setActiveDestination('');
    if (notify && hadDest) hooks.toast('GPS route cleared', 'good');
  };

  const mapHooks: WorldMapHooks = {
    onSelectPin(x, z, label, presetId) {
      hooks.onClickSound();
      const preset = presetId ? places.find((p) => placeId(p) === presetId) ?? null : null;
      destination = preset ?? { kind: 'pin', label, x, z };
      routeIn = LIMITS.routeEverySeconds;
      if (hasFocus) recomputeRoute(lastFocusX, lastFocusZ);
      hud.setActiveDestination(placeId(destination));
      hooks.toast(`GPS  ${placeLabel(destination)}`, 'good');
    },
    onClearPin() {
      hooks.onClickSound();
      clearDestination(true);
    },
    onClickSound() {
      hooks.onClickSound();
    },
    onClose() {
      for (const handler of mapCloseHandlers) handler();
    },
  };
  let worldMap: WorldMapOverlay | null = null;
  let mapLoading = false;
  let mapFailedAt: number | null = null;
  let pendingMapOpen = false;
  let lastMapFrame: WorldMapFrame | null = null;
  const ensureWorldMap = (): boolean => {
    if (worldMap || mapLoading) return true;
    if (mapFailedAt !== null && Date.now() - mapFailedAt < 3000) return false;
    mapLoading = true;
    void import('../hud/world-map.ts')
      .then(({ createWorldMap }) => {
        mapLoading = false;
        mapFailedAt = null;
        worldMap = createWorldMap(world, hudRoot, mapHooks);
        if (lastMapFrame) worldMap.update(lastMapFrame);
        if (pendingMapOpen) {
          pendingMapOpen = false;
          worldMap.toggle();
        }
      })
      .catch((err: unknown) => {
        mapLoading = false;
        mapFailedAt = Date.now();
        pendingMapOpen = false;
        console.error(err);
      });
    return true;
  };
  void whenBootSettled().then(() => { ensureWorldMap(); });
  const toggleWorldMap = (): void => {
    if (worldMap) {
      worldMap.toggle();
      return;
    }
    if (!ensureWorldMap()) return;
    pendingMapOpen = !pendingMapOpen;
  };
  const closeWorldMap = (): void => {
    pendingMapOpen = false;
    worldMap?.close();
  };
  hud.onMapClick(toggleWorldMap);

  const enterGarage = (car: CarState, at: Garage): void => {
    garage = at;
    if (typeof document !== 'undefined' && document.pointerLockElement) document.exitPointerLock?.();
    hatchOpen = false;
    const carDamaged = car.damage >= LIMITS.repairDamageThreshold;
    car.vx = 0;
    car.vz = 0;
    car.damage = 0;
    if (car.structure) car.structure = createChassis(car.structure.kind);
    car.impact = 0;
    hooks.onRepair(carDamaged);
    garageExit.armed = false;
    const choices: GarageChoice[] = places
      .filter((p) => !(p.kind === 'garage' && p.garage === at))
      .map((p) => ({ id: placeId(p), label: placeLabel(p) }));
    const progress = ledger.garage();
    carbonSpoiler = progress.fitted.includes('carbon-spoiler');
    hoveredUpgrade = null;
    hoveredVehicle = null;
    hooks.onCarbonSpoiler(carbonSpoiler);
    hooks.onPerformanceUpgrades?.(perfFlags(progress));
    hud.openGarage(at.name, choices, destination ? placeId(destination) : '', progress);
    refreshGaragePanels();
    hooks.onStartSound();
  };

  const exitGarage = (): void => {
    garage = null;
    hoveredUpgrade = null;
    hoveredVehicle = null;
    garageExit.armed = false;
    garageCooldown = LIMITS.garageCooldownSeconds;
    mustLeavePad = true;
    hud.closeGarage();
    roadLabelIn = 0;
    for (const handler of garageCloseHandlers) handler();
  };

  hud.onDestination((id) => {
    hooks.onClickSound();
    if (!id || (destination && placeId(destination) === id)) {
      destination = null;
      route = null;
      hud.setActiveDestination('');
      hooks.toast('GPS route cleared', 'good');
      return;
    }
    destination = places.find((p) => placeId(p) === id) ?? null;
    routeIn = 0;
    hud.setActiveDestination(destination ? placeId(destination) : '');
    if (destination) hooks.toast(`GPS  ${placeLabel(destination)}`, 'good');
  });
  hud.onHatch(() => {
    if (!garage) return;
    hatchOpen = !hatchOpen;
    hud.setHatchOpen(hatchOpen);
    hooks.onClickSound();
  });
  hud.onUpgrade((id) => {
    if (!garage) return;
    const before = ledger.garage();
    const wasOwned = before.owned.includes(id);
    const wasFitted = before.fitted.includes(id);
    const progress = ledger.select(id);
    refreshGaragePanels();
    if (id === 'carbon-spoiler') {
      carbonSpoiler = progress.fitted.includes(id);
      hooks.onCarbonSpoiler(carbonSpoiler);
    }
    if (id === 'ecu' || id === 'tyres' || id === 'brakes' || id === 'nitro' || id === 'armor') {
      hooks.onPerformanceUpgrades?.(perfFlags(progress));
    }
    const isFitted = progress.fitted.includes(id);
    const upgradeName = GARAGE_UPGRADES.find((u) => u.id === id)?.name ?? id;
    const newlyPurchased = !wasOwned && progress.owned.includes(id);
    if (newlyPurchased) {
      hooks.onCashChange?.(progress.cash);
      hooks.toast(`Purchased & fitted ${upgradeName}`, 'best');
      hooks.onStartSound();
    } else if (wasOwned && isFitted !== wasFitted) {
      hooks.toast(`${isFitted ? 'Installed' : 'Removed'} ${upgradeName}`, 'good');
      hooks.onClickSound();
    } else {
      hooks.onClickSound();
    }
  });
  hud.onUpgradeHover((id) => {
    if (!garage) return;
    hoveredUpgrade = id;
    refreshSpecs();
  });
  hud.onGarageTune((id) => {
    if (!garage) return;
    hooks.onClickSound();
    hooks.onTuneSelect?.(id);
    refreshSpecs();
  });
  hud.onCosmetic((category, id) => {
    if (!garage) return;
    const beforeCash = ledger.garage().cash;
    const result = selectCosmetic(cosmetics, beforeCash, category, id);
    if (!result.changed) {
      hooks.onClickSound();
      return;
    }
    cosmetics = result.state;
    if (category === 'underglow') underglowOn = cosmetics.underglow !== 'off';
    if (result.cashDelta !== 0) {
      const nextCash = ledger.adjustCash(result.cashDelta);
      hooks.onCashChange?.(nextCash);
    }
    saveCosmetics();
    hooks.onCosmetics?.(cosmetics, underglowOn, headlightsOff);
    refreshGaragePanels();
    if (result.purchased) {
      hooks.toast(`Unlocked ${result.label}`, 'best');
      hooks.onStartSound();
    } else {
      hooks.toast(`Equipped ${result.label}`, 'good');
      hooks.onClickSound();
    }
  });
  hud.onArmory((offerId) => {
    if (!garage) return;
    const loadout = hooks.getLoadout?.();
    if (!loadout) return;
    const result = applyArmoryPurchase(loadout.inv, loadout.materials, ledger.garage().cash, offerId);
    if (!result.ok) {
      hooks.onClickSound();
      return;
    }
    if (result.cashSpent > 0) {
      const nextCash = ledger.adjustCash(-result.cashSpent);
      hooks.onCashChange?.(nextCash);
    }
    if (result.materialsDelta !== 0) hooks.onArmoryMaterials?.(result.materialsDelta);
    refreshGaragePanels();
    hooks.toast(result.label, 'best');
    hooks.onStartSound();
  });
  hud.onVehicleSelect((id) => {
    if (!garage) return;
    const beforeCash = ledger.garage().cash;
    const rank = hooks.getCareerRank?.() ?? 1;
    const prevActive = vehicleCollection.active;
    const result = purchaseOrSelectVehicle(vehicleCollection, id, beforeCash, rank);
    if (result.action === 'locked') {
      hooks.onClickSound();
      hooks.toast(result.message, 'bad');
      return;
    }
    if (result.action === 'equipped' && prevActive === id) {
      hooks.onClickSound();
      return;
    }
    vehicleCollection = result.next;
    if (result.cost > 0) {
      const nextCash = ledger.adjustCash(-result.cost);
      hooks.onCashChange?.(nextCash);
    }
    saveVehicles();
    hooks.onVehicleClass?.(id);
    refreshGaragePanels();
    if (result.action === 'bought') {
      hooks.toast(result.message, 'best');
      hooks.onStartSound();
    } else {
      hooks.toast(result.message, 'good');
      hooks.onClickSound();
    }
  });
  hud.onVehicleHover((id) => {
    if (!garage) return;
    hoveredVehicle = id;
    refreshSpecs();
  });
  hud.onDriveOut(() => {
    if (!garage) return;
    exitGarage();
  });

  return {
    get inGarage() { return garage !== null; },
    get hatchOpen() { return garage !== null && hatchOpen; },
    get carbonSpoiler() { return carbonSpoiler; },
    get sportSuspension() { return ledger.sport(); },
    get cash() { return ledger.garage().cash; },
    get mapOpen() { return worldMap?.open ?? false; },
    get cosmetics() { return cosmetics; },
    get underglowActive() { return underglowOn && cosmetics.underglow !== 'off'; },
    get headlightsOff() { return headlightsOff; },
    get activeVehicleId() { return vehicleCollection.active; },
    toggleUnderglow() {
      const unlocked = cosmetics.owned.includes(COSMETICS_STORAGE.underglowKitKey);
      if (!unlocked) {
        return { active: false, message: 'Underglow locked  ·  Unlock in Garage Style ($240)' };
      }
      if (cosmetics.underglow === 'off') {
        cosmetics = { ...cosmetics, underglow: 'cyan' };
        underglowOn = true;
        saveCosmetics();
      } else {
        underglowOn = !underglowOn;
      }
      hooks.onCosmetics?.(cosmetics, underglowOn, headlightsOff);
      const glow = findUnderglowCosmetic(cosmetics.underglow);
      return { active: underglowOn, message: underglowOn ? `Underglow  ${glow.name}` : 'Underglow  OFF' };
    },
    toggleHeadlights() {
      headlightsOff = !headlightsOff;
      hooks.onCosmetics?.(cosmetics, underglowOn, headlightsOff);
      return headlightsOff;
    },
    syncTune(tuneId) {
      hud.setGarageTune(tuneId);
      if (garage) refreshSpecs();
    },
    toggleMap() { toggleWorldMap(); },
    closeMap() { closeWorldMap(); },
    onMapClose(handler) { mapCloseHandlers.push(handler); },
    onGarageClose(handler) { garageCloseHandlers.push(handler); },
    gpsWaypoint(groundAt) {
      if (!destination) return null;
      const target = placePoint(destination);
      return {
        kind: 'gps',
        label: placeLabel(destination),
        x: target.x,
        y: groundAt(target.x, target.z),
        z: target.z,
      };
    },
    bankDrift(points) {
      const reward = ledger.bank(points);
      if (garage) refreshGaragePanels();
      return reward;
    },
    adjustCash(delta) {
      const total = ledger.adjustCash(delta);
      if (garage) refreshGaragePanels();
      return total;
    },
    flash(text, tone) {
      hud.flash(text, tone);
    },
    step(car, airborne, input, dt, driving) {
      garageCooldown = Math.max(0, garageCooldown - dt);
      if (!driving) {
        if (garage) exitGarage();
        return;
      }
      if (garage) {
        car.vx = 0;
        car.vz = 0;
        if (stepGarageExit(garageExit, input.throttle, input.brake, false, garageCooldown)) exitGarage();
        return;
      }
      const onPad = garageAt(world, car.x, car.z);
      if (!onPad) mustLeavePad = false;
      if (!mustLeavePad && garageCooldown <= 0 && !airborne && car.speed < LIMITS.garageEnterSpeed && onPad) {
        enterGarage(car, onPad);
      }
    },
    updateHud(sim, focusX, focusZ, focusYaw, surface, speed, driving, dt, extraDots, medals) {
      mapElapsed += dt;
      lastFocusX = focusX;
      lastFocusZ = focusZ;
      hasFocus = true;
      routeIn -= dt;
      if (routeIn <= 0) {
        routeIn = LIMITS.routeEverySeconds;
        recomputeRoute(focusX, focusZ);
        const target = destination ? placePoint(destination) : null;
        if (destination && target && Math.hypot(target.x - focusX, target.z - focusZ) < LIMITS.arrivalMetres) {
          hooks.onStartSound();
          hooks.toast(`Arrived  ${placeLabel(destination)}`, 'best');
          clearDestination(false);
        }
      }

      roadLabelIn -= dt;
      if (roadLabelIn <= 0) {
        roadLabelIn = LIMITS.roadLabelEverySeconds;
        const road = nearestRoadTo(world, focusX, focusZ);
        roadLabel = road && road.distance < road.road.halfWidth + 3
          ? road.road.name
          : surface === 'sand'
            ? 'Zuma Beach'
            : surface === 'water'
              ? 'Pacific Ocean'
              : 'Malibu';
      }

      dots.length = 0;
      for (const cop of sim.mode === 'freeroam' ? sim.police.cops : []) {
        if (cop.mode !== 'wrecked') dots.push({ x: cop.x, z: cop.z, kind: 'cop', flash: cop.mode === 'chase' });
      }
      for (const b of sim.bots) {
        if (b.player.alive) dots.push({ x: b.player.x, z: b.player.z, kind: 'bot', flash: false });
      }
      for (const d of sim.supplyDrops.active) {
        dots.push({ x: d.x, z: d.z, kind: 'drop', flash: true });
      }
      if (extraDots) {
        for (const extra of extraDots) dots.push(extra);
      }

      const pad = !driving || garage || speed >= LIMITS.garagePromptMaxSpeed
        ? null
        : world.garages.find((c) => Math.hypot(c.x - focusX, c.z - focusZ) < LIMITS.garagePromptMetres) ?? null;

      hud.update({
        x: focusX,
        z: focusZ,
        yaw: focusYaw,
        driving, wanted: sim.police.heat.level,
        evade: evadeShare(sim.police),
        bust: bustShare(sim.police),
        pullOver: pullOverShare(sim.police),
        route: route?.points ?? null,
        destination: destination ? placeLabel(destination) : '',
        metres: route ? route.metres : null,
        road: roadLabel,
        dots,
        online: '',
        garagePrompt: garage ? 'Throttle to drive out' : pad ? `${pad.name}  ·  pull onto the light` : null,
        pursuit: sim.mode === 'freeroam' && sim.police.heat.level > 0 ? sim.police.tactics : undefined,
      }, dt);

      const pin = destination ? placePoint(destination) : null;
      const mapFrame: WorldMapFrame = {
        x: focusX,
        z: focusZ,
        yaw: focusYaw,
        route: route?.points ?? null,
        destination: destination ? placeLabel(destination) : '',
        pinX: pin ? pin.x : null,
        pinZ: pin ? pin.z : null,
        metres: route ? route.metres : null,
        dots,
        elapsed: mapElapsed,
        medals,
      };
      lastMapFrame = mapFrame;
      worldMap?.update(mapFrame);
    },
  };
}
