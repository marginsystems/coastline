import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from './malibu.ts';
import { junctionStops } from './traffic-junction.ts';
import { buildWorld } from './world.ts';

test('crossing traffic yields in a stable order until the occupied junction clears', () => {
  const world = buildWorld(MALIBU);
  const east = { id: 1, speed: 0, phase: 'driving-home', inVehicle: true, wrecked: false, x: 189, z: 322.35, yaw: Math.PI / 2 } as const;
  const south = { ...east, id: 2, x: 197.65, z: 309, yaw: 0 };
  for (const cars of [[east, south], [south, east]]) {
    assert.deepEqual([...junctionStops(world, cars)], [2]);
  }
  assert.equal(junctionStops(world, [{ ...east, x: 205 }, south]).has(2), true);
  assert.equal(junctionStops(world, [{ ...east, x: 212 }, south]).size, 0);
  assert.equal(junctionStops(world, [{ ...east, phase: 'parking-at-work' }, south]).size, 0);
});
