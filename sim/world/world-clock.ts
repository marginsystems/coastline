import { M } from '../dmath.ts';
import { clamp, lerp, mod, smoothstep } from '../math.ts';

export const WORLD_CLOCK = {
  minutesPerHour: 60,
  hoursPerDay: 24,
  minutesPerDay: 1440,
  daysPerWeek: 7,
  minutesPerWeek: 10080,
  defaultScale: 60,
  defaultStartMinutes: 7 * 60 + 50,
  verticalSunScale: 0.84,
  elevationBias: 0.08,
  sunZRange: [-0.36, 0.14],
  twilightElevation: [-0.14, 0.28],
  goldenElevation: [0.02, 0.44],
  dawnCenterHour: 6.2,
  duskCenterHour: 18.2,
  dayPhaseThresholds: {
    dawnStart: 5 * 60,
    dayStart: 7 * 60 + 30,
    duskStart: 17 * 60 + 30,
    nightStart: 20 * 60,
  },
} as const;

export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export type DayName = typeof DAY_NAMES[number];

export type DayPhase = 'dawn' | 'day' | 'dusk' | 'night';

export interface WorldClockAnchor {
  readonly epochMs: number;
  readonly timeScale: number;
  readonly offsetMinutes: number;
}

export interface WorldTime {
  readonly totalMinutes: number;
  readonly minuteOfDay: number;
  readonly hour: number;
  readonly minute: number;
  readonly dayIndex: number;
  readonly dayOfWeek: number;
  readonly dayName: DayName;
  readonly isWeekday: boolean;
  readonly phase: DayPhase;
}

export interface SolarState {
  readonly angle: number;
  readonly elevation: number;
  readonly daylight: number;
  readonly dusk: number;
  readonly sunsetMix: number;
  readonly nightMix: number;
  readonly sun: readonly [number, number, number];
  readonly moon: readonly [number, number, number];
  readonly shadowFade: number;
}

export interface WindowOccupancyGlow {
  readonly residential: number;
  readonly commercial: number;
}

export function createClockAnchor(
  epochMs: number,
  offsetMinutes: number = WORLD_CLOCK.defaultStartMinutes,
  timeScale: number = WORLD_CLOCK.defaultScale,
): WorldClockAnchor {
  return {
    epochMs,
    timeScale: Math.max(0, timeScale),
    offsetMinutes,
  };
}

export function worldMinutesAt(anchor: WorldClockAnchor, nowMs: number): number {
  const elapsedSeconds = (nowMs - anchor.epochMs) / 1000;
  return anchor.offsetMinutes + (elapsedSeconds * anchor.timeScale) / WORLD_CLOCK.minutesPerHour;
}

export function worldMinutesFromElapsed(
  elapsedSeconds: number,
  startMinutes: number = WORLD_CLOCK.defaultStartMinutes,
  timeScale: number = WORLD_CLOCK.defaultScale,
): number {
  return startMinutes + (elapsedSeconds * Math.max(0, timeScale)) / WORLD_CLOCK.minutesPerHour;
}

export function dayPhaseAt(minuteOfDay: number): DayPhase {
  const m = mod(minuteOfDay, WORLD_CLOCK.minutesPerDay);
  const t = WORLD_CLOCK.dayPhaseThresholds;
  if (m >= t.dayStart && m < t.duskStart) return 'day';
  if (m >= t.dawnStart && m < t.dayStart) return 'dawn';
  if (m >= t.duskStart && m < t.nightStart) return 'dusk';
  return 'night';
}

export function decomposeWorldTime(totalMinutes: number): WorldTime {
  const safe = Number.isFinite(totalMinutes) ? totalMinutes : WORLD_CLOCK.defaultStartMinutes;
  const dayIndex = Math.floor(safe / WORLD_CLOCK.minutesPerDay);
  const minuteOfDay = mod(safe, WORLD_CLOCK.minutesPerDay);
  const wholeMinutes = Math.floor(minuteOfDay);
  const hour = Math.floor(wholeMinutes / WORLD_CLOCK.minutesPerHour) % WORLD_CLOCK.hoursPerDay;
  const minute = wholeMinutes % WORLD_CLOCK.minutesPerHour;
  const dayOfWeek = Math.floor(mod(dayIndex, WORLD_CLOCK.daysPerWeek));
  const dayName = DAY_NAMES[dayOfWeek] ?? 'Mon';
  return {
    totalMinutes: safe,
    minuteOfDay,
    hour,
    minute,
    dayIndex,
    dayOfWeek,
    dayName,
    isWeekday: dayOfWeek < 5,
    phase: dayPhaseAt(minuteOfDay),
  };
}

