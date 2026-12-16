import { clamp, lerp } from '../math.ts';
import { WORLD_CLOCK } from './world-clock.ts';

export const CITIZEN_MOOD = {
  baselineEnergy: 95,
  baselineStress: 8,
  baselineAggression: 10,
  idealSleepMinutes: 465,
  minSleepMinutes: 60,
  maxDelayMinutes: 360,
  maxSleepShiftMinutes: 300,
  awakeEnergyDrainPerHour: 2.8,
  workStressPerHour: 1.4,
  homeStressDecayPerHour: 4.5,
  weekendStressDecayPerHour: 7.5,
  aggressionDecayPerHour: 3.2,
  sleepEnergyRecoveryMax: 68,
  sleepDeficitEnergyPenaltyPerHour: 15,
  sleepDeficitStressPerHour: 9.5,
  sleepDeficitAggressionPerHour: 12.5,
  sleepStressRecoveryFull: 28,
  sleepAggressionRecoveryFull: 24,
  weekendBonusRecovery: 1.35,
  delayStressPerMinute: 0.32,
  delayAggressionPerMinute: 0.28,
  tiredThreshold: 64,
  stressedThreshold: 48,
  aggressiveThreshold: 52,
  maxOversleepMinutes: 22,
  baselinePruneEnergy: 90,
  baselinePruneStress: 12,
  baselinePruneAggression: 14,
} as const;

export type CitizenMoodTag = 'calm' | 'tired' | 'stressed' | 'aggressive';

export interface CitizenMoodBars {
  energy: number;
  stress: number;
  aggression: number;
}

export interface CitizenScheduleTimes {
  readonly wakeMin: number;
  readonly departMin: number;
  readonly workEndMin: number;
  readonly sleepMin: number;
}

export interface CitizenMemory extends CitizenMoodBars {
  delayMinutes: number;
  pendingSleepShiftMinutes: number;
  lastUpdatedMinute: number;
  lastSettledDay: number;
  carWreckedUntilMinute: number;
  wreckX: number | null;
  wreckZ: number | null;
  wreckYaw: number;
  incidentCount: number;
}

export interface CitizenBehaviorProfile {
  readonly moodTag: CitizenMoodTag;
  readonly driveSpeedScale: number;
  readonly followGapMetres: number;
  readonly hornPatienceSeconds: number;
  readonly hornTendency: number;
  readonly walkSpeedScale: number;
  readonly oversleepMinutes: number;
  readonly irritateScale: number;
}

export function createBaselineMood(): CitizenMoodBars {
  return {
    energy: CITIZEN_MOOD.baselineEnergy,
    stress: CITIZEN_MOOD.baselineStress,
    aggression: CITIZEN_MOOD.baselineAggression,
  };
}

export function createCitizenMemory(totalMinutes: number): CitizenMemory {
  const dayIndex = Math.floor(totalMinutes / WORLD_CLOCK.minutesPerDay);
  return {
    energy: CITIZEN_MOOD.baselineEnergy,
    stress: CITIZEN_MOOD.baselineStress,
    aggression: CITIZEN_MOOD.baselineAggression,
    delayMinutes: 0,
    pendingSleepShiftMinutes: 0,
    lastUpdatedMinute: totalMinutes,
    lastSettledDay: dayIndex,
    carWreckedUntilMinute: -1,
    wreckX: null,
    wreckZ: null,
    wreckYaw: 0,
    incidentCount: 0,
  };
}

export function moodTagOf(mood: Readonly<CitizenMoodBars>): CitizenMoodTag {
  if (mood.aggression >= CITIZEN_MOOD.aggressiveThreshold) return 'aggressive';
  if (mood.stress >= CITIZEN_MOOD.stressedThreshold) return 'stressed';
  if (mood.energy <= CITIZEN_MOOD.tiredThreshold) return 'tired';
  return 'calm';
}

export function moodBehaviorOf(mood: Readonly<CitizenMoodBars>): CitizenBehaviorProfile {
  const energy = clamp(mood.energy, 0, 100);
  const stress = clamp(mood.stress, 0, 100);
  const aggression = clamp(mood.aggression, 0, 100);
  const fatigue = clamp((80 - energy) / 60, 0, 1);
  const aggro = clamp((aggression - 15) / 70, 0, 1);
  const tension = clamp((stress - 15) / 70, 0, 1);
  const moodTag = moodTagOf(mood);
  const driveSpeedScale = clamp(1 - fatigue * 0.16 + aggro * 0.28 + tension * 0.08, 0.76, 1.34);
  const followGapMetres = clamp(lerp(11.5, 5.4, Math.max(aggro, tension * 0.7)), 5.0, 12.0);
  const hornPatienceSeconds = clamp(lerp(5.8, 1.0, Math.max(aggro, tension * 0.85)), 0.9, 6.2);
  const hornTendency = clamp(0.12 + aggro * 0.72 + tension * 0.3 + fatigue * 0.15, 0, 1);
  const walkSpeedScale = clamp(1 - fatigue * 0.22 + aggro * 0.16 + tension * 0.1, 0.74, 1.24);
  const oversleepMinutes = Math.round(fatigue * CITIZEN_MOOD.maxOversleepMinutes);
  const irritateScale = clamp(1 + fatigue * 0.65 + aggro * 0.85, 1, 2.5);
  return {
    moodTag,
    driveSpeedScale,
    followGapMetres,
    hornPatienceSeconds,
    hornTendency,
    walkSpeedScale,
    oversleepMinutes,
    irritateScale,
  };
}

