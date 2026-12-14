import * as THREE from 'three';
import type { GarageCosmetics } from '../../sim/garage-cosmetics.ts';
import {
  isSpecialVehicleId,
  PLAYER_VEHICLES,
  type HeroVehicleId,
  type PlayerVehicleId,
} from '../../sim/vehicle-catalog.ts';
import { VEHICLES } from '../../sim/world/vehicle-contact.ts';
import { applyCarCosmetics, loadCar, type CarModelOptions, type CarVisual } from './car-model.ts';
import { createSpecialVehicleVisual } from './special-vehicles.ts';

export const HERO_CAR_TUNE = {
  rearHoodLift: 0.08,
  headlampHeightShare: 0.45,
  retryCooldownMs: 3000,
  tailEmissiveScale: {
    coupe: 1,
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

export interface HeroCarPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export interface HeroCarManagerDeps {
  readonly scene: THREE.Scene;
  readonly initialCoupe: CarVisual;
  readonly initialPaint?: string;
  readonly onPrepareRoot?: (root: THREE.Group) => void;
  readonly loadModel?: (paintId: string | null, coastReflections: boolean, options: CarModelOptions) => Promise<CarVisual>;
}

export interface HeroCarManager {
  readonly current: CarVisual;
  readonly activeId: HeroVehicleId;
  readonly desiredId: HeroVehicleId;
  select(id: HeroVehicleId, getPose?: () => HeroCarPose | null, onSwapped?: (visual: CarVisual, id: HeroVehicleId) => void): Promise<CarVisual | null>;
  applyCosmetics(cosmetics: GarageCosmetics, underglowOn: boolean, headlightsOff: boolean): void;
  setCarbonSpoiler(fitted: boolean): void;
  setReflectionProbe(texture: THREE.Texture | null): void;
  setDaylight(daylight: number): void;
  setEnvironmentLight(intensity: number): void;
  repair(): void;
  resetRide(): void;
}

export function createHeroCarManager(deps: HeroCarManagerDeps): HeroCarManager {
  const loadModel = deps.loadModel ?? loadCar;
  const cache = new Map<HeroVehicleId, CarVisual>([['coupe', deps.initialCoupe]]);
  const pending = new Map<HeroVehicleId, Promise<CarVisual>>();
  const failedAt = new Map<HeroVehicleId, number>();

  let current = deps.initialCoupe;
  let activeId: HeroVehicleId = 'coupe';
  let desiredId: HeroVehicleId = 'coupe';
  let requestSeq = 0;

  let lastCosmetics: GarageCosmetics | null = null;
  let lastPaint: string | null = deps.initialPaint ?? null;
  let lastUnderglow = false;
  let lastHeadlightsOff = false;
  let lastCarbonSpoiler = false;
  let lastProbe: THREE.Texture | null = null;
  let lastDaylight: number | null = null;
  let lastEnvIntensity: number | null = null;

  const syncVisualState = (id: HeroVehicleId, visual: CarVisual): void => {
    visual.setCoastFallback?.(true);
    if (!isSpecialVehicleId(id)) {
      if (lastCosmetics) applyCarCosmetics(visual, lastCosmetics, lastUnderglow, lastHeadlightsOff);
      else if (lastPaint) visual.setPaint?.(lastPaint);
      visual.setCarbonSpoiler?.(lastCarbonSpoiler);
    }
    if (lastProbe) visual.setReflectionProbe?.(lastProbe);
    if (lastDaylight !== null) visual.setDaylight?.(lastDaylight);
    if (lastEnvIntensity !== null) visual.setEnvironmentLight?.(lastEnvIntensity);
  };

  const attachVisual = (id: HeroVehicleId, visual: CarVisual, getPose?: () => HeroCarPose | null): void => {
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
    visual.root.updateMatrixWorld(true);
    current = visual;
    activeId = id;
  };

  const ensureLoaded = (id: HeroVehicleId): Promise<CarVisual> => {
    const cached = cache.get(id);
    if (cached) return Promise.resolve(cached);
    if (isSpecialVehicleId(id)) {
      const visual = createSpecialVehicleVisual(id);
      deps.onPrepareRoot?.(visual.root);
      cache.set(id, visual);
      return Promise.resolve(visual);
    }
    const inflight = pending.get(id);
    if (inflight) return inflight;
    const paint = lastCosmetics?.paint ?? lastPaint;
    const promise = loadModel(paint, true, carModelOptionsFor(id)).then((visual) => {
      pending.delete(id);
      deps.onPrepareRoot?.(visual.root);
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
    async select(id, getPose, onSwapped) {
      const lastFail = failedAt.get(id);
      if (lastFail !== undefined && Date.now() - lastFail < HERO_CAR_TUNE.retryCooldownMs) {
        return null;
      }
      desiredId = id;
      const token = ++requestSeq;
      const cached = cache.get(id);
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
    applyCosmetics(cosmetics, underglowOn, headlightsOff) {
      lastCosmetics = cosmetics;
      lastPaint = cosmetics.paint;
      lastUnderglow = underglowOn;
      lastHeadlightsOff = headlightsOff;
      applyCarCosmetics(current, cosmetics, underglowOn, headlightsOff);
    },
    setCarbonSpoiler(fitted) {
      lastCarbonSpoiler = fitted;
      current.setCarbonSpoiler?.(fitted);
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
