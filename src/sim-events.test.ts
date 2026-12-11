import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compassBearing, formatSupplyDropToast } from './sim-events.ts';

test('compassBearing matches Malibu north=-Z orientation and formatSupplyDropToast includes distance, direction, and payout', () => {
  assert.equal(compassBearing(0, -100), 'N');
  assert.equal(compassBearing(100, -100), 'NE');
  assert.equal(compassBearing(100, 0), 'E');
  assert.equal(compassBearing(0, 100), 'S');
  assert.equal(compassBearing(-100, 0), 'W');
  assert.equal(compassBearing(-100, -100), 'NW');

  assert.equal(formatSupplyDropToast('launched', 0, 200, 0, 0), 'Supply Drop incoming  ·  200m N');
  assert.equal(formatSupplyDropToast('landed', 0, 0, 100, 0), 'Supply Drop landed  ·  100m E  ·  $250');
});
