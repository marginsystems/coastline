import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inLoadingLane } from '../../../sim/world/building-facade.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { onAnyRoad } from '../../../sim/world/roads.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { softFootprint } from './setback-planting.ts';
import { canyonBeds, inlandBeds, northBeds } from './canyon-beds.ts';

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

test('the coastal shrub belts stay inland, with a break for the town and pier', () => {
  const world = buildWorld(MALIBU);
  const plants = inlandBeds(world).flatMap(b => b.plants());
  assert.deepEqual(plants, inlandBeds(world).flatMap(b => b.plants()));
  let west = 0, east = 0;
  for (const { matrix, radius } of plants) {
    const x = matrix.elements[12], z = matrix.elements[14];
    assert.ok(x < -460 || x > 720, String(x));
    assert.ok(z < 550 && z > 395, String(z));
    assert.ok(softFootprint(world, x, z, radius));
    assert.equal(inLoadingLane(world.loadingLanes, { x, z }, radius), false);
    if (Math.hypot(x + 1202, z - 551) < 100) west++;
    if (Math.hypot(x - 941, z - 553) < 100) east++;
  }
  assert.ok(west >= 30 && east >= 30, JSON.stringify({ west, east }));
});

test('shrubs cover the land behind the last street and stay off the road', () => {
  const world = buildWorld(MALIBU), beds = northBeds(world);
  assert.ok(beds.length > 150, String(beds.length));
  for (const bed of beds) {
    assert.ok(bed.z < -600, `${bed.x}, ${bed.z}`);
    for (const { matrix } of bed.plants()) assert.ok(!onAnyRoad(world.index, matrix.elements[12], matrix.elements[14], 0));
  }
});
