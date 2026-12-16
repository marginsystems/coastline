import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeHornSpatial } from './living-city-session.ts';

test('computeHornSpatial attenuates volume with distance and raises urgency for aggressive drivers', () => {
  const calm = computeHornSpatial(10, 0, 0, 0, 1, 0, false);
  const aggro = computeHornSpatial(10, 0, 0, 0, 1, 0, true);
  assert.ok(calm && aggro);
  assert.ok(aggro.volume > calm.volume);
  assert.ok(aggro.rate > calm.rate);
  assert.ok(calm.pan > 0.9);
  assert.equal(computeHornSpatial(200, 0, 0, 0, 1, 0, true), null);
});
