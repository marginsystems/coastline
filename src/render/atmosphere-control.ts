import * as THREE from 'three';
import { damp } from '../../sim/math.ts';
import { bakeRoofHeightGrid } from '../../sim/world/roof-cover.ts';
import {
  decomposeWorldTime,
  parseDayIndex,
  solarStateAt,
  WORLD_CLOCK,
  worldMinutesAt,
  worldMinutesFromElapsed,
  type WorldClockAnchor,
  type WorldTime,
} from '../../sim/world/world-clock.ts';
import { createRainStreaks } from '../fx/rain-streaks.ts';
import { parseSettings, SETTINGS_STORAGE_KEY, type GameSettings, type LightingMode, type WeatherMode } from '../hud/game-settings.ts';
import { readStorage } from '../page.ts';
import { setTownMasonryWetness } from '../world/open-world/wall-wetness.ts';
import { ROAD } from '../world/road-material.ts';
import type { OpenWorldVenue } from '../world/open-world/venue.ts';
import { setNeonBounceWetness } from './neon-bounce.ts';
import { skyShares } from './sky-bridge.ts';
import type { Stage } from './stage.ts';

export const ATMOSPHERE_BLEND = { damping: 3.2, settled: 0.002 } as const;

export interface AtmosphereOverride {
  readonly weather: WeatherMode | null;
  readonly lighting: LightingMode | null;
  readonly startHour: number | null;
  readonly startDay: number | null;
  readonly timeScale: number | null;
}

export interface AtmosphereFrame {
  readonly rain: number;
  readonly exposedRain: number;
  readonly wetness: number;
  readonly sunset: number;
}

export interface AtmosphereStepResult {
  readonly rain: number;
  readonly wetness: number;
  readonly sunset: number;
  readonly night: number;
  readonly worldTime: WorldTime;
}

export interface AtmosphereController {
  readonly overlays: readonly THREE.Object3D[];
  setClockAnchor(anchor: WorldClockAnchor | null): void;
  stepWeather(openWorld: OpenWorldVenue, settings: GameSettings, elapsed: number, dt: number, nowMs?: number): AtmosphereStepResult;
  updateVisuals(cameraPosition: THREE.Vector3, stage: Stage, elapsed: number, rain: number, shelter: number, sunset: number, hero?: THREE.Group): number;
  dispose(): void;
}

function parseFiniteNumber(raw: string | null): number | null {
  if (raw === null || raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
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
  const lighting: LightingMode | null = rawLighting === 'cycle' || rawLighting === 'live'
    ? 'cycle'
    : rawLighting === 'night' || rawLighting === 'neon'
      ? 'night'
      : rawLighting === 'sunset' || rawLighting === 'dusk'
        ? 'sunset'
        : rawLighting === 'afternoon' || rawLighting === 'day'
          ? 'afternoon'
          : null;
  const rawHour = parseFiniteNumber(params.get('hour'));
  const startHour = rawHour !== null && rawHour >= 0 && rawHour < 24 ? rawHour : null;
  const startDay = parseDayIndex(params.get('day'));
  const rawScale = parseFiniteNumber(params.get('scale'));
  const timeScale = rawScale !== null && rawScale >= 0 && rawScale <= 3600 ? rawScale : null;
  return { weather, lighting, startHour, startDay, timeScale };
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
  const active = override ?? parseSettings(readStorage(SETTINGS_STORAGE_KEY)).lighting;
  return active === 'night' || active === 'cycle';
}

export function shouldPreloadNightPhoto(params: URLSearchParams): boolean {
  const query = parseAtmosphereQuery(params);
  const active = query.lighting ?? parseSettings(readStorage(SETTINGS_STORAGE_KEY)).lighting;
  if (active !== 'cycle') return active === 'night';
  const minutes = query.startHour === null ? WORLD_CLOCK.defaultStartMinutes : query.startHour * WORLD_CLOCK.minutesPerHour;
  return skyShares(solarStateAt(minutes).daylight).day <= 0;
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
  let clockAnchor: WorldClockAnchor | null = null;

  const baseDay = query.startDay ?? 0;
  const baseMinutes = baseDay * WORLD_CLOCK.minutesPerDay + (
    query.startHour !== null
      ? query.startHour * WORLD_CLOCK.minutesPerHour
      : WORLD_CLOCK.defaultStartMinutes
  );
  const localScale = query.timeScale ?? WORLD_CLOCK.defaultScale;

  return {
    overlays: [rainStreaks.mesh],
    setClockAnchor(anchor) {
      clockAnchor = anchor;
    },
    stepWeather(openWorld, settings, elapsed, dt, nowMs) {
      if (!roofGridReady) {
        roofGridReady = true;
        rainStreaks.setRoofGrid(bakeRoofHeightGrid(openWorld.world), openWorld.world.index);
      }
      const weatherMode = query.weather ?? settings.weather;
      const lightingMode = query.lighting ?? settings.lighting;
      const forcedRain = forcedRainFor(weatherMode);
      const totalMinutes = clockAnchor && query.startHour === null && query.startDay === null && query.timeScale === null
        ? worldMinutesAt(clockAnchor, nowMs ?? Date.now())
        : worldMinutesFromElapsed(elapsed, baseMinutes, localScale);
      const worldTime = decomposeWorldTime(totalMinutes);
      let sunset: number;
      let night: number;
      let dynamicMinute: number | undefined;
      if (lightingMode === 'cycle') {
        const solar = solarStateAt(worldTime.minuteOfDay);
        sunset = blendToward(sunsetBlend, solar.sunsetMix, dt);
        night = blendToward(nightBlend, solar.nightMix, dt);
        dynamicMinute = worldTime.minuteOfDay;
      } else {
        sunset = blendToward(sunsetBlend, sunsetAmountFor(lightingMode), dt);
        night = blendToward(nightBlend, nightAmountFor(lightingMode), dt);
        dynamicMinute = undefined;
      }
      sunsetBlend = sunset;
      nightBlend = night;
      const rain = openWorld.weather(elapsed, forcedRain, sunset, night, dynamicMinute, worldTime.isWeekday);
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
      return { rain, wetness: roadWetness, sunset, night, worldTime };
    },
    updateVisuals(cameraPosition, stageRef, elapsed, rain, shelter, sunset, hero) {
      const clampedShelter = Math.max(0, Math.min(1, shelter));
      const exposedRain = rain * (1 - clampedShelter);
      stageRef.setLensDrops(exposedRain);
      rainStreaks.update(cameraPosition, elapsed, roofGridReady ? rain : exposedRain, sunset, clampedShelter, nightBlend ?? 0, hero);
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
