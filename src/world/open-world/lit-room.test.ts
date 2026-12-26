import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GROCERY_STORE } from '../../../sim/world/grocery-store.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { litRoomIn } from './lit-room.ts';

test('the grocery store is lit inside, and neither its roof nor the parking lot is', () => {
  const world = buildWorld(MALIBU), store = world.grocery?.store.footprint;
  assert.ok(store);
  const lit = litRoomIn(world, () => 0), x = (store.minX + store.maxX) / 2, z = (store.minZ + store.maxZ) / 2;
  assert.equal(lit(x, 0.1, z), 1);
  assert.equal(lit(x, GROCERY_STORE.height + 0.05, z), 0);
  assert.equal(lit(store.maxX + 6, 0.1, z), 0);
});

test('a lamp lights people under its roof and nobody out in the open', () => {
  const world = buildWorld(MALIBU), home = [...world.homes.values()][0];
  assert.ok(home);
  const lit = litRoomIn(world, () => 0.6);
  assert.equal(lit(home.x, 0.1, home.z), 0.6);
  assert.equal(lit(home.x, 40, home.z), 0);
});
