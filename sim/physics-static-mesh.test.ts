import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { COLLISION_MASKS } from './physics-groups.ts';
import { createStaticMeshBatch } from './physics-static-mesh.ts';

test('StaticMeshBatch chunks boxes, ramps, and cylinders into outward-facing static trimeshes', async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  try {
    const batch = createStaticMeshBatch();
    batch.addAabb(2, 0, 2, 6, 3, 6);
    batch.addObb(15, 0.5, 10, 1, 0.5, 2, Math.PI * 0.25);
    batch.addCylinder(25, 0, 4, 15, 0.6, 12);
    batch.addRamp(10, 25, 0, 4, 8, 2, 0);
    batch.addAabb(250, 0, 250, 254, 3, 254);

    const chunkCount = batch.build(RAPIER, world, COLLISION_MASKS.WORLD);
    assert.equal(chunkCount, 2, 'nearby primitives merge into one 120m chunk while distant primitive gets a second chunk');
    world.step();

    const topHit = world.castRayAndGetNormal(new RAPIER.Ray({ x: 4, y: 6, z: 4 }, { x: 0, y: -1, z: 0 }), 10, true);
    assert.ok(topHit && Math.abs((6 - topHit.timeOfImpact) - 3) < 0.01 && topHit.normal.y > 0.99, 'AABB top face hit with +Y normal');

    const sideHit = world.castRayAndGetNormal(new RAPIER.Ray({ x: 9, y: 1.5, z: 4 }, { x: -1, y: 0, z: 0 }), 10, true);
    assert.ok(sideHit && Math.abs((9 - sideHit.timeOfImpact) - 6) < 0.01 && sideHit.normal.x > 0.99, 'AABB +X face hit with +X normal');

    const cylHit = world.castRayAndGetNormal(new RAPIER.Ray({ x: 25, y: 6, z: 15 }, { x: 0, y: -1, z: 0 }), 10, true);
    assert.ok(cylHit && Math.abs((6 - cylHit.timeOfImpact) - 4) < 0.01 && cylHit.normal.y > 0.99, 'cylinder top cap hit cleanly at center');

    const rampHit = world.castRayAndGetNormal(new RAPIER.Ray({ x: 10, y: 6, z: 25 }, { x: 0, y: -1, z: 0 }), 10, true);
    assert.ok(rampHit && Math.abs((6 - rampHit.timeOfImpact) - 1) < 0.02 && rampHit.normal.y > 0.8, 'ramp midpoint hit at y=1');
  } finally {
    world.free();
  }
});
