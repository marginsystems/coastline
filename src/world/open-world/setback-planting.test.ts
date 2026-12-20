import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { inRampApproach } from '../../../sim/world/town-planting.ts';
import { clearGrass } from './grass-verge.ts';
import { flowerPatch } from './roadside-blooms.ts';
import { coastalCrown, setbackBed } from './setback-planting.ts';
import { setbackFoliage } from './setback-foliage.ts';

test('setback foliage clears the full aloe band, paved routes and roads across town', () => {
  const world = buildWorld(MALIBU);
  const panels = world.scenery.sidewalk.street.fencePosts;
  const crowns = panels.flatMap(rail => setbackBed(world, rail));
  const flowers = panels.map(rail => ({ rail, plants: flowerPatch(world, rail) }));
  assert.ok(crowns.length > 300);
  assert.equal(new Set(crowns.map(c => c.kind)).size, 4);
  for (const { matrix, radius } of crowns) {
    const x = matrix.elements[12], z = matrix.elements[14];
    assert.equal(clearGrass(world, x, z), true);
    assert.equal(inRampApproach(world, x, z), false);
    for (const { rail, plants } of flowers) {
      if (Math.abs(rail.x - x) + Math.abs(rail.z - z) > rail.span + 13) continue;
      for (const p of plants) {
        assert.ok(Math.hypot(x - p.elements[12], z - p.elements[14]) >= radius + 0.79);
      }
    }
  }
  const geometry = coastalCrown();
  const pos = geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    assert.ok(Math.hypot(pos.getX(i), pos.getZ(i)) + pos.getY(i) ** 2 * 0.08 < 1.03);
  }
  geometry.dispose();
});

test('setbacks use a single wind batch that takes shadows without casting them and streams back intact', () => {
  const world = buildWorld(MALIBU);
  const beds = setbackFoliage(world);
  beds.update(-2.7, 220, 1, 0);
  const n = beds.mesh.count;
  assert.ok(n > 0 && n < beds.mesh.instanceMatrix.count);
  const before = beds.mesh.instanceMatrix.array.slice(0, 16 * n);
  assert.ok(beds.mesh.receiveShadow && !beds.mesh.castShadow);
  beds.update(-2.7, 220, 0, 1);
  assert.equal(beds.mesh.visible, false);
  beds.update(-4000, -4000, 1, 2);
  assert.equal(beds.mesh.count, 0);
  beds.update(-2.7, 220, 1, 3);
  assert.equal(beds.mesh.count, n);
  assert.deepEqual(beds.mesh.instanceMatrix.array.slice(0, 16 * n), before);
  beds.dispose();
});
