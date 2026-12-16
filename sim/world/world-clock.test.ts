import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createClockAnchor,
  decomposeWorldTime,
  formatWorldClock,
  parseDayIndex,
  solarStateAt,
  windowOccupancyGlow,
  WORLD_CLOCK,
  worldMinutesAt,
  worldMinutesFromElapsed,
} from './world-clock.ts';

test('default clock runs at 1 in-game minute per real second (24 real minutes per day)', () => {
  assert.equal(WORLD_CLOCK.defaultScale, 60);
  const start = worldMinutesFromElapsed(0, 0);
  const afterOneMinuteReal = worldMinutesFromElapsed(60, 0);
  const after24MinutesReal = worldMinutesFromElapsed(24 * 60, 0);
  assert.equal(start, 0);
  assert.equal(afterOneMinuteReal, 60);
  assert.equal(after24MinutesReal, 1440);
});

test('epoch-anchored clock computes identical world time from wall milliseconds', () => {
  const anchor = createClockAnchor(1_000_000, 8 * 60 + 15, 60);
  assert.equal(worldMinutesAt(anchor, 1_000_000), 495);
  assert.equal(worldMinutesAt(anchor, 1_060_000), 555);
});

test('decomposeWorldTime wraps 7-day calendar with weekdays vs weekends', () => {
  const monMorning = decomposeWorldTime(7 * 60 + 35);
  assert.equal(monMorning.dayName, 'Mon');
  assert.equal(monMorning.isWeekday, true);
  assert.equal(formatWorldClock(monMorning), 'Mon 07:35');
  assert.equal(monMorning.phase, 'day');

  const satEvening = decomposeWorldTime(5 * 1440 + 18 * 60 + 45);
  assert.equal(satEvening.dayName, 'Sat');
  assert.equal(satEvening.isWeekday, false);
  assert.equal(formatWorldClock(satEvening), 'Sat 18:45');
  assert.equal(satEvening.phase, 'dusk');

  const sunNight = decomposeWorldTime(6 * 1440 + 23 * 60 + 5);
  assert.equal(sunNight.dayName, 'Sun');
  assert.equal(sunNight.isWeekday, false);
  assert.equal(sunNight.phase, 'night');
  assert.equal(parseDayIndex('wednesday'), 2);
  assert.equal(parseDayIndex('Sun'), 6);
  assert.equal(parseDayIndex('invalid'), null);
});

test('solarStateAt sweeps smoothly from midnight to noon to sunset to night with unit vectors', () => {
  const midnight = solarStateAt(0);
  const dawn = solarStateAt(6 * 60 + 10);
  const noon = solarStateAt(12 * 60);
  const dusk = solarStateAt(18 * 60 - 10);

  assert.ok(Math.abs(Math.hypot(...noon.sun) - 1) < 1e-6);
  assert.ok(Math.abs(Math.hypot(...midnight.moon) - 1) < 1e-6);
  assert.ok(noon.daylight > 0.99 && noon.nightMix < 0.01 && noon.sun[1] > 0.7);
  assert.ok(midnight.daylight < 0.01 && midnight.nightMix > 0.99 && midnight.sun[1] < -0.7);
  assert.ok(midnight.moon[1] > 0.7);
  assert.ok(dawn.sunsetMix > 0.5 && dusk.sunsetMix > 0.5);
  assert.ok(solarStateAt(5 * 60 + 42).shadowFade < 0.25);
  assert.ok(noon.shadowFade > 0.99);
});

test('building window glow reflects weekday work hours vs residential evening occupancy', () => {
  const workNoon = windowOccupancyGlow(12 * 60, true);
  const weekendNoon = windowOccupancyGlow(12 * 60, false);
  const evening = windowOccupancyGlow(20 * 60, true);
  const deepNight = windowOccupancyGlow(2 * 60, true);

  assert.ok(workNoon.commercial > weekendNoon.commercial + 0.4);
  assert.ok(evening.residential > deepNight.residential + 0.6);
  assert.ok(deepNight.commercial < 0.25 && deepNight.residential < 0.25);
});
