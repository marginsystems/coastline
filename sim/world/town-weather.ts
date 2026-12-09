import { clamp, lerp, mod, smoothstep } from '../math.ts';

export const TOWN_WEATHER = {
  daySeconds: 16 * 60,
  startingHour: 16.7,
  cloudSeconds: 187,
  firstBandOffset: 0.72,
  cloudBandSeconds: 329,
  secondBandOffset: 0.22,
  twilight: [-0.17, 0.35],
  rain: [0.64, 0.84],
  sunZ: [-0.37, 0.28],
  faultyPeriod: 7.8,
  faultyBurst: 0.56,
  faultyDuty: 13,
  faultyLow: 0.16,
} as const;

export interface TownWeather {
  day: number; dusk: number; angle: number; clouds: number; rain: number;
}

export function townSunZ(day: number): number {
  return lerp(...TOWN_WEATHER.sunZ, day);
}

export function townWeather(seconds: number, out: TownWeather = { day: 0, dusk: 0, angle: 0, clouds: 0, rain: 0 }): TownWeather {
  const fixedDay = TOWN_WEATHER.startingHour / 24;
  const angle = (fixedDay - 0.25) * Math.PI * 2;
  const elevation = Math.sin(angle);
  const bank = Math.sin((seconds / TOWN_WEATHER.cloudSeconds + TOWN_WEATHER.firstBandOffset) * Math.PI * 2);
  const passing = Math.sin((seconds / TOWN_WEATHER.cloudBandSeconds + TOWN_WEATHER.secondBandOffset) * Math.PI * 2);
  out.day = smoothstep(...TOWN_WEATHER.twilight, elevation);
  out.dusk = 1 - smoothstep(0.05, 0.45, Math.abs(elevation));
  out.angle = angle;
  out.clouds = clamp(0.5 + bank * 0.29 + passing * 0.23, 0.13, 0.98);
  out.rain = smoothstep(...TOWN_WEATHER.rain, out.clouds);
  return out;
}

export function faultyLamp(seconds: number, offset: number): number {
  const phase = mod(seconds + offset, TOWN_WEATHER.faultyPeriod);
  if (phase >= TOWN_WEATHER.faultyBurst) return 1;
  return Math.sin(phase * TOWN_WEATHER.faultyDuty * Math.PI * 2) < 0 ? TOWN_WEATHER.faultyLow : 1;
}
