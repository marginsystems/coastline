import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorld } from '../../../sim/world.ts';
import { createPedestrian, stepPedestrian, townCrossings, signalAt, TOWN } from '../../../sim/world/town.ts';
import { createPedestrianImpact } from './pedestrian-impact.ts';

const origin = { x: 0, y: 0.98, z: 0 }, forward = { x: 0, y: 0, z: 1 };

test('the closest visible pedestrian reacts, falls and recovers while cover blocks the reaction', () => {
  const [crossing] = townCrossings(createWorld().malibu);
  assert.ok(crossing);
  const first = createPedestrian(crossing, 0), last = createPedestrian(crossing, 1);
  first.x = last.x = 0;
  first.z = 3;
  last.z = 5;
  const impacts = createPedestrianImpact();
  impacts.begin(1);
  impacts.observe(1, last, false, last);
  impacts.observe(0, first, false, first);
  assert.equal(impacts.hit(origin, forward, 2), null);
  assert.equal(impacts.hit(origin, forward, 6)?.index, 0);
  assert.equal(first.down, TOWN.fallSeconds);
  assert.equal(last.down, 0);
  stepPedestrian(first, signalAt(1, 0), 0.05);
  assert.ok(first.z > 3);
  impacts.begin(1.1);
  assert.ok(impacts.observe(0, first, false, first) > 0.9);
  assert.equal(impacts.hit(origin, forward, 6), null);
  stepPedestrian(first, signalAt(3, 0), TOWN.fallSeconds);
  assert.equal(first.down, 0);
  impacts.begin(4);
  assert.equal(impacts.observe(0, first, false, first), 0);
});

test('coastal visitors react individually even when the same pose buffer is reused', () => {
  const pose = { x: 0, y: 0, z: 5, stride: 0, yaw: 0, walking: false, waiting: true };
  const impacts = createPedestrianImpact();
  impacts.begin(1);
  impacts.observe(7, pose, true);
  pose.x = 3;
  impacts.observe(8, pose, true);
  assert.equal(impacts.hit(origin, forward, 6)?.index, 7);
  impacts.begin(1.12);
  assert.equal(impacts.observe(8, pose, true), 0);
  assert.ok(impacts.observe(7, pose, true) > 0);
});
