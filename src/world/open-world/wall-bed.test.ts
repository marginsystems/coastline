import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inLoadingLane } from '../../../sim/world/building-facade.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { softFootprint } from './setback-planting.ts';
import { wallBed } from './wall-bed.ts';

test('plantings follow clear wall returns without growing through buildings or into paths', () => {
  const world = buildWorld(MALIBU);
  const crowns = world.blocks.flatMap(block => wallBed(world, block));
  assert.deepEqual(crowns, world.blocks.flatMap(block => wallBed(world, block)));
  assert.ok(crowns.length > 100);
  const districts = new Set<string>();
  let opening = 0;
  for (const { matrix, radius } of crowns) {
    const x = matrix.elements[12], z = matrix.elements[14];
    if (x > 12 && x < 50 && z > 175 && z < 230) opening++;
    districts.add([Math.sign(x), Math.sign(z)].join('/'));
    assert.equal(inLoadingLane(world.loadingLanes, { x, z }, radius), false);
    assert.ok(softFootprint(world, x, z, radius));
    for (const b of world.blocks) assert.ok(x + radius < b.minX || x - radius > b.maxX ||
      z + radius < b.minZ || z - radius > b.maxZ);
  }
  assert.equal(districts.size, 4);
  assert.ok(opening >= 3, String(opening));
});
