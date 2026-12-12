import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { PARK_PATH } from '../../../sim/world/park-paths.ts';
import { buildWorld, pushOutOfBlocks } from '../../../sim/world/world.ts';
import { clearGrass } from './grass-verge.ts';
import * as THREE from 'three';
import { bakeGrassField, grassMaskAt, LUSH_GRASS } from './lush-grass.ts';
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

test('the interpolated GPU grass mask excludes blades between all the sampled path rows', () => {
  const world = buildWorld(MALIBU);
  const { minX, minZ, spanX, spanZ, width, height, halfData } = bakeGrassField(world);
  const value = (col: number, row: number) => THREE.DataUtils.fromHalfFloat(halfData[4 * (col + row * width) + 3] ?? Infinity);
  for (const trail of world.trails) {
    for (let d = -PARK_PATH.reach; d <= PARK_PATH.reach; d += 0.1) {
      const row = (trail.z + d - minZ) / spanZ * (height - 1), z = Math.floor(row);
      for (const side of [-1, 1]) {
        const col = (trail.at(d) + side * PARK_PATH.halfWidth - minX) / spanX * (width - 1), x = Math.floor(col);
        const at = (r: number) => THREE.MathUtils.lerp(value(x, r), value(x + 1, r), col - x);
        const distance = THREE.MathUtils.lerp(at(z), at(z + 1), row - z);
        assert.ok(Math.abs(distance) < LUSH_GRASS.pathFade[0], [trail.x, d, side, distance].join(' '));
      }
    }
  }
});
