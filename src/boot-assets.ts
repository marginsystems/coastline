import type { Rapier } from '../sim/physics.ts';
import type { CoastlineSim } from '../sim/game.ts';
import { DT } from '../sim/clock.ts';
import {
  parseVehicleCollection,
  STARTER_VEHICLE_ID,
  VEHICLE_COLLECTION,
  type PlayerVehicleId,
} from '../sim/vehicle-catalog.ts';
import { createCharacterRigPool, type CharacterRigPool } from './character/character-view.ts';
import type { WorldFx } from './fx/world-fx.ts';
import type { GameSettings } from './hud/game-settings.ts';
import { readStorage } from './page.ts';
import type { AtmosphereController } from './render/atmosphere-control.ts';
import { loadBuildingSun, receiveBuildingSun } from './render/building-sun.ts';
import { loadStreetProbes } from './render/street-probes.ts';
import { FULL_QUALITY } from './render/quality.ts';
import type { Stage } from './render/stage.ts';
import { carModelOptionsFor } from './world/hero-car-manager.ts';
import { fetchModelEarly } from './world/model-loader.ts';
import { loadCar, PAINT_STORAGE_KEY, paintById, type CarVisual } from './world/car-model.ts';
import { loadCoastalPlanterParts } from './world/open-world/coastal-props.ts';
import { loadFleetView, type FleetView } from './world/open-world/fleet-view.ts';
import { loadPalmParts } from './world/open-world/town-palms.ts';
import { loadTownTreeAssets, type TownTreeAssets } from './world/open-world/town-trees.ts';
import type { OpenWorldVenue } from './world/open-world/venue.ts';
import { prepareSurfaceScans } from './world/surfaces.ts';
import { whenSceneryMayLoad } from './boot-gate.ts';

export const BOOT_ASSETS = {
  parkedCapacity: 32,
  copCapacity: 16,
  carUrl: 'models/car.glb',
  policeUrl: 'models/traffic/police.glb',
  revealSettleSeconds: 0.95,
  deferredReleaseMs: 750,
  nearBotRigDistSq: 75 * 75,
} as const;

export interface BootAssets {
  readonly rapier: Promise<Rapier>;
  readonly surfaceScans: Promise<void>;
  readonly townTrees: Promise<TownTreeAssets | null>;
  readonly carVisual: Promise<CarVisual>;
  readonly rigPool: Promise<CharacterRigPool>;
  readonly buildingSun: Promise<void>;
  readonly parkedFleet: Promise<FleetView | null>;
}

export interface InitialBootVehicle {
  readonly id: PlayerVehicleId;
  readonly paint: string;
}

export function resolveInitialBootVehicle(): InitialBootVehicle {
  const collection = parseVehicleCollection(readStorage(VEHICLE_COLLECTION.storageKey));
  const savedPaint = readStorage(PAINT_STORAGE_KEY);
  const paint = savedPaint
    ? paintById(savedPaint).id
    : collection.active === STARTER_VEHICLE_ID
      ? 'olive'
      : paintById(null).id;
  return { id: collection.active, paint };
}

export function preloadBootVehicles(vehicleId: PlayerVehicleId): void {
  const car = carModelOptionsFor(vehicleId).url ?? BOOT_ASSETS.carUrl;
  void fetchModelEarly(car);
  if (car !== BOOT_ASSETS.carUrl) void fetchModelEarly(BOOT_ASSETS.carUrl);
}

export function startBootAssets(stage: Stage, heroPaint: string, vehicleId: PlayerVehicleId = 'coupe'): BootAssets {
  const surfaceScans = prepareSurfaceScans(stage.renderer);
  const rapier = import('@dimforge/rapier3d-deterministic-compat').then(async ({ default: mod }) => {
    await mod.init();
    return mod;
  });
  const townTrees = loadTownTreeAssets();
  void loadPalmParts();
  void loadCoastalPlanterParts();
  const carVisual = loadCar(heroPaint, true, carModelOptionsFor(vehicleId));
  const parkedFleet = loadFleetView(BOOT_ASSETS.carUrl, BOOT_ASSETS.parkedCapacity, { lightbar: false }).catch(() => null);
  const rigPool = createCharacterRigPool(stage.scene);
  const buildingSun = loadBuildingSun().catch((error: unknown) => {
    console.warn('Could not load the Malibu building shadow bake.', error);
  });
  void whenSceneryMayLoad().then(() => loadStreetProbes());
  return { rapier, surfaceScans, townTrees, carVisual, rigPool, buildingSun, parkedFleet };
}

export function primeSceneForCompile(
  stage: Stage,
  openWorld: OpenWorldVenue,
  atmosphere: AtmosphereController,
  settings: GameSettings,
  carVisual: CarVisual,
  sim: CoastlineSim,
  fx: WorldFx,
): { readonly rain: number; readonly sunset: number } {
  const atmo = atmosphere.stepWeather(openWorld, settings, 0, DT);
  stage.setCoastalSun(openWorld.venue.sky.coastalSun);
  stage.setExposure(openWorld.venue.sky.exposure);
  const hero = sim.vehicles[0];
  if (hero) {
    carVisual.place(hero.car.x, hero.car.z, hero.car.yaw);
    openWorld.venue.sky.follow(hero.car.x, hero.car.z);
    const viewport = stage.detailViewportSize();
    openWorld.venue.update({
      x: hero.car.x, z: hero.car.z, yaw: hero.car.yaw, trackIndex: hero.car.trackIndex,
      viewportWidth: viewport.width, viewportHeight: viewport.height,
      treeDetailMetres: FULL_QUALITY.treeDetailMetres, hillOakMetres: FULL_QUALITY.hillOakMetres,
      townDetailMetres: FULL_QUALITY.townDetailMetres, grassDensity: FULL_QUALITY.grassDensity,
    });
  }
  fx.syncLoot(sim.loot.items, sim.loot.chests, 0, sim.world.groundAt);
  return atmo;
}

export function loadDeferredPoliceFleet(stage: Stage, onReady: (fleet: FleetView) => void): void {
  void whenSceneryMayLoad()
    .then(() => loadFleetView(BOOT_ASSETS.policeUrl, BOOT_ASSETS.copCapacity, { lightbar: true }))
    .then(async (fleet) => {
      receiveBuildingSun(fleet.group);
      await stage.compile(fleet.group).catch(() => undefined);
      stage.scene.add(fleet.group);
      onReady(fleet);
    })
    .catch(() => undefined);
}
