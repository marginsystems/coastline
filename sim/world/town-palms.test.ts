import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCar } from '../car.ts';
import { collideCar } from './drive.ts';
import { MALIBU } from './malibu.ts';
import { planShopStreet, shopPavingHeight } from './shopfronts.ts';
import { SIDEWALK } from './street-dimensions.ts';
import { NEIGHBORHOOD, onHousePaving } from './neighborhoods.ts';
import { onAnyRoad } from './roads.ts';
import { curbHeightAt } from './street-edge.ts';
import { obbOverlap, VEHICLES } from './vehicle-contact.ts';
import { buildWorld, groundHeight, pushOutOfBlocks } from './world.ts';

const world = buildWorld(MALIBU);
const grove = world.scenery.sidewalk.palms.filter(p => p.bed);

test('six opening palms keep clear of sidewalks, shop aprons and doors with one rooted contact each', () => {
  assert.equal(grove.length, 6);
  const doors = planShopStreet(world).entries;
  for (const p of grove) {
    assert.ok(p.bed);
    assert.equal(curbHeightAt(world, p.x, p.z), 0);
    assert.equal(shopPavingHeight(world, p.x, p.z), 0);
    assert.ok(p.y < groundHeight(world, p.x, p.z));
    const trees = world.scenery.obstacles.filter(o => o.kind === 'tree' && o.x === p.x && o.z === p.z);
    assert.equal(trees.length, 1);
    const trunk = trees[0];
    assert.ok(trunk?.kind === 'tree');
    assert.equal(trunk.radius, p.scale * SIDEWALK.palmRadius);
    assert.ok(pushOutOfBlocks(world, p.x, p.z - 0.28, 0.28, 0, 1.8));
    assert.equal(pushOutOfBlocks(world, p.bed.x, p.bed.z, 0.28, 0, 1.8), null);
    const flare = p.scale * 0.72;
    for (const { access } of doors) {
      assert.equal(obbOverlap(p.x, p.z, 0, flare, flare, access.x, access.z, access.yaw, access.halfWidth, access.halfLength), null);
    }
  }
});

test('forward and reversing contacts keep the car outside the Main Street trunks on repeated impacts', () => {
  assert.equal(grove.length, 6);
  const car = createCar(world.loopTrack);
  for (const p of grove) {
    for (const speed of [1.2, 29, -8, 12]) {
      const side = Math.sign(speed);
      const distance = VEHICLES.coupe.halfLength + SIDEWALK.palmRadius * p.scale;
      Object.assign(car, { x: p.x, z: p.z - side * (distance - 0.15), yaw: 0, vx: 0, vz: speed, wallContact: false });
      collideCar(car, world, 0);
      assert.ok(car.wallContact && car.vz * side <= 0, 'contact at ' + p.z + ' speed ' + speed);
      assert.ok((p.z - car.z) * side >= distance - 0.001);
    }
  }
});

test('palms line the neighborhood avenues without blocking a drive or the sidewalk', () => {
  const lined = world.scenery.sidewalk.palms.filter(({ x }) => Math.abs(x - 1100) < 12);
  assert.ok(lined.length > 40, `${lined.length} palms`);
  for (const { x, z } of lined) {
    assert.equal(onHousePaving(world.houseLots, x, z), false);
    assert.equal(onAnyRoad(world.index, x, z, NEIGHBORHOOD.sidewalk - 0.6), null);
  }
});
