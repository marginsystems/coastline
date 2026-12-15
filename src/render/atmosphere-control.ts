import * as THREE from 'three';
import { damp } from '../../sim/math.ts';
import { bakeRoofHeightGrid } from '../../sim/world/roof-cover.ts';
import { createRainStreaks } from '../fx/rain-streaks.ts';
import { parseSettings, SETTINGS_STORAGE_KEY, type GameSettings, type LightingMode, type WeatherMode } from '../hud/game-settings.ts';
import { readStorage } from '../page.ts';
import { setTownMasonryWetness } from '../world/open-world/town-masonry.ts';
import { ROAD } from '../world/road-material.ts';
import type { OpenWorldVenue } from '../world/open-world/venue.ts';
import { setNeonBounceWetness } from './neon-bounce.ts';
import type { Stage } from './stage.ts';

export const ATMOSPHERE_BLEND = { damping: 3.2, settled: 0.002 } as const;

export interface AtmosphereOverride {
  readonly weather: WeatherMode | null;
  readonly lighting: LightingMode | null;
}

export interface AtmosphereFrame {
  readonly rain: number;
  readonly exposedRain: number;
  readonly wetness: number;
  readonly sunset: number;
}

export interface AtmosphereController {
  readonly overlays: readonly THREE.Object3D[];
  stepWeather(openWorld: OpenWorldVenue, settings: GameSettings, elapsed: number, dt: number): { rain: number; wetness: number; sunset: number };
  updateVisuals(cameraPosition: THREE.Vector3, stage: Stage, elapsed: number, rain: number, shelter: number, sunset: number): number;
  dispose(): void;
}

export function parseAtmosphereQuery(params: URLSearchParams): AtmosphereOverride {
  const rawWeather = params.get('weather')?.toLowerCase();
  const weather: WeatherMode | null = rawWeather === 'rain' || rawWeather === 'wet'
    ? 'rain'
    : rawWeather === 'clear' || rawWeather === 'dry'
      ? 'clear'
      : rawWeather === 'dynamic' || rawWeather === 'auto'
        ? 'dynamic'
        : null;
  const rawLighting = params.get('lighting')?.toLowerCase() ?? params.get('time')?.toLowerCase();
  const lighting: LightingMode | null = rawLighting === 'night' || rawLighting === 'neon'
    ? 'night'
    : rawLighting === 'sunset' || rawLighting === 'dusk'
    ? 'sunset'
    : rawLighting === 'afternoon' || rawLighting === 'day'
      ? 'afternoon'
      : null;
  return { weather, lighting };
}

export function forcedRainFor(mode: WeatherMode): number | null {
  if (mode === 'clear') return 0;
  if (mode === 'rain') return 1;
  return null;
}

export function sunsetAmountFor(mode: LightingMode): number {
  return mode === 'sunset' ? 1 : 0;
}

export function nightAmountFor(mode: LightingMode): number {
  return mode === 'night' ? 1 : 0;
}

export function shouldPreloadNeon(params: URLSearchParams): boolean {
  const override = parseAtmosphereQuery(params).lighting;
  return (override ?? parseSettings(readStorage(SETTINGS_STORAGE_KEY)).lighting) === 'night';
}

export function blendToward(current: number | null, target: number, dt: number): number {
  if (current === null) return target;
  const next = damp(current, target, ATMOSPHERE_BLEND.damping, dt);
  return Math.abs(next - target) < ATMOSPHERE_BLEND.settled ? target : next;
}

export function createAtmosphereController(stage: Stage, params: URLSearchParams): AtmosphereController {
  const query = parseAtmosphereQuery(params);
  const rainStreaks = createRainStreaks();
  stage.scene.add(rainStreaks.mesh);
  let lastWeather: WeatherMode | null = null;
  let transitionSeconds = 0;
  let sunsetBlend: number | null = null;
  let nightBlend: number | null = null;
  let roofGridReady = false;

  return {
    overlays: [rainStreaks.mesh],
    stepWeather(openWorld, settings, elapsed, dt) {
      if (!roofGridReady) {
        roofGridReady = true;
        rainStreaks.setRoofGrid(bakeRoofHeightGrid(openWorld.world));
      }
      const weatherMode = query.weather ?? settings.weather;
      const lightingMode = query.lighting ?? settings.lighting;
      const forcedRain = forcedRainFor(weatherMode);
      const sunset = blendToward(sunsetBlend, sunsetAmountFor(lightingMode), dt);
      const night = blendToward(nightBlend, nightAmountFor(lightingMode), dt);
      sunsetBlend = sunset;
      nightBlend = night;
      const rain = openWorld.weather(elapsed, forcedRain, sunset, night);
      if (lastWeather === null && weatherMode === 'rain') transitionSeconds = 2.0;
      else if (lastWeather !== null && lastWeather !== weatherMode) transitionSeconds = 1.8;
      lastWeather = weatherMode;
      let rainDt = dt;
      if (transitionSeconds > 0) {
        transitionSeconds = Math.max(0, transitionSeconds - dt);
        rainDt = weatherMode === 'rain' ? dt * 6.0 : weatherMode === 'clear' ? dt * 28 : dt;
      }
      openWorld.venue.road.updateRain(rain, rainDt, dt);
      const roadWetness = Math.max(0, Math.min(1, (openWorld.venue.road.wetness.value - ROAD.dryWetness) / (1 - ROAD.dryWetness)));
      setTownMasonryWetness(roadWetness);
      setNeonBounceWetness(roadWetness);
      return { rain, wetness: roadWetness, sunset };
    },
    updateVisuals(cameraPosition, stageRef, elapsed, rain, shelter, sunset) {
      const clampedShelter = Math.max(0, Math.min(1, shelter));
      const exposedRain = rain * (1 - clampedShelter);
      stageRef.setLensDrops(exposedRain);
      rainStreaks.update(cameraPosition, elapsed, roofGridReady ? rain : exposedRain, sunset, clampedShelter);
      return exposedRain;
    },
    dispose() {
      stage.scene.remove(rainStreaks.mesh);
      rainStreaks.dispose();
      setTownMasonryWetness(0);
      setNeonBounceWetness(0);
    },
  };
}
