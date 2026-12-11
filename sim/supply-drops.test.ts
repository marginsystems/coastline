import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addSupplyChest, createLootState } from './loot.ts';
import { createRng } from './rng.ts';
import {
  createSupplyDropState,
  findActiveSupplyDropTarget,
  isClearDropSpot,
  MALIBU_DROP_SITES,
  pickClearDropSpot,
  stepSupplyDrops,
  SUPPLY_DROP,
  type DropWorldQuery,
} from './supply-drops.ts';
import { createWorld } from './world.ts';

test('all Malibu supply drop anchors and 100 seeded picks land on clear, dry ground', () => {
  const world = createWorld();
  for (const [x, z] of MALIBU_DROP_SITES) {
    assert.equal(
      isClearDropSpot(world, x, z),
      true,
      `Malibu drop anchor (${x}, ${z}) must be clear of buildings and deep water`,
    );
  }
  const rng = createRng(1337);
  for (let i = 0; i < 100; i++) {
    const [x, z] = pickClearDropSpot(world, rng);
    assert.equal(
      isClearDropSpot(world, x, z),
      true,
      `seeded drop #${i} at (${x.toFixed(1)}, ${z.toFixed(1)}) must avoid buildings and deep water`,
    );
  }
});

test('pickClearDropSpot skips water and blocked candidates to select an open landing spot', () => {
  const safeSite = MALIBU_DROP_SITES[MALIBU_DROP_SITES.length - 1] ?? [-200, 20];
  const mockWorld: DropWorldQuery = {
    groundAt: () => 0,
    isDeepWater: (x, z) => Math.hypot(x - safeSite[0], z - safeSite[1]) > 1.5,
    blockedAt: () => null,
    pushCircleOut: () => null,
  };
  const [x, z] = pickClearDropSpot(mockWorld, createRng(9));
  assert.equal(x, safeSite[0]);
  assert.equal(z, safeSite[1]);
});

test('findActiveSupplyDropTarget tracks falling drops, persists landed drop chests, and expires cleanly', () => {
  const world = createWorld();
  const drops = createSupplyDropState();
  const rng = createRng(42);
  const loot = createLootState([], [{ x: 10, y: 0, z: 10, yaw: 0 }], createRng(7));
  assert.equal(loot.chests[0]?.special, true);
  assert.equal(findActiveSupplyDropTarget(drops, loot.chests, 10, 10), null, 'static map rare chest must not hijack supply drop tracker');

  const launch = stepSupplyDrops(drops, world, rng, SUPPLY_DROP.firstDropSeconds + 0.1, true);
  assert.ok(launch.launched);
  const falling = findActiveSupplyDropTarget(drops, loot.chests, 0, 0);
  assert.equal(falling?.stage, 'falling');
  assert.equal(falling?.x, launch.launched.x);

  const fallSeconds = SUPPLY_DROP.fallFromMetres / SUPPLY_DROP.fallSpeed + 1;
  const touchdown = stepSupplyDrops(drops, world, rng, fallSeconds, false);
  assert.equal(touchdown.landed.length, 1);
  const landedDrop = touchdown.landed[0];
  assert.ok(landedDrop);
  const chest = addSupplyChest(loot, landedDrop.x, landedDrop.groundY, landedDrop.z, landedDrop.yaw);
  assert.equal(chest.fromSupplyDrop, true);

  const farX = landedDrop.x + SUPPLY_DROP.landedBeaconNearMetres + 120;
  const farZ = landedDrop.z;
  const trackedFar = findActiveSupplyDropTarget(drops, loot.chests, farX, farZ);
  assert.equal(trackedFar?.stage, 'landed');
  assert.equal(trackedFar?.x, chest.x);

  stepSupplyDrops(drops, world, rng, SUPPLY_DROP.landedBeaconSeconds + 1, false);
  assert.equal(findActiveSupplyDropTarget(drops, loot.chests, farX, farZ), null, 'expired landed beacon far away returns objective to bounty');

  const trackedNear = findActiveSupplyDropTarget(drops, loot.chests, landedDrop.x + 60, landedDrop.z);
  assert.equal(trackedNear?.stage, 'landed', 'approaching an unopened supply chest re-acquires the objective');

  chest.opened = true;
  assert.equal(findActiveSupplyDropTarget(drops, loot.chests, landedDrop.x + 10, landedDrop.z), null, 'opening the supply chest clears tracking immediately');
});
