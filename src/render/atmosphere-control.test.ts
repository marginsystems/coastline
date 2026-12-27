import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blendToward, forcedRainFor, nightAmountFor, parseAtmosphereQuery, shouldPreloadNeon, shouldPreloadNightPhoto, sunsetAmountFor } from './atmosphere-control.ts';

test('atmosphere URL overrides parse weather, lighting, and clock parameters cleanly', () => {
  assert.deepEqual(parseAtmosphereQuery(new URLSearchParams('')), { weather: null, lighting: null, startHour: null, startDay: null, timeScale: null });
  assert.deepEqual(parseAtmosphereQuery(new URLSearchParams('weather=rain&lighting=sunset')), { weather: 'rain', lighting: 'sunset', startHour: null, startDay: null, timeScale: null });
  assert.deepEqual(parseAtmosphereQuery(new URLSearchParams('weather=wet&time=dusk')), { weather: 'rain', lighting: 'sunset', startHour: null, startDay: null, timeScale: null });
  assert.deepEqual(parseAtmosphereQuery(new URLSearchParams('weather=clear&lighting=afternoon')), { weather: 'clear', lighting: 'afternoon', startHour: null, startDay: null, timeScale: null });
  assert.deepEqual(parseAtmosphereQuery(new URLSearchParams('weather=rain&lighting=night')), { weather: 'rain', lighting: 'night', startHour: null, startDay: null, timeScale: null });
  assert.deepEqual(parseAtmosphereQuery(new URLSearchParams('time=neon')), { weather: null, lighting: 'night', startHour: null, startDay: null, timeScale: null });
  assert.deepEqual(parseAtmosphereQuery(new URLSearchParams('weather=auto&lighting=day')), { weather: 'dynamic', lighting: 'afternoon', startHour: null, startDay: null, timeScale: null });
  assert.deepEqual(parseAtmosphereQuery(new URLSearchParams('time=cycle&hour=17.5&day=sat&scale=120')), { weather: null, lighting: 'cycle', startHour: 17.5, startDay: 5, timeScale: 120 });
});

test('weather and lighting helpers map cleanly to simulation inputs', () => {
  assert.equal(forcedRainFor('dynamic'), null);
  assert.equal(forcedRainFor('clear'), 0);
  assert.equal(forcedRainFor('rain'), 1);
  assert.equal(sunsetAmountFor('cycle'), 0);
  assert.equal(sunsetAmountFor('afternoon'), 0);
  assert.equal(sunsetAmountFor('sunset'), 1);
  assert.equal(nightAmountFor('sunset'), 0);
  assert.equal(nightAmountFor('night'), 1);
  assert.equal(shouldPreloadNeon(new URLSearchParams('lighting=cycle')), true);
  assert.equal(shouldPreloadNeon(new URLSearchParams('lighting=day')), false);
});

test('early night reflections follow the initial lighting and clock without adding a daytime download', () => {
  for (const query of ['lighting=night&hour=12', 'time=neon', 'lighting=cycle&hour=23', 'time=live&hour=1']) {
    assert.equal(shouldPreloadNightPhoto(new URLSearchParams(query)), true, query);
  }
  for (const query of ['lighting=afternoon&hour=23', 'time=dusk', 'lighting=cycle', 'time=live&hour=12']) {
    assert.equal(shouldPreloadNightPhoto(new URLSearchParams(query)), false, query);
  }
});

test('a lighting change eases over many frames and starts settled on load', () => {
  assert.equal(blendToward(null, 1, 1 / 60), 1);
  let amount = 0, previous = 0, frames = 0;
  while (amount < 1 && frames < 1000) {
    amount = blendToward(amount, 1, 1 / 60);
    assert.ok(amount > previous && amount - previous < 0.06);
    previous = amount;
    frames++;
  }
  assert.equal(amount, 1);
  assert.ok(frames > 60);
});