export function formatWorldClock(time: Pick<WorldTime, 'dayName' | 'hour' | 'minute'>): string {
  const hh = String(time.hour).padStart(2, '0');
  const mm = String(time.minute).padStart(2, '0');
  return `${time.dayName} ${hh}:${mm}`;
}

export function parseDayIndex(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase().slice(0, 3);
  const idx = DAY_NAMES.findIndex((name) => name.toLowerCase() === normalized);
  return idx >= 0 ? idx : null;
}

export function solarStateAt(minuteOfDay: number): SolarState {
  const hour = mod(minuteOfDay, WORLD_CLOCK.minutesPerDay) / WORLD_CLOCK.minutesPerHour;
  const angle = (hour / WORLD_CLOCK.hoursPerDay - 0.25) * Math.PI * 2;
  const elevation = clamp(M.sin(angle) + WORLD_CLOCK.elevationBias, -1, 1);
  const daylight = smoothstep(WORLD_CLOCK.twilightElevation[0], WORLD_CLOCK.twilightElevation[1], elevation);
  const dusk = 1 - smoothstep(WORLD_CLOCK.goldenElevation[0], WORLD_CLOCK.goldenElevation[1], Math.abs(elevation));
  const goldenGate = smoothstep(-0.1, 0.04, elevation) * (1 - smoothstep(0.18, 0.46, elevation));
  const sunsetMix = clamp(goldenGate * 1.18, 0, 1);
  const nightMix = clamp(1 - smoothstep(-0.12, 0.1, elevation), 0, 1);
  const rawSunX = -M.cos(angle);
  const rawSunY = elevation * WORLD_CLOCK.verticalSunScale;
  const rawSunZ = lerp(WORLD_CLOCK.sunZRange[0], WORLD_CLOCK.sunZRange[1], daylight);
  const len = Math.max(1e-6, M.hypot(rawSunX, rawSunY, rawSunZ));
  const sx = rawSunX / len;
  const sy = rawSunY / len;
  const sz = rawSunZ / len;
  const shadowFade = smoothstep(0.02, 0.14, Math.abs(sy));
  return {
    angle,
    elevation,
    daylight,
    dusk,
    sunsetMix,
    nightMix,
    sun: [sx, sy, sz],
    moon: [-sx, -sy, -sz],
    shadowFade,
  };
}

export function windowOccupancyGlow(minuteOfDay: number, isWeekday: boolean): WindowOccupancyGlow {
  const hour = mod(minuteOfDay, WORLD_CLOCK.minutesPerDay) / WORLD_CLOCK.minutesPerHour;
  const morningHome = smoothstep(5.5, 6.6, hour) * (1 - smoothstep(8.0, 9.5, hour));
  const eveningHome = smoothstep(16.8, 18.4, hour) * (1 - smoothstep(22.2, 23.8, hour));
  const lateNightHome = 0.14;
  const weekendHome = isWeekday ? 0 : 0.35 * smoothstep(7.0, 9.0, hour) * (1 - smoothstep(21.0, 23.5, hour));
  const residential = clamp(Math.max(lateNightHome, morningHome * 0.85, eveningHome, weekendHome), 0.12, 1);

  const weekdayOffice = isWeekday
    ? smoothstep(7.2, 8.8, hour) * (1 - smoothstep(18.0, 21.0, hour))
    : 0.22 * smoothstep(9.0, 11.0, hour) * (1 - smoothstep(17.5, 20.0, hour));
  const janitorialNight = 0.16;
  const commercial = clamp(Math.max(janitorialNight, weekdayOffice), 0.14, 1);

  return { residential, commercial };
}
