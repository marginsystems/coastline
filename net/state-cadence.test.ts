import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quantizeOwaState, STATE_CADENCE, stateSendIntervalMs } from './state-cadence.ts';

test('quantizeOwaState rounds integer, speed, and coordinate slots cleanly', () => {
  const q = quantizeOwaState([12.3456, 0.008, -44.991, 1.2345, -0.129, 84.4, 25.6, 1, 1, 42.37, 2, 16, -0.346, 3]);
  assert.deepEqual(q, [12.35, 0.01, -44.99, 1.23, -0.13, 84, 26, 1, 1, 42.4, 2, 16, -0.35, 3]);
});

test('stateSendIntervalMs suppresses parked micro-jitter, throttles straight cruise, and sends active turns and combat immediately', () => {
  const parkedA = quantizeOwaState([10, 0.0, 20, 0.5, 0, 100, 50, 1, 1, 0, -1, 0, 0, 0]);
  const parkedB = quantizeOwaState([10.01, 0.01, 20.01, 0.5, 0, 100, 50, 1, 1, 0, -1, 0, 0, 0]);
  assert.equal(stateSendIntervalMs(null, parkedA), 0);
  assert.equal(stateSendIntervalMs(parkedA, parkedB), null);

  const damaged = quantizeOwaState([10.01, 0.01, 20.01, 0.5, 0, 76, 50, 1, 1, 0, -1, 0, 0, 0]);
  assert.equal(stateSendIntervalMs(parkedA, damaged), STATE_CADENCE.activeMs);

  const cruiseA = quantizeOwaState([0, 0, 100, 0, 0, 100, 50, 1, 1, 45, -1, 0, 0.01, 0]);
  const cruiseB = quantizeOwaState([0, 0, 104.5, 0.01, 0, 100, 50, 1, 1, 45.2, -1, 0, 0.02, 0]);
  assert.equal(stateSendIntervalMs(cruiseA, cruiseB), STATE_CADENCE.cruiseMs);

  const turning = quantizeOwaState([0.6, 0, 104.5, 0.12, 0, 100, 50, 1, 1, 44.8, -1, 0, 0.35, 0]);
  assert.equal(stateSendIntervalMs(cruiseA, turning), STATE_CADENCE.activeMs);
});
