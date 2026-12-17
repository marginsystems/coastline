import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorld, malibuGroundAt } from './world.ts';

test('ground samples retain sub-millimetre ramp differences and stay local to a world', () => {
  const world = createWorld();
  const ramp = world.malibu.ramps[0];
  assert.ok(ramp);
  const { x, z, yaw } = ramp;
  const nextX = x + Math.sin(yaw) * 0.0001;
  const nextZ = z + Math.cos(yaw) * 0.0001;
  const height = malibuGroundAt(world.malibu, x, z);
  const nextHeight = malibuGroundAt(world.malibu, nextX, nextZ);
  assert.notEqual(height, nextHeight);
  const raised = createWorld({ ...world.malibu, ramps: [{ ...ramp, height: ramp.height + 2 }] });
  for (let pass = 0; pass < 3; pass++) {
    assert.equal(world.groundAt(x, z), height);
    assert.equal(world.groundAt(nextX, nextZ), nextHeight);
    assert.equal(raised.groundAt(x, z), height + 1);
  }
});

test('repeated terrain queries never mask a dynamic support appearing or leaving', () => {
  const world = createWorld();
  const x = -2, z = 134;
  const ground = world.groundAt(x, z);
  const support = { minX: x - 1, minZ: z - 1, maxX: x + 1, maxZ: z + 1, minY: ground, maxY: ground + 1 };
  assert.equal(world.groundBelow(x, ground + 1, z), ground);
  world.dynamicColliders = [support];
  assert.equal(world.groundBelow(x, ground + 1, z), support.maxY);
  assert.equal(world.blockedAt(x, ground, z, 1), support);
  world.dynamicColliders = [];
  assert.equal(world.groundBelow(x, ground + 1, z), ground);
});
