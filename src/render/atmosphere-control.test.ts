import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forcedRainFor, parseAtmosphereQuery, sunsetAmountFor } from './atmosphere-control.ts';

test('atmosphere URL overrides parse weather and lighting variants cleanly', () => {
  assert.deepEqual(parseAtmosphereQuery(new URLSearchParams('')), { weather: null, lighting: null });
  assert.deepEqual(parseAtmosphereQuery(new URLSearchParams('weather=rain&lighting=sunset')), { weather: 'rain', lighting: 'sunset' });
  assert.deepEqual(parseAtmosphereQuery(new URLSearchParams('weather=wet&time=dusk')), { weather: 'rain', lighting: 'sunset' });
  assert.deepEqual(parseAtmosphereQuery(new URLSearchParams('weather=clear&lighting=afternoon')), { weather: 'clear', lighting: 'afternoon' });
  assert.deepEqual(parseAtmosphereQuery(new URLSearchParams('weather=auto&lighting=day')), { weather: 'dynamic', lighting: 'afternoon' });
});

test('weather and lighting helpers map cleanly to simulation inputs', () => {
  assert.equal(forcedRainFor('dynamic'), null);
  assert.equal(forcedRainFor('clear'), 0);
  assert.equal(forcedRainFor('rain'), 1);
  assert.equal(sunsetAmountFor('afternoon'), 0);
  assert.equal(sunsetAmountFor('sunset'), 1);
});
