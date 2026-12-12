import assert from 'node:assert/strict';
import { test } from 'node:test';
import { malibuGroundAt } from '../../../sim/world.ts';
import { FACADE } from '../../../sim/world/building-facade.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld, pushOutOfBlocks } from '../../../sim/world/world.ts';
import { harborApron, onApron, paveHarbor } from './harbor-paving.ts';
import { grassMaskAt } from './lush-grass.ts';
import { clearGrass } from './grass-verge.ts';
import type { ArchitecturePart } from './town-architecture.ts';

test('the brick shop walk joins the sidewalk and every loading strip clears both grass layers', () => {
  const world = buildWorld(MALIBU);
  const pads = world.blocks.flatMap(b => harborApron(world, b) ?? []);
  const walk = pads.find(p => p.shop);
  assert.ok(walk);
  assert.ok(pads.length > 100);
  const shop = world.blocks.find(b => b.streetBuilding?.model === 'brick-shop');
  assert.ok(shop?.brickEntry);
  const south = walk.z + walk.length / 2;
  const door = shop.brickEntry.solids[0];
  assert.ok(door);
  assert.ok(walk.z - walk.length / 2 < door.maxZ + 0.2);
  assert.ok(pushOutOfBlocks(world, walk.x, door.maxZ + 0.29, 0.38, 0.19, 1.78));
  assert.ok(pushOutOfBlocks(world, walk.x + 1.08, shop.maxZ, 0.38, 0.19, 1.78));
  assert.ok(malibuGroundAt(world, walk.x, south) > 0.1);
  for (let z = door.maxZ + 0.4; z < south; z += 0.14) {
    assert.ok(onApron(walk, walk.x, z));
    assert.equal(pushOutOfBlocks(world, walk.x, z, 0.38, 0.19, 1.78), null);
  }
  for (const pad of pads) {
    const slabs: ArchitecturePart[] = [], paint: ArchitecturePart[] = [];
    paveHarbor(pad, slabs, paint);
    assert.ok(slabs.length);
    for (const p of [...slabs, ...paint]) {
      assert.ok(p.size.every(n => n > 0));
      assert.ok(onApron(pad, p.x, p.z));
      assert.equal(clearGrass(world, p.x, p.z), false);
      assert.equal(grassMaskAt(world, p.x, p.z).density, 0);
    }
  }
});

test('warehouse approaches stay open from the edge of the loading platform through the roadside fence', () => {
  const world = buildWorld(MALIBU);
  assert.ok(world.loadingLanes.length > 500);
  for (const lane of world.loadingLanes) {
    const reach = FACADE.dock.approach / 2;
    for (let d = FACADE.dock.padDepth + 1.2 - reach; d <= reach - 1.1; d += 0.5) {
      const at = pushOutOfBlocks(world, lane.x + lane.nx * d, lane.z + lane.nz * d, 1.1, 0.1, 1.8);
      assert.equal(at, null, JSON.stringify(lane));
    }
  }
});
