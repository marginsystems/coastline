import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { buildParkedCars, PARKED_CARS } from './residence-cars.ts';

test('parked cars wait for their model without drawing anything', () => {
  const cars = buildParkedCars(buildWorld(MALIBU).houseLots);
  cars.update(1100, -200);
  assert.equal(cars.group.children.length, 0);
  assert.ok(PARKED_CARS.reach > PARKED_CARS.refreshMetres * 4);
});
