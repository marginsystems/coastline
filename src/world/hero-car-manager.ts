import * as THREE from 'three';
import type { GarageCosmetics } from '../../sim/garage-cosmetics.ts';
import {
  isHeroVehicleId,
  isSpecialVehicleId,
  PLAYER_VEHICLES,
  type HeroVehicleId,
  type PlayerVehicleId,
  type SpecialVehicleId,
} from '../../sim/vehicle-catalog.ts';
import { VEHICLES, type VehicleKind } from '../../sim/world/vehicle-contact.ts';
import { applyCarCosmetics, loadCar, type CarModelOptions, type CarVisual } from './car-model.ts';
import { cachedSpecialVehicleFactory, loadSpecialVehicleFactory } from './special-vehicles-loader.ts';

export const HERO_CAR_TUNE = {
  rearHoodLift: 0.08,
  headlampHeightShare: 0.45,
  retryCooldownMs: 3000,
  tailEmissiveScale: {
    coupe: 1,
    vantage: 0.72,
    gt4rs: 0.62,
    gts911: 0.72,
    gt: 0.42,
    suv: 0.36,
    supercar: 0.72,
  },
} as const;

export function carModelOptionsFor(id: PlayerVehicleId): CarModelOptions {
  const def = PLAYER_VEHICLES[id];
  const spec = VEHICLES[id];
  const base = VEHICLES.coupe;
  const [hx, hy, hz] = def.hoodMount;
  return {
    url: def.modelUrl,
    hoodForward: def.hoodMount,
    hoodRear: [hx, hy + HERO_CAR_TUNE.rearHoodLift, -hz],
    footprintScaleX: spec.halfWidth / base.halfWidth,
    footprintScaleZ: spec.halfLength / base.halfLength,
    headlampYOffset: Math.max(0, (spec.height - base.height) * HERO_CAR_TUNE.headlampHeightShare),
    tailEmissiveScale: HERO_CAR_TUNE.tailEmissiveScale[id],
  };
}

export type PromotableStreetKind = 'sedan' | 'cruiser';

export type HeroVisualId = HeroVehicleId | PromotableStreetKind;

export function isPromotableVehicleKind(kind: VehicleKind): kind is HeroVisualId {
  return isHeroVehicleId(kind) || kind === 'sedan' || kind === 'cruiser';
}

export function streetCarModelOptionsFor(id: PromotableStreetKind): CarModelOptions {
  const spec = VEHICLES[id];
  const base = VEHICLES.coupe;
  return {
    url: id === 'cruiser' ? 'models/traffic/police.glb' : 'models/traffic/sedan.glb',
    hoodForward: id === 'cruiser' ? [0, 1.04, 0.72] : [0, 1.02, 0.72],
    hoodRear: id === 'cruiser' ? [0, 1.14, -1.05] : [0, 1.12, -1.05],
    footprintScaleX: spec.halfWidth / base.halfWidth,
    footprintScaleZ: spec.halfLength / base.halfLength,
    headlampYOffset: Math.max(0, (spec.height - base.height) * HERO_CAR_TUNE.headlampHeightShare),
    tailEmissiveScale: 0.85,
    lightbar: id === 'cruiser',
    bodyLength: 2.46,
  };
}

export interface HeroCarPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export interface HeroCarManagerDeps {
  readonly scene: THREE.Scene;
  readonly initialCoupe: CarVisual;
  readonly initialId?: HeroVisualId;
  readonly initialPaint?: string;
  readonly onPrepareRoot?: (root: THREE.Group) => void;
  readonly compile?: (root: THREE.Object3D) => Promise<void>;
  readonly loadModel?: (paintId: string | null, coastReflections: boolean, options: CarModelOptions) => Promise<CarVisual>;
  readonly makeSpecialVisual?: (id: SpecialVehicleId) => CarVisual;
}

export interface HeroCarManager {
  readonly current: CarVisual;
  readonly activeId: HeroVisualId;
  readonly desiredId: HeroVisualId;
  readonly cadCutaway: boolean;
  select(id: HeroVisualId, getPose?: () => HeroCarPose | null, onSwapped?: (visual: CarVisual, id: HeroVisualId) => void): Promise<CarVisual | null>;
  setVisible(visible: boolean): void;
  applyCosmetics(cosmetics: GarageCosmetics, underglowOn: boolean, headlightsOff: boolean): void;
  setCarbonSpoiler(fitted: boolean): void;
  setCadCutaway(active: boolean): void;
  setReflectionProbe(texture: THREE.Texture | null): void;
  setDaylight(daylight: number): void;
  setEnvironmentLight(intensity: number): void;
  repair(): void;
  resetRide(): void;
}

function countSceneLights(root: THREE.Object3D): { readonly spots: number; readonly points: number } {
  let spots = 0;
  let points = 0;
  const walk = (node: THREE.Object3D): void => {
    if (!node.visible) return;
    if (node instanceof THREE.SpotLight) spots += 1;
    else if (node instanceof THREE.PointLight) points += 1;
    for (const child of node.children) walk(child);
  };
  walk(root);
  return { spots, points };
}

