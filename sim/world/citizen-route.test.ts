import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alongRoute, aheadOnRoute, CITIZEN_ROUTE, openGround, planRoutes, walkRoute, type RoutePoint } from './citizen-route.ts';
import { MALIBU } from './malibu.ts';
import { buildWorld, pushOutOfBlocks, type World } from './world.ts';

const world = buildWorld(MALIBU);

function plan(on: World, startX: number, startZ: number, endX: number, endZ: number): readonly RoutePoint[] {
  for (let i = 0; i < 400; i++) {
    const route = walkRoute(on, startX, startZ, endX, endZ);
    if (route) return route;
    planRoutes(on);
  }
  assert.fail('the route was never planned');
}

const block = world.blocks.find((b) => b.maxX - b.minX > 30 && b.maxZ - b.minZ > 30 && [b.minX - 3, b.maxX + 3].every((x) => pushOutOfBlocks(world, x, (b.minZ + b.maxZ) / 2, 0.6, 0, 1.8) === null));
assert.ok(block);
const middle = (block.minZ + block.maxZ) / 2;

test('a route across a building goes round it on open ground', () => {
  const route = plan(world, block.minX - 3, middle, block.maxX + 3, middle);
  assert.ok(route.length > 2);
  for (let share = 0; share <= 1; share += 0.01) {
    const { x, z } = alongRoute(route, share);
    assert.equal(pushOutOfBlocks(world, x, z, 0.1, 0, 1.8), null, `${x}, ${z}`);
  }
});

test('a clear walk is a straight line, and planned routes are remembered', () => {
  const clear = plan(world, block.minX - 3, middle, block.minX - 3, middle + 2);
  assert.equal(clear.length, 2);
  assert.equal(walkRoute(world, block.minX - 3, middle, block.minX - 3, middle + 2), clear);
});

test('a long route is planned over several ticks', () => {
  const fresh = buildWorld(MALIBU);
  assert.equal(walkRoute(fresh, block.minX - 3, middle, block.maxX + 3, middle), null);
  assert.equal(planRoutes(fresh, 5), false);
  assert.equal(walkRoute(fresh, block.minX - 3, middle, block.maxX + 3, middle), null);
  assert.ok(plan(fresh, block.minX - 3, middle, block.maxX + 3, middle).length > 2);
});

test('a walker aims a short way ahead along the route, round its corners', () => {
  const route = [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 10 }];
  assert.deepEqual(aheadOnRoute(route, 2, 1), { x: 2 + CITIZEN_ROUTE.lookAheadMetres, z: 0 });
  assert.deepEqual(aheadOnRoute(route, 10, 0), { x: 10, z: CITIZEN_ROUTE.lookAheadMetres });
  assert.deepEqual(aheadOnRoute(route, 10, 9.9), { x: 10, z: 10 });
  assert.deepEqual(alongRoute(route, 0.75), { x: 10, z: 5 });
});

test('a spot inside a building moves to open ground outside, and an outdoor spot stays put', () => {
  const inside = openGround(world, block.minX + 1, middle);
  assert.equal(inside.x > block.minX && inside.x < block.maxX && inside.z > block.minZ && inside.z < block.maxZ, false);
  assert.equal(pushOutOfBlocks(world, inside.x, inside.z, 0.5, 0, 1.8), null);
  assert.deepEqual(openGround(world, block.minX - 3, middle), { x: block.minX - 3, z: middle });
});

test('long detours and boxed-in starts still get a way round instead of a line through walls', () => {
  for (const [startX, startZ, endX, endZ] of [[598.1, 129.4, 386, -122.6], [-45.7, -647.7, -47.6, -494], [-386.4, 45.8, -386.4, 81.2]] as const) {
    const route = plan(world, startX, startZ, endX, endZ);
    assert.ok(route.length > 2, `${startX}, ${startZ}`);
    for (let share = 0; share <= 1; share += 0.002) {
      const { x, z } = alongRoute(route, share);
      assert.equal(pushOutOfBlocks(world, x, z, 0.1, 0, 1.8), null, `${x}, ${z}`);
    }
  }
});
