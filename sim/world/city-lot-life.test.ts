import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LOT_LIFE, planLotLife } from './city-lot-life.ts';
import { cityLotPaved } from './city-lots.ts';
import { insideRect } from './grocery.ts';
import { MALIBU } from './malibu.ts';
import { obbOverlap } from './vehicle-contact.ts';
import { onAnyRoad } from './roads.ts';
import { TOWN } from './town.ts';
import { buildWorld, pushOutOfBlocks } from './world.ts';

const world = buildWorld(MALIBU), life = world.scenery.lotLife;

test('lots fill unevenly, from nearly empty to busy', () => {
  const shares = world.cityLots.map((lot) => life.cars.filter(({ prop }) => insideRect(lot.bounds, prop.x, prop.z)).length / lot.stalls.length);
  assert.ok(Math.min(...shares) < 0.2 && Math.max(...shares) > 0.4, shares.map((share) => share.toFixed(2)).join(' '));
  assert.ok(life.cars.length > 600 && life.cars.length < 1400, `${life.cars.length} cars`);
  assert.equal(new Set(life.cars.map(({ model }) => model)).size, 2);
});

test('every parked car stays inside its own stall and clear of its neighbours', () => {
  const stalls = world.cityLots.flatMap((lot) => lot.stalls);
  for (const [i, { prop }] of life.cars.entries()) {
    assert.ok(stalls.some((stall) => Math.hypot(stall.x - prop.x, stall.z - prop.z) < 0.3));
    for (const { prop: other } of life.cars.slice(i + 1)) {
      if (Math.hypot(other.x - prop.x, other.z - prop.z) > 6) continue;
      assert.ok(!obbOverlap(prop.x, prop.z, prop.yaw, prop.halfWidth, prop.halfLength, other.x, other.z, other.yaw, other.halfWidth, other.halfLength));
    }
  }
});

test('trees, lamps and benches leave the paving, streets and walls clear', () => {
  assert.ok(life.trees.length > 500 && life.lamps.length > 100 && life.benches.length > 80);
  for (const { x, z } of [...life.trees, ...life.lamps, ...life.benches]) {
    const bedded = world.cityLots.some((lot) => lot.beds.some((bed) => insideRect(bed, x, z)));
    assert.ok(bedded || !cityLotPaved(world.cityLots, x, z), `${x.toFixed(1)}, ${z.toFixed(1)}`);
    assert.equal(onAnyRoad(world.index, x, z, TOWN.sidewalkWidth), null);
    assert.ok(!world.blocks.some((block) => insideRect(block, x, z)));
  }
  for (const { x, z, canopyRadius = 0 } of life.trees) {
    for (const block of world.blocks) {
      const gap = Math.hypot(Math.max(block.minX - x, 0, x - block.maxX), Math.max(block.minZ - z, 0, z - block.maxZ));
      assert.ok(gap >= canopyRadius + LOT_LIFE.tree.wall - 1e-6, `crown in a wall at ${x.toFixed(1)}, ${z.toFixed(1)}`);
    }
  }
});

test('the same city always gets the same cars', () => {
  const planted = world.scenery.trees.filter((tree) => !life.trees.includes(tree));
  assert.equal(planLotLife(world, TOWN.sidewalkWidth, planted).cars.length, life.cars.length);
  assert.deepEqual(planLotLife(world, TOWN.sidewalkWidth, planted).cars, life.cars);
});

test('parked cars, lamps and benches stop a walker, and the lanes between them stay open', () => {
  for (const { x, y, z } of [...life.cars.map(({ prop }) => prop), ...life.lamps, ...life.benches]) assert.ok(pushOutOfBlocks(world, x, z, 0.18, y, 1.78));
  for (const lot of world.cityLots) {
    for (const module of lot.modules) {
      for (let along = module.from; along <= module.from + module.count * 2.7; along += 2) {
        const [x, z] = lot.axis === 'z' ? [module.aisle, along] : [along, module.aisle];
        assert.equal(pushOutOfBlocks(world, x, z, 2.2, 0, 1.78), null, `${x.toFixed(1)}, ${z.toFixed(1)}`);
      }
    }
  }
});

test('nearly every stall has a light close enough to reach it at night', () => {
  for (const lot of world.cityLots) {
    const dark = lot.stalls.filter((stall) => !life.lamps.some((lamp) => Math.hypot(lamp.x - stall.x, lamp.z - stall.z) < 14.5));
    assert.ok(dark.length <= lot.stalls.length * 0.12, `${dark.length} of ${lot.stalls.length} stalls are dark at ${lot.site.minX.toFixed(0)}, ${lot.site.minZ.toFixed(0)}`);
  }
});

test('every drive into a lot has its own lamp beside it, off the asphalt', () => {
  for (const { entries, axis, modules } of world.cityLots) {
    assert.ok(modules.length > 0);
    for (const { x, z, halfWidth } of entries) {
      const beside = life.lamps.filter((lamp) => Math.hypot(lamp.x - x, lamp.z - z) < 11 && Math.abs(axis === 'z' ? lamp.x - x : lamp.z - z) < halfWidth + 1.5);
      assert.ok(beside.length > 0, `${x.toFixed(1)}, ${z.toFixed(1)}`);
      for (const lamp of beside) assert.ok(Math.abs(axis === 'z' ? lamp.x - x : lamp.z - z) > halfWidth + lamp.halfWidth);
    }
  }
});