async function compileUnlit(root: THREE.Object3D, compile: (root: THREE.Object3D) => Promise<void>): Promise<void> {
  const lit: THREE.Light[] = [];
  root.traverse((node) => {
    if (node instanceof THREE.Light && node.visible) lit.push(node);
  });
  for (const light of lit) light.visible = false;
  try {
    await compile(root);
  } catch (err: unknown) {
    console.error(err);
  } finally {
    for (const light of lit) light.visible = true;
  }
}

export function createHeroCarManager(deps: HeroCarManagerDeps): HeroCarManager {
  const loadModel = deps.loadModel ?? loadCar;
  const startId: HeroVisualId = deps.initialId ?? 'coupe';
  const cache = new Map<HeroVisualId, CarVisual>([[startId, deps.initialCoupe]]);
  const pending = new Map<HeroVisualId, Promise<CarVisual>>();
  const failedAt = new Map<HeroVisualId, number>();

  const targetLights = countSceneLights(deps.initialCoupe.root);
  const fillerSpots: THREE.SpotLight[] = [];
  const fillerPoints: THREE.PointLight[] = [];
  if (targetLights.spots > 0 || targetLights.points > 0) {
    const anchor = new THREE.Group();
    anchor.name = 'hero-light-anchor';
    for (let i = 0; i < targetLights.spots; i++) {
      const spot = new THREE.SpotLight(0x000000, 0, 0.01);
      spot.visible = false;
      spot.target.visible = false;
      anchor.add(spot, spot.target);
      fillerSpots.push(spot);
    }
    for (let i = 0; i < targetLights.points; i++) {
      const point = new THREE.PointLight(0x000000, 0, 0.01);
      point.visible = false;
      anchor.add(point);
      fillerPoints.push(point);
    }
    deps.scene.add(anchor);
  }

  let current = deps.initialCoupe;
  let activeId: HeroVisualId = startId;
  let desiredId: HeroVisualId = startId;
  let requestSeq = 0;

  const syncLightBudget = (): void => {
    if (fillerSpots.length === 0 && fillerPoints.length === 0) return;
    const active = current.root.parent === deps.scene && current.root.visible
      ? countSceneLights(current.root)
      : { spots: 0, points: 0 };
    const needSpots = Math.max(0, targetLights.spots - active.spots);
    const needPoints = Math.max(0, targetLights.points - active.points);
    for (let i = 0; i < fillerSpots.length; i++) {
      const spot = fillerSpots[i];
      if (!spot) continue;
      const on = i < needSpots;
      spot.visible = on;
      spot.target.visible = on;
    }
    for (let i = 0; i < fillerPoints.length; i++) {
      const point = fillerPoints[i];
      if (!point) continue;
      point.visible = i < needPoints;
    }
  };

  let lastCosmetics: GarageCosmetics | null = null;
  let lastPaint: string | null = deps.initialPaint ?? null;
  let lastUnderglow = false;
  let lastHeadlightsOff = false;
  let lastCarbonSpoiler = false;
  let lastCadCutaway = false;
  let lastProbe: THREE.Texture | null = null;
  let lastDaylight: number | null = null;
  let lastEnvIntensity: number | null = null;

  const syncVisualState = (id: HeroVisualId, visual: CarVisual): void => {
    visual.setCoastFallback?.(true);
    if (isHeroVehicleId(id) && !isSpecialVehicleId(id)) {
      if (lastCosmetics) applyCarCosmetics(visual, lastCosmetics, lastUnderglow, lastHeadlightsOff);
      else if (lastPaint) visual.setPaint?.(lastPaint);
      visual.setCarbonSpoiler?.(lastCarbonSpoiler);
      visual.setCadCutaway?.(lastCadCutaway);
    } else if (!isSpecialVehicleId(id)) {
      visual.setCadCutaway?.(lastCadCutaway);
    }
    if (lastProbe) visual.setReflectionProbe?.(lastProbe);
    if (lastDaylight !== null) visual.setDaylight?.(lastDaylight);
    if (lastEnvIntensity !== null) visual.setEnvironmentLight?.(lastEnvIntensity);
  };

  const attachVisual = (id: HeroVisualId, visual: CarVisual, getPose?: () => HeroCarPose | null): void => {
    const prev = current;
    if (prev !== visual) {
      prev.root.visible = false;
      deps.scene.remove(prev.root);
    }
    syncVisualState(id, visual);
    const pose = getPose?.() ?? null;
    if (pose) {
      visual.place(pose.x, pose.z, pose.yaw);
      visual.root.position.y = pose.y;
    } else if (prev !== visual) {
      visual.root.position.copy(prev.root.position);
      visual.root.rotation.copy(prev.root.rotation);
    }
    visual.resetRide?.();
    visual.damage.repair();
    visual.setWrecked?.(false);
    visual.root.visible = true;
    if (visual.root.parent !== deps.scene) deps.scene.add(visual.root);
    visual.root.traverse((obj) => {
      if (obj instanceof THREE.SpotLight && fillerSpots[0]) obj.layers.mask = fillerSpots[0].layers.mask;
      else if (obj instanceof THREE.PointLight && fillerPoints[0]) obj.layers.mask = fillerPoints[0].layers.mask;
    });
    visual.root.updateMatrixWorld(true);
    current = visual;
    activeId = id;
    syncLightBudget();
  };

  const ensureLoaded = (id: HeroVisualId): Promise<CarVisual> => {
    const cached = cache.get(id);
    if (cached) return Promise.resolve(cached);
    const inflight = pending.get(id);
    if (inflight) return inflight;
    if (isSpecialVehicleId(id)) {
      const readyFactory = deps.makeSpecialVisual ?? cachedSpecialVehicleFactory();
      if (readyFactory) {
        const visual = readyFactory(id);
        deps.onPrepareRoot?.(visual.root);
        cache.set(id, visual);
        return Promise.resolve(visual);
      }
      const promise = loadSpecialVehicleFactory().then((factory) => {
        pending.delete(id);
        const existing = cache.get(id);
        if (existing) return existing;
        const visual = factory(id);
        deps.onPrepareRoot?.(visual.root);
        cache.set(id, visual);
        return visual;
      }).catch((err: unknown) => {
        pending.delete(id);
        throw err;
      });
      pending.set(id, promise);
      return promise;
    }
    const paint = id === 'sedan' || id === 'cruiser' ? null : (lastCosmetics?.paint ?? lastPaint);
    const modelOptions = id === 'sedan' || id === 'cruiser' ? streetCarModelOptionsFor(id) : carModelOptionsFor(id);
    const promise = loadModel(paint, true, modelOptions).then(async (visual) => {
      deps.onPrepareRoot?.(visual.root);
      if (deps.compile && !isHeroVehicleId(id)) {
        syncVisualState(id, visual);
        await compileUnlit(visual.root, deps.compile);
      }
      pending.delete(id);
      cache.set(id, visual);
      return visual;
    }).catch((err: unknown) => {
      pending.delete(id);
      throw err;
    });
    pending.set(id, promise);
    return promise;
  };

  return {
    get current() { return current; },
    get activeId() { return activeId; },
    get desiredId() { return desiredId; },
    get cadCutaway() { return lastCadCutaway; },
    async select(id, getPose, onSwapped) {
      const lastFail = failedAt.get(id);
      if (lastFail !== undefined && Date.now() - lastFail < HERO_CAR_TUNE.retryCooldownMs) {
        return null;
      }
      desiredId = id;
      const token = ++requestSeq;
      let cached = cache.get(id);
      if (!cached && isSpecialVehicleId(id)) {
        const readyFactory = deps.makeSpecialVisual ?? cachedSpecialVehicleFactory();
        if (readyFactory) {
          cached = readyFactory(id);
          deps.onPrepareRoot?.(cached.root);
          cache.set(id, cached);
        }
      }
      if (cached) {
        if (activeId !== id || current !== cached) attachVisual(id, cached, getPose);
        onSwapped?.(current, id);
        return current;
      }
      try {
        const loaded = await ensureLoaded(id);
        failedAt.delete(id);
        if (token !== requestSeq || desiredId !== id) return null;
        attachVisual(id, loaded, getPose);
        onSwapped?.(current, id);
        return current;
      } catch (err: unknown) {
        failedAt.set(id, Date.now());
        if (desiredId === id) desiredId = activeId;
        console.error(err);
        return null;
      }
    },
    setVisible(visible) {
      if (current.root.visible === visible) return;
      current.root.visible = visible;
      syncLightBudget();
    },
    applyCosmetics(cosmetics, underglowOn, headlightsOff) {
      lastCosmetics = cosmetics;
      lastPaint = cosmetics.paint;
      lastUnderglow = underglowOn;
      lastHeadlightsOff = headlightsOff;
      applyCarCosmetics(current, cosmetics, underglowOn, headlightsOff);
      if (lastCadCutaway) current.setCadCutaway?.(true);
    },
    setCarbonSpoiler(fitted) {
      lastCarbonSpoiler = fitted;
      current.setCarbonSpoiler?.(fitted);
    },
    setCadCutaway(active) {
      lastCadCutaway = active;
      current.setCadCutaway?.(active);
    },
    setReflectionProbe(texture) {
      lastProbe = texture;
      current.setReflectionProbe?.(texture);
    },
    setDaylight(daylight) {
      lastDaylight = daylight;
      current.setDaylight?.(daylight);
    },
    setEnvironmentLight(intensity) {
      lastEnvIntensity = intensity;
      current.setEnvironmentLight?.(intensity);
    },
    repair() {
      current.damage.repair();
      current.setWrecked?.(false);
      current.resetRide?.();
    },
    resetRide() {
      current.resetRide?.();
    },
  };
}
