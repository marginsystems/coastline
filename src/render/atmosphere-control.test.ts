import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blendToward, forcedRainFor, nightAmountFor, parseAtmosphereQuery, sunsetAmountFor } from './atmosphere-control.ts';

test('atmosphere URL overrides parse weather and lighting variants cleanly', () => {
  assert.deepEqual(parseAtmosphereQuery(new URLSearchParams('')), { weather: null, lighting: null });
  assert.deepEqual(parseAtmosphereQuery(new URLSearchParams('weather=rain&lighting=sunset')), { weather: 'rain', lighting: 'sunset' });
  assert.deepEqual(parseAtmosphereQuery(new URLSearchParams('weather=wet&time=dusk')), { weather: 'rain', lighting: 'sunset' });
  assert.deepEqual(parseAtmosphereQuery(new URLSearchParams('weather=clear&lighting=afternoon')), { weather: 'clear', lighting: 'afternoon' });
  assert.deepEqual(parseAtmosphereQuery(new URLSearchParams('weather=rain&lighting=night')), { weather: 'rain', lighting: 'night' });
  assert.deepEqual(parseAtmosphereQuery(new URLSearchParams('time=neon')), { weather: null, lighting: 'night' });
  assert.deepEqual(parseAtmosphereQuery(new URLSearchParams('weather=auto&lighting=day')), { weather: 'dynamic', lighting: 'afternoon' });
});

test('weather and lighting helpers map cleanly to simulation inputs', () => {
  assert.equal(forcedRainFor('dynamic'), null);
  assert.equal(forcedRainFor('clear'), 0);
  assert.equal(forcedRainFor('rain'), 1);
  assert.equal(sunsetAmountFor('afternoon'), 0);
  assert.equal(sunsetAmountFor('sunset'), 1);
  assert.equal(nightAmountFor('sunset'), 0);
  assert.equal(nightAmountFor('night'), 1);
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