export function recordCitizenInterruption(
  memory: CitizenMemory,
  deltaDelayMinutes: number,
  stressHit: number,
  aggressionHit: number,
  totalMinutes: number,
  affectsBedtime = true,
): void {
  const safeDelay = Math.max(0, deltaDelayMinutes);
  const behavior = moodBehaviorOf(memory);
  memory.delayMinutes = clamp(memory.delayMinutes + safeDelay, 0, CITIZEN_MOOD.maxDelayMinutes);
  if (affectsBedtime && safeDelay > 0) {
    memory.pendingSleepShiftMinutes = clamp(
      memory.pendingSleepShiftMinutes + safeDelay,
      0,
      CITIZEN_MOOD.maxSleepShiftMinutes,
    );
  }
  const delayStress = safeDelay * CITIZEN_MOOD.delayStressPerMinute;
  const delayAggro = safeDelay * CITIZEN_MOOD.delayAggressionPerMinute;
  memory.stress = clamp(memory.stress + (stressHit + delayStress) * behavior.irritateScale, 0, 100);
  memory.aggression = clamp(memory.aggression + (aggressionHit + delayAggro) * behavior.irritateScale, 0, 100);
  memory.energy = clamp(memory.energy - safeDelay * 0.08 - stressHit * 0.12, 5, 100);
  memory.lastUpdatedMinute = Math.max(memory.lastUpdatedMinute, totalMinutes);
  if (stressHit >= 8 || safeDelay >= 5) memory.incidentCount += 1;
}

function settleOneNightSleep(
  memory: CitizenMemory,
  schedule: CitizenScheduleTimes,
  nextDayIndex: number,
): void {
  const dayOfWeek = ((nextDayIndex % WORLD_CLOCK.daysPerWeek) + WORLD_CLOCK.daysPerWeek) % WORLD_CLOCK.daysPerWeek;
  const isWeekendMorning = dayOfWeek >= 5;
  const idealSleep = Math.max(
    360,
    schedule.wakeMin + WORLD_CLOCK.minutesPerDay - schedule.sleepMin + (isWeekendMorning ? 75 : 0),
  );
  const shift = clamp(memory.pendingSleepShiftMinutes, 0, CITIZEN_MOOD.maxSleepShiftMinutes);
  const actualSleep = Math.max(CITIZEN_MOOD.minSleepMinutes, idealSleep - shift);
  const deficitMinutes = Math.max(0, idealSleep - actualSleep);
  const sleepRatio = clamp(actualSleep / idealSleep, 0.15, 1.15);
  const deficitHours = deficitMinutes / WORLD_CLOCK.minutesPerHour;
  const recoveryBoost = isWeekendMorning ? CITIZEN_MOOD.weekendBonusRecovery : 1;

  if (deficitMinutes > 15) {
    const recovered = CITIZEN_MOOD.sleepEnergyRecoveryMax * sleepRatio * 0.65;
    const targetEnergy = clamp(
      CITIZEN_MOOD.baselineEnergy - deficitHours * CITIZEN_MOOD.sleepDeficitEnergyPenaltyPerHour,
      18,
      CITIZEN_MOOD.baselineEnergy,
    );
    memory.energy = clamp(Math.min(targetEnergy, memory.energy + recovered), 12, 100);
    memory.stress = clamp(
      memory.stress - CITIZEN_MOOD.sleepStressRecoveryFull * 0.25 + deficitHours * CITIZEN_MOOD.sleepDeficitStressPerHour,
      CITIZEN_MOOD.baselineStress,
      100,
    );
    memory.aggression = clamp(
      memory.aggression - CITIZEN_MOOD.sleepAggressionRecoveryFull * 0.2 + deficitHours * CITIZEN_MOOD.sleepDeficitAggressionPerHour,
      CITIZEN_MOOD.baselineAggression,
      100,
    );
  } else {
    memory.energy = clamp(memory.energy + CITIZEN_MOOD.sleepEnergyRecoveryMax * recoveryBoost, 0, CITIZEN_MOOD.baselineEnergy);
    memory.stress = clamp(
      memory.stress - CITIZEN_MOOD.sleepStressRecoveryFull * recoveryBoost,
      CITIZEN_MOOD.baselineStress,
      100,
    );
    memory.aggression = clamp(
      memory.aggression - CITIZEN_MOOD.sleepAggressionRecoveryFull * recoveryBoost,
      CITIZEN_MOOD.baselineAggression,
      100,
    );
  }

  memory.pendingSleepShiftMinutes = 0;
  memory.delayMinutes = 0;
  memory.wreckX = null;
  memory.wreckZ = null;
  memory.lastSettledDay = nextDayIndex;
}

