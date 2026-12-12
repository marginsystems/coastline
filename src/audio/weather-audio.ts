import { DRAFT } from '../../sim/drafting.ts';
import { clamp } from '../../sim/math.ts';
import type { TrafficActorLike } from '../../sim/near-miss.ts';
import { computeStereoPan } from './spatial-audio.ts';

export const WEATHER_AUDIO = {
  thunderMinRain: 0.62,
  thunderIntervalMin: 12,
  thunderIntervalSpan: 14,
  thunderBaseVolume: 0.34,
  thunderHeavyBonus: 0.24,
  thunderShelterKeep: 0.48,
  passByAlongWindow: 5.2,
  passByMaxLateral: 6.8,
  passByMinRelSpeed: 24,
  passByFullRelSpeed: 64,
  passByRearmMetres: 18,
  passByVolumeMin: 0.22,
  passByVolumeMax: 0.66,
  passByOncomingRate: 1.14,
  passByOvertakeRate: 0.96,
  draftMaxLateral: 2.15,
  draftHeadingDotMin: 0.82,
  draftMinTargetSpeed: 7,
  draftBoostGainPerSec: DRAFT.boostGainPerSecond,
  draftAccelBonusMps2: 2.4,
} as const;

export interface ThunderTrigger {
  readonly sound: 'thunder-1' | 'thunder-2';
  readonly volume: number;
  readonly rate: number;
  readonly pan: number;
}

export interface TrafficPassByCue {
  readonly volume: number;
  readonly rate: number;
  readonly pan: number;
  readonly oncoming: boolean;
}

export function measureWorldDraft(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  playerSpeed: number,
  traffic: readonly TrafficActorLike[],
): number {
  if (playerSpeed < DRAFT.minSpeed) return 0;
  const fx = Math.sin(playerYaw);
  const fz = Math.cos(playerYaw);
  const rx = fz;
  const rz = -fx;
  let strongest = 0;
  for (const car of traffic) {
    if (car.wrecked || car.speed < WEATHER_AUDIO.draftMinTargetSpeed) continue;
    const headingDot = fx * Math.sin(car.yaw) + fz * Math.cos(car.yaw);
    if (headingDot < WEATHER_AUDIO.draftHeadingDotMin) continue;
    const dx = car.x - playerX;
    const dz = car.z - playerZ;
    const ahead = dx * fx + dz * fz;
    if (ahead < DRAFT.minGap || ahead > DRAFT.maxGap) continue;
    const across = Math.abs(dx * rx + dz * rz);
    if (across > WEATHER_AUDIO.draftMaxLateral) continue;
    const alongShare = ahead < DRAFT.peakGap
      ? (ahead - DRAFT.minGap) / (DRAFT.peakGap - DRAFT.minGap)
      : 1 - (ahead - DRAFT.peakGap) / (DRAFT.maxGap - DRAFT.peakGap);
    const alignShare = 1 - across / WEATHER_AUDIO.draftMaxLateral;
    const speedShare = clamp((playerSpeed - DRAFT.minSpeed) / (DRAFT.fullSpeed - DRAFT.minSpeed), DRAFT.minSpeedShare, 1);
    strongest = Math.max(strongest, clamp(alongShare * alignShare * speedShare, 0, 1));
  }
  return strongest;
}

export interface WorldPassByTracker {
  step(
    driving: boolean,
    playerX: number,
    playerZ: number,
    playerYaw: number,
    playerSpeed: number,
    rightX: number,
    rightZ: number,
    traffic: readonly TrafficActorLike[],
  ): TrafficPassByCue | null;
}

export function createWorldPassByTracker(): WorldPassByTracker {
  const passed = new WeakSet<TrafficActorLike>();

  return {
    step(driving, playerX, playerZ, playerYaw, playerSpeed, rightX, rightZ, traffic) {
      if (!driving) return null;
      const fx = Math.sin(playerYaw);
      const fz = Math.cos(playerYaw);
      const rx = fz;
      const rz = -fx;
      let best: TrafficPassByCue | null = null;
      let bestCar: TrafficActorLike | null = null;
      for (const car of traffic) {
        if (car.wrecked) continue;
        const dx = car.x - playerX;
        const dz = car.z - playerZ;
        const distSq = dx * dx + dz * dz;
        if (distSq > WEATHER_AUDIO.passByRearmMetres ** 2) {
          passed.delete(car);
          continue;
        }
        if (passed.has(car)) continue;
        const along = Math.abs(dx * fx + dz * fz);
        if (along > WEATHER_AUDIO.passByAlongWindow) continue;
        const lateral = Math.abs(dx * rx + dz * rz);
        if (lateral > WEATHER_AUDIO.passByMaxLateral) continue;
        const dot = fx * Math.sin(car.yaw) + fz * Math.cos(car.yaw);
        const oncoming = dot < -0.25;
        const relSpeed = oncoming ? playerSpeed + car.speed : Math.abs(playerSpeed - car.speed * Math.max(0, dot));
        if (relSpeed < WEATHER_AUDIO.passByMinRelSpeed) continue;
        const speedShare = clamp(
          (relSpeed - WEATHER_AUDIO.passByMinRelSpeed) / (WEATHER_AUDIO.passByFullRelSpeed - WEATHER_AUDIO.passByMinRelSpeed),
          0.2,
          1,
        );
        const closeness = clamp(1 - lateral / WEATHER_AUDIO.passByMaxLateral, 0.25, 1);
        const intensity = clamp(speedShare * closeness, 0, 1);
        const volume = WEATHER_AUDIO.passByVolumeMin + intensity * (WEATHER_AUDIO.passByVolumeMax - WEATHER_AUDIO.passByVolumeMin);
        const rate = (oncoming ? WEATHER_AUDIO.passByOncomingRate : WEATHER_AUDIO.passByOvertakeRate) + intensity * 0.12;
        const pan = computeStereoPan(car.x, car.z, playerX, playerZ, rightX, rightZ);
        if (!best || volume > best.volume) {
          best = { volume, rate, pan, oncoming };
          bestCar = car;
        }
      }
      if (bestCar) passed.add(bestCar);
      return best;
    },
  };
}

export interface StormThunderTracker {
  step(rain: number, shelter: number, dt: number): ThunderTrigger | null;
}

export function createStormThunderTracker(random: () => number = Math.random): StormThunderTracker {
  let nextDue = 5;

  return {
    step(rain, shelter, dt) {
      if (rain < WEATHER_AUDIO.thunderMinRain) {
        nextDue = 5;
        return null;
      }
      nextDue -= Math.max(0, dt);
      if (nextDue > 0) return null;
      nextDue = WEATHER_AUDIO.thunderIntervalMin + random() * WEATHER_AUDIO.thunderIntervalSpan;
      const intensity = clamp((rain - WEATHER_AUDIO.thunderMinRain) / (1 - WEATHER_AUDIO.thunderMinRain), 0, 1);
      const shelterScale = 1 - clamp(shelter, 0, 1) * (1 - WEATHER_AUDIO.thunderShelterKeep);
      return {
        sound: random() < 0.5 ? 'thunder-1' : 'thunder-2',
        volume: (WEATHER_AUDIO.thunderBaseVolume + intensity * WEATHER_AUDIO.thunderHeavyBonus) * shelterScale,
        rate: 0.88 + random() * 0.2,
        pan: (random() * 2 - 1) * 0.72,
      };
    },
  };
}
