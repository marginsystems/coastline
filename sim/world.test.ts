import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mulberry32 } from './rng.ts';
import { blockSolidsFor } from './world/building-colliders.ts';
import { interiorRoomFor } from './world/world-doors.ts';
import { createWorld, malibuGroundAt, WORLD_PHYS } from './world.ts';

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

test('a point is blocked by exactly the walls and panes that a test of every building finds', () => {
  const world = createWorld();
  const { malibu } = world;
  const buildings = malibu.blocks.map((block) => ({
    block, parts: [...blockSolidsFor(block, interiorRoomFor(malibu, block), malibu.structures), ...malibu.storefronts.get(block)?.panes ?? []],
  }));
  const random = mulberry32(1206);
  const r = WORLD_PHYS.playerRadius, height = 1.78;
  let blocked = 0, open = 0;
  for (let i = 0; i < 12000; i++) {
    const target = buildings[Math.floor(random() * buildings.length)]?.block;
    assert.ok(target);
    const x = target.minX - 2 + random() * (target.maxX - target.minX + 4), z = target.minZ - 2 + random() * (target.maxZ - target.minZ + 4);
    const y = random() * Math.min(target.height, 8);
    const walls = buildings.flatMap(({ block, parts }) => block.height <= y ? [] : parts.filter((part) =>
      x + r > part.minX && x - r < part.maxX && z + r > part.minZ && z - r < part.maxZ && y < part.maxY && y + height > part.minY));
    const found = world.blockedAt(x, y, z, height);
    if (walls.length > 0) {
      blocked++;
      assert.ok(found && walls.some((wall) => wall.minX === found.minX && wall.maxZ === found.maxZ && wall.minY === found.minY));
    } else {
      open++;
      assert.ok(!found || !buildings.some(({ parts }) => parts.some((part) => part === found)));
    }
  }
  assert.ok(blocked > 1500 && open > 1500, `${blocked} blocked and ${open} open points`);
});
