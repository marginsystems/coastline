import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compassBearing, formatDriftBankedToast, formatDriftFailedToast, formatSupplyDropToast } from './sim-events.ts';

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

test('drift banked and failed formatters surface NEW BEST above threshold and suppress tiny scrapes', () => {
  assert.equal(formatDriftBankedToast(240, 60, true), '+240  ·  +$60');
  assert.equal(formatDriftBankedToast(1800, 450, true), '+1,800  ·  NEW BEST  ·  +$450');
  assert.equal(formatDriftBankedToast(1200, 0, false), '+1,200');
  assert.equal(formatDriftFailedToast(45), null);
  assert.equal(formatDriftFailedToast(1450), 'Drift lost  ·  -1,450 PTS');
});
