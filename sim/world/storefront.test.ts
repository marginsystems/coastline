import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createRapierPhysics } from '../physics.ts';
import { createWorld } from '../world.ts';

test('storefront counters stop feet and shots while the broken entrance aisle stays clear', async () => {
  await RAPIER.init();
  const world = createWorld();
  const physics = createRapierPhysics(RAPIER, world.malibu);
  try {
    assert.equal(world.malibu.storefronts.size, 2);
    for (const storefront of world.malibu.storefronts.values()) {
      const { x, z, nx, nz } = storefront;
      const counter = storefront.fixtures.wood[0];
      assert.ok(counter);
      const at = (u: number, v: number, y: number) => ({ x: x + nz * u + nx * v, y, z: z - nx * u + nz * v });
      const middle = at(0, counter.z, counter.y);
      const inside = at(counter.x, counter.z, 0);
      const towardCounter = { x: -nz, y: 0, z: nx };
      const expectedRay = -counter.x - counter.size[0] / 2;
      for (const phys of [null, physics]) {
        world.phys = phys;
        assert.ok(Math.abs(world.shotRayDist(middle, towardCounter, 3) - expectedRay) < 0.005);
      }
      assert.ok(world.blockedAt(inside.x, inside.y, inside.z, 1.8));
      assert.ok(world.pushCircleOut(inside.x, inside.z, 0.25, 0, 1.8));
      physics.sync(middle.x, 0, middle.z, 1.8);
      const toward = physics.move(-nz * 2.9, -0.04, nx * 2.9);
      const moved = Math.hypot(toward.x, toward.z);
      assert.ok(moved > expectedRay - 0.55 && moved < expectedRay);

      storefront.impact = { u: 0, inwardSpeed: 6, lateralSpeed: 0 };
      const entry = at(0, 0.9, 0);
      physics.sync(entry.x, entry.y, entry.z, 1.8);
      const along = physics.move(-nx * 6.4, -0.03, -nz * 6.4);
      assert.ok(Math.hypot(along.x, along.z) > 6.3);
    }
  } finally {
    physics.dispose();
  }
});
