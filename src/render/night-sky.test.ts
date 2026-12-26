import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DISTANT_RANGES, rangeHaze } from '../world/open-world/distant-ranges.ts';
import { Color } from 'three';
import { daySkyFill, probeLightRatio, townFogDensity } from './night-sky.ts';

const hidden = (density: number, metres: number): number => 1 - Math.exp(-((density * metres) ** 2));

test('reflected sunlight follows the live source strength and color without leaving residual light', () => {
  const tint = new Color(), day = new Color(0xffe6c8), dusk = new Color(0xffa46d);
  probeLightRatio(tint, day, day, 1);
  assert.deepEqual(tint.toArray(), [1, 1, 1]);
  probeLightRatio(tint, day, day, 0.5);
  assert.deepEqual(tint.toArray(), [0.5, 0.5, 0.5]);
  probeLightRatio(tint, dusk, day, 0.5);
  assert.equal(tint.r, 0.5);
  assert.ok(tint.r > tint.g && tint.g > tint.b);
  probeLightRatio(tint, day, day, 0);
  assert.deepEqual(tint.toArray(), [0, 0, 0]);
});

test('cloud cover brightens the sky light by day, because the sky takes over from the sun', () => {
  assert.ok(daySkyFill(0.5, 0) > daySkyFill(0.13, 0));
  assert.ok(daySkyFill(0.98, 0) > daySkyFill(0.13, 0) * 1.5);
});

test('a cloudy sunset stays dim', () => {
  assert.ok(daySkyFill(0.98, 1) < daySkyFill(0.13, 0));
});

test('a hill in front of the mountains is never hazier than the mountains behind it', () => {
  const [{ radius, distance }] = DISTANT_RANGES.layers, clear = { day: 1, rain: 0 };
  assert.ok(hidden(townFogDensity(clear), radius) <= rangeHaze(distance, 0));
  assert.ok(hidden(townFogDensity(clear, 1), radius) <= rangeHaze(distance, 0, 1));
});

test('hills half a kilometre away keep their own colour on a dry night', () => {
  assert.ok(hidden(townFogDensity({ day: 0, rain: 0 }), 500) < 0.2);
});

test('rain closes in by day and night, and a wet night stays the thickest', () => {
  for (const day of [0, 0.5, 1]) {
    const falling = [0, 0.25, 0.5, 0.75, 1].map((rain) => townFogDensity({ day, rain }));
    assert.ok(falling.every((density, i) => i === 0 || density > (falling[i - 1] ?? 0)));
  }
  assert.ok(Math.abs(townFogDensity({ day: 1, rain: 1 }) - 0.00335) < 1e-9);
  assert.ok(Math.abs(townFogDensity({ day: 0, rain: 1 }) - 0.00587) < 1e-9);
});