function applyAwakeDrain(
  memory: CitizenMemory,
  schedule: CitizenScheduleTimes,
  dayIndex: number,
  windowStart: number,
  windowEnd: number,
): void {
  if (windowEnd <= windowStart) return;
  const dayBase = dayIndex * WORLD_CLOCK.minutesPerDay;
  const awakeStart = dayBase + schedule.wakeMin;
  const awakeEnd = dayBase + schedule.sleepMin + memory.pendingSleepShiftMinutes;
  const currentOverlap = Math.max(0, Math.min(windowEnd, awakeEnd) - Math.max(windowStart, awakeStart));
  const prevAwakeEnd = (dayIndex - 1) * WORLD_CLOCK.minutesPerDay + schedule.sleepMin + memory.pendingSleepShiftMinutes;
  const prevOverflow = Math.max(0, Math.min(windowEnd, Math.min(prevAwakeEnd, awakeStart)) - Math.max(windowStart, dayBase));
  const awakeHours = Math.min(18, (currentOverlap + prevOverflow) / WORLD_CLOCK.minutesPerHour);
  if (awakeHours <= 0) return;
  const dayOfWeek = ((dayIndex % WORLD_CLOCK.daysPerWeek) + WORLD_CLOCK.daysPerWeek) % WORLD_CLOCK.daysPerWeek;
  const isWeekend = dayOfWeek >= 5;
  memory.energy = clamp(memory.energy - awakeHours * CITIZEN_MOOD.awakeEnergyDrainPerHour, 15, 100);
  const stressDecay = isWeekend ? CITIZEN_MOOD.weekendStressDecayPerHour : CITIZEN_MOOD.homeStressDecayPerHour;
  memory.stress = clamp(memory.stress - awakeHours * stressDecay * 0.5, CITIZEN_MOOD.baselineStress, 100);
  memory.aggression = clamp(memory.aggression - awakeHours * CITIZEN_MOOD.aggressionDecayPerHour * 0.5, CITIZEN_MOOD.baselineAggression, 100);
}

export function advanceCitizenMood(
  memory: CitizenMemory,
  schedule: CitizenScheduleTimes,
  toTotalMinutes: number,
): void {
  if (!Number.isFinite(toTotalMinutes) || toTotalMinutes <= memory.lastUpdatedMinute) return;
  const fromMin = memory.lastUpdatedMinute;
  const startDay = Math.floor(fromMin / WORLD_CLOCK.minutesPerDay);
  const endDay = Math.floor(toTotalMinutes / WORLD_CLOCK.minutesPerDay);
  const maxDayLoop = Math.min(endDay, startDay + 14);

  if (endDay > maxDayLoop) {
    memory.energy = CITIZEN_MOOD.baselineEnergy;
    memory.stress = CITIZEN_MOOD.baselineStress;
    memory.aggression = CITIZEN_MOOD.baselineAggression;
    memory.delayMinutes = 0;
    memory.pendingSleepShiftMinutes = 0;
    memory.lastSettledDay = endDay;
    memory.lastUpdatedMinute = toTotalMinutes;
    return;
  }

  let cursor = fromMin;
  for (let day = startDay; day <= endDay; day++) {
    const wakeTotal = day * WORLD_CLOCK.minutesPerDay + schedule.wakeMin;
    if (day > memory.lastSettledDay && wakeTotal > cursor && wakeTotal <= toTotalMinutes) {
      applyAwakeDrain(memory, schedule, day - 1, cursor, wakeTotal);
      settleOneNightSleep(memory, schedule, day);
      cursor = wakeTotal;
    } else if (day === startDay && memory.lastSettledDay < startDay && wakeTotal <= toTotalMinutes) {
      settleOneNightSleep(memory, schedule, startDay);
      cursor = Math.max(cursor, wakeTotal);
    }
    const nextDayStart = (day + 1) * WORLD_CLOCK.minutesPerDay;
    const segEnd = Math.min(toTotalMinutes, nextDayStart);
    if (segEnd > cursor) {
      applyAwakeDrain(memory, schedule, day, cursor, segEnd);
      cursor = segEnd;
    }
  }

  memory.lastUpdatedMinute = toTotalMinutes;
}

export function isBaselineMemory(memory: Readonly<CitizenMemory>, totalMinutes: number): boolean {
  return (
    memory.energy >= CITIZEN_MOOD.baselinePruneEnergy &&
    memory.stress <= CITIZEN_MOOD.baselinePruneStress &&
    memory.aggression <= CITIZEN_MOOD.baselinePruneAggression &&
    memory.delayMinutes < 1 &&
    memory.pendingSleepShiftMinutes < 1 &&
    memory.carWreckedUntilMinute <= totalMinutes
  );
}
