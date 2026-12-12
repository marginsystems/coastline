import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inLoadingLane } from '../../../sim/world/building-facade.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { softFootprint } from './setback-planting.ts';
import { canyonBeds } from './canyon-beds.ts';

test('Latigo shrubs are stable in either travel direction and stay off roads and structures', () => {
  const world = buildWorld(MALIBU);
  const beds = canyonBeds(world);
  const reverse = canyonBeds(world).reverse().map(b => b.plants()).reverse();
  assert.equal(beds.length, reverse.length);
  let near = 0, far = 0;
  for (const [index, bed] of beds.entries()) {
    const forward = bed.plants();
    assert.notEqual(forward, reverse[index]);
    assert.deepEqual(forward, reverse[index]);
    for (const { matrix, radius } of forward) {
      const x = matrix.elements[12], z = matrix.elements[14];
      assert.ok(Math.hypot(x - bed.x, z - bed.z) <= bed.radius);
      if (Math.hypot(x + 475, z + 149) < 100) near++;
      if (x < -900) far++;
      assert.equal(inLoadingLane(world.loadingLanes, { x, z }, radius), false);
      assert.ok(softFootprint(world, x, z, radius));
      for (const b of world.blocks) assert.ok(x + radius < b.minX || x - radius > b.maxX ||
        z + radius < b.minZ || z - radius > b.maxZ);
    }
  }
  assert.ok(near > 15 && far > 15, JSON.stringify({ near, far }));
});
