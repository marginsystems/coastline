import { clamp, lerp, mod, smoothstep } from '../math.ts';
import { solarStateAt } from './world-clock.ts';

export const TOWN_WEATHER = {
  startingHour: 16.7,
  verticalSunScale: 0.82,
  duskElevation: [0.05, 0.45],
  cloudSeconds: 187,
  firstBandOffset: 0.72,
  cloudBandSeconds: 329,
  secondBandOffset: 0.22,
  twilight: [-0.17, 0.35],
  rain: [0.64, 0.84],
  sunZ: [-0.37, 0.095],
  faultyPeriod: 7.8,
  faultyBurst: 0.56,
  faultyDuty: 13,
  faultyLow: 0.16,
} as const;

export interface TownWeather {
  day: number;
  dusk: number;
  angle: number;
  clouds: number;
  rain: number;
  sunX?: number;
  sunY?: number;
  sunZ?: number;
  shadowFade?: number;
}

const angle = (TOWN_WEATHER.startingHour / 24 - 0.25) * Math.PI * 2;
const elevation = Math.sin(angle);
const daylight = smoothstep(...TOWN_WEATHER.twilight, elevation);
const dusk = 1 - smoothstep(...TOWN_WEATHER.duskElevation, Math.abs(elevation));
const sunX = -Math.cos(angle);
const sunY = elevation * TOWN_WEATHER.verticalSunScale;
const sunZ = lerp(...TOWN_WEATHER.sunZ, daylight);
const length = Math.hypot(sunX, sunY, sunZ);
export const TOWN_SUN = [sunX / length, sunY / length, sunZ / length] as const;

export function townWeather(
  seconds: number,
  out: TownWeather = { day: 0, dusk: 0, angle: 0, clouds: 0, rain: 0 },
  minuteOfDay?: number,
): TownWeather {
  const bank = Math.sin((seconds / TOWN_WEATHER.cloudSeconds + TOWN_WEATHER.firstBandOffset) * Math.PI * 2);
  const passing = Math.sin((seconds / TOWN_WEATHER.cloudBandSeconds + TOWN_WEATHER.secondBandOffset) * Math.PI * 2);
  if (minuteOfDay !== undefined && Number.isFinite(minuteOfDay)) {
    const solar = solarStateAt(minuteOfDay);
    out.day = solar.daylight;
    out.dusk = solar.dusk;
    out.angle = solar.angle;
    out.sunX = solar.sun[0];
    out.sunY = solar.sun[1];
    out.sunZ = solar.sun[2];
    out.shadowFade = solar.shadowFade;
  } else {
    out.day = daylight;
    out.dusk = dusk;
    out.angle = angle;
    out.sunX = TOWN_SUN[0];
    out.sunY = TOWN_SUN[1];
    out.sunZ = TOWN_SUN[2];
    out.shadowFade = 1;
  }
  out.clouds = clamp(0.5 + bank * 0.29 + passing * 0.23, 0.13, 0.98);
  out.rain = smoothstep(...TOWN_WEATHER.rain, out.clouds);
  return out;
}

export function faultyLamp(seconds: number, offset: number): number {
  const phase = mod(seconds + offset, TOWN_WEATHER.faultyPeriod);
  if (phase >= TOWN_WEATHER.faultyBurst) return 1;
  return Math.sin(phase * TOWN_WEATHER.faultyDuty * Math.PI * 2) < 0 ? TOWN_WEATHER.faultyLow : 1;
}
