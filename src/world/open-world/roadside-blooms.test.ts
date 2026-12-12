import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { inRampApproach } from '../../../sim/world/town-planting.ts';
import { clearGrass } from './grass-verge.ts';
import { coastalRosette, flowerPatch, roadsideBlooms } from './roadside-blooms.ts';

test('new foliage stays inside its soft-ground footprint', () => {
  const plant = coastalRosette();
  const p = plant.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    assert.ok(Math.hypot(p.getX(i), p.getZ(i)) * 1.08 < 0.75);
    assert.ok(p.getY(i) >= 0);
  }
  plant.dispose();
  const world = buildWorld(MALIBU);
  const blooms = roadsideBlooms(world);
  blooms.update(-2.7, 220, 1, 0);
  const count = blooms.mesh.count;
  assert.ok(count > 30 && count < blooms.mesh.instanceMatrix.count);
  blooms.update(1500, 2000, 1, 7);
  assert.equal(blooms.mesh.count, 0);
  blooms.update(-2.7, 220, 1, 10);
  assert.equal(blooms.mesh.count, count);
  blooms.dispose();
  let plants = 0;
  for (const panel of world.scenery.sidewalk.street.fencePosts) {
    for (const matrix of flowerPatch(world, panel)) {
      const x = matrix.elements[12], z = matrix.elements[14];
      assert.equal(clearGrass(world, x, z), true);
      assert.equal(inRampApproach(world, x, z), false);
      assert.ok(Math.abs((x - panel.x) * Math.cos(panel.yaw) - (z - panel.z) * Math.sin(panel.yaw)) > 0.90);
      plants++;
    }
  }
  assert.ok(plants > 400);
});
