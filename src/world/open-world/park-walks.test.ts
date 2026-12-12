import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { PARK_PATH } from '../../../sim/world/park-paths.ts';
import { buildWorld, pushOutOfBlocks } from '../../../sim/world/world.ts';
import { clearGrass } from './grass-verge.ts';
import { grassMaskAt } from './lush-grass.ts';
import { trailGeometry } from './park-walks.ts';

test('both park paths clear the street fence, lamp bases, tree trunks, ramp, store and grass at every row', () => {
  const world = buildWorld(MALIBU);
  assert.equal(world.trails.length, MALIBU.parks.length);
  for (const path of world.trails) {
    const geo = trailGeometry(path);
    const pos = geo.getAttribute('position'), normal = geo.getAttribute('normal');
    for (let i = 0; i < pos.count; i++) {
      assert.ok(normal.getY(i) > 0.55);
      assert.ok(pos.getY(i) < 0);
      const z = pos.getZ(i);
      const x = path.at(z - path.z);
      if (Math.abs(pos.getX(i) - x) > 0.21) continue;
      assert.equal(pushOutOfBlocks(world, x, z, PARK_PATH.halfWidth, 0, 1.8), null, [x, z].join(','));
      assert.ok(!world.ramps.some(r => Math.abs(r.x - x) < r.width && Math.abs(r.z - z) < r.length));
      assert.ok(!world.grocery || x > world.grocery.site.maxX || x < world.grocery.site.minX || z < world.grocery.site.minZ);
      assert.equal(clearGrass(world, x, z), false);
      assert.equal(grassMaskAt(world, x, z).density, 0);
    }
    geo.dispose();
  }
});
