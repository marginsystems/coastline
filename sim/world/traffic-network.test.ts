import assert from 'node:assert/strict';
import { test } from 'node:test';
import { trafficPolicy } from './traffic-network.ts';
import { TRAFFIC_WEIGHTS } from './traffic-weights.ts';

test('trained weights match two hidden layers with a scalar decision', () => {
  for (const weights of Object.values(TRAFFIC_WEIGHTS)) {
    assert.equal(weights.length, 16 * 5 + 16 * 17 + 17);
    assert.ok(weights.every(Number.isFinite));
  }
});

test('parking, queues and isolated obstacles produce different learned responses', () => {
  assert.ok(trafficPolicy.parking(5, 0, 1, 0));
  assert.ok(!trafficPolicy.parking(5, 5, 1, 0));
  assert.ok(!trafficPolicy.parking(5, 0, -1, 0));
  assert.ok(trafficPolicy.overtake(15, 35, 35, 0));
  assert.ok(!trafficPolicy.overtake(15, 5, 35, 0));
  assert.ok(trafficPolicy.overtake(24, 8, 24, 0));
  assert.ok(!trafficPolicy.overtake(24, 8, 24, 1));
  assert.ok(!trafficPolicy.overtake(15, 35, 5, 0));
  assert.ok(!trafficPolicy.restart(6, 0, 1, true));
  assert.ok(trafficPolicy.restart(6, 0, 3, true));
});
