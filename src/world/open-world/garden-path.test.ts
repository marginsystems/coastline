import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inLoadingLane } from '../../../sim/world/building-facade.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { cityLotPaved } from '../../../sim/world/city-lots.ts';
import { buildWorld, pushOutOfBlocks } from '../../../sim/world/world.ts';
import { gardenTufts } from './garden-border.ts';
import { gardenPath, onGardenPath, pathOffset } from './garden-path.ts';
import { gardenShrubs } from './garden-shrubs.ts';
import { gardenGeometry } from './garden-trail.ts';
import { clearGrass } from './grass-verge.ts';
import { bakeGrassField } from './lush-grass.ts';

const world = buildWorld(MALIBU);

test('the whole garden path including both gates clears rigid scenery, walls, deliveries and turf', () => {
  const field = bakeGrassField(world);
  assert.ok(gardenPath.length > 140);
  const { minX, minZ, spanX, spanZ, width, height, halfData } = field;
  for (const p of gardenPath.steps) {
    const { half } = pathOffset(p.m);
    assert.equal(pushOutOfBlocks(world, p.x, p.z, half + 0.18, 0, 1.8), null);
    assert.equal(inLoadingLane(world.loadingLanes, p, half), false);
    for (const offset of [-half, 0, half]) {
      const x = p.x + p.nx * offset, z = p.z + p.nz * offset;
      assert.ok(onGardenPath(world, x, z));
      assert.equal(clearGrass(world, x, z), false);
      const col = Math.floor((x - minX) * (width - 1) / spanX);
      const row = Math.floor((z - minZ) * (height - 1) / spanZ);
      for (const r of [row, row + 1]) for (const c of [col, col + 1]) {
        assert.equal(halfData[4 * (r * width + c) + 1], 0);
      }
    }
  }
});

test('the planted edges follow the curve without pinching or folding the gravel ribbon', () => {
  const geo = gardenGeometry(), pos = geo.getAttribute('position'), triangles = geo.getIndex();
  assert.ok(triangles);
  for (let i = 0; i < triangles.count; i += 3) {
    const a = triangles.getX(i), b = triangles.getX(i + 1), c = triangles.getX(i + 2);
    const up = (pos.getZ(b) - pos.getZ(a)) * (pos.getX(c) - pos.getX(a))
      - (pos.getX(b) - pos.getX(a)) * (pos.getZ(c) - pos.getZ(a));
    assert.ok(up > 0);
  }
  geo.dispose();
  const shrubs = gardenShrubs(world), grass = gardenTufts(world);
  assert.ok(shrubs.length > 130 && shrubs.length < 260);
  assert.ok(grass.length > 500 && grass.length < 1000);
  assert.equal(new Set(grass.map(p => p.type)).size, 4);
  assert.deepEqual(gardenTufts(world), grass);
  for (const p of [...shrubs, ...grass]) {
    const e = p.matrix.elements;
    const radius = 'radius' in p ? p.radius : Math.hypot(e[0], e[2]) * 0.55;
    for (const { x, z, m } of gardenPath.steps) {
      assert.ok(Math.hypot(x - e[12], z - e[14]) > radius + pathOffset(m).half);
    }
  }
});

test('no parking lot is laid over the garden walk', () => {
  for (const { x, z, m } of gardenPath.steps) assert.ok(!cityLotPaved(world.cityLots, x, z, pathOffset(m).half), `${x.toFixed(1)}, ${z.toFixed(1)}`);
});
