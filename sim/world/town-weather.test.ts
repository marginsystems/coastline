import assert from 'node:assert/strict';
import { test } from 'node:test';
import { faultyLamp, townWeather, TOWN_SUN, TOWN_WEATHER } from './town-weather.ts';

test('Malibu holds the same afternoon sun as the weather changes', () => {
  const opening = townWeather(0);
  assert.ok(Math.abs(Math.hypot(...TOWN_SUN) - 1) < 1e-10);
  assert.ok(TOWN_SUN[1] > 0.2 && TOWN_SUN[1] < 0.4);
  for (const seconds of [0, 87, 375, 960, 3700]) {
    const weather = townWeather(seconds);
    assert.equal(weather.day, opening.day);
    assert.equal(weather.dusk, opening.dusk);
    assert.equal(weather.angle, opening.angle);
  }
});

test('clouds bring intermittent rain and a faulty light is steady between short dropouts', () => {
  const rain = Array.from({ length: 480 }, (_, i) => townWeather(i).rain);
  assert.ok(rain.includes(0) && rain.includes(1));
  const pulse = Array.from({ length: 130 }, (_, i) => faultyLamp(i * 0.01, 0));
  assert.ok(pulse.includes(TOWN_WEATHER.faultyLow));
  assert.ok(pulse.slice(60).every((strength) => strength === 1));
});

test('the first half-minute opens under broken cloud before rain can roll in', () => {
  for (let second = 0; second <= 30; second++) {
    const weather = townWeather(second);
    assert.equal(weather.rain, 0);
    assert.ok(weather.day > 0.95);
    assert.ok(weather.clouds < TOWN_WEATHER.rain[0]);
  }
  assert.ok(Array.from({ length: 100 }, (_, second) => townWeather(second + 30).rain).some((rain) => rain > 0));
});

test('townWeather follows dynamic minuteOfDay solar arc when provided', () => {
  const noon = townWeather(0, undefined, 12 * 60);
  const midnight = townWeather(0, undefined, 0);
  assert.ok(noon.day > 0.98 && (noon.sunY ?? 0) > 0.7);
  assert.ok(midnight.day < 0.02 && (midnight.sunY ?? 0) < -0.7);
});
