import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createCar } from '../car.ts';
import { createRapierPhysics } from '../physics.ts';
import { collideCar } from './drive.ts';
import { lampFallAngle, LAMP_FALL, stepLampFalls } from './lamp-fall.ts';
import { MALIBU } from './malibu.ts';
import { VEHICLES } from './vehicle-contact.ts';
import { buildWorld, pushOutOfBlocks } from './world.ts';

test('a slow hit stops the coupe, and a hard hit leaves only the fallen shaft and base', async () => {
  await RAPIER.init();
  const world = buildWorld(MALIBU);
  const body = { ...VEHICLES.coupe, yaw: 0 };
  const radius = Math.hypot(body.halfWidth, body.halfLength);
  const lamp = world.lampPosts.find((post) => pushOutOfBlocks(world, post.x, post.z - 2, radius, 0, body.height, body)?.lamp === post);
  assert.ok(lamp);

  const aim = { x: 1, y: 0, z: 0 };
  const upright = { x: lamp.x - 0.5, y: lamp.base + 1, z: lamp.z };
  const physics = createRapierPhysics(RAPIER, world);
  try {
    const car = createCar(world.loopTrack);
    Object.assign(car, { x: lamp.x, z: lamp.z - 2, yaw: 0, vx: 0, vz: LAMP_FALL.breakSpeed - 1 });
    collideCar(car, world, 0);
    assert.ok(car.wallContact && car.vz < 0);
    assert.equal(world.lampFalls.size, 0);
    assert.ok(physics.ray(upright, aim, 1));

    Object.assign(car, { x: lamp.x, z: lamp.z - 2, vx: 0, vz: LAMP_FALL.breakSpeed + 3 });
    collideCar(car, world, 0);
    const fall = world.lampFalls.get(lamp);
    assert.ok(fall);
    assert.equal(fall.z, 1);
    assert.ok(car.vz > 0 && car.vz < LAMP_FALL.breakSpeed + 3);
    assert.equal(pushOutOfBlocks(world, lamp.x, lamp.z, radius, 0, body.height, body)?.lamp, undefined);

    stepLampFalls(world.lampFalls.values(), fall.contactTime / 2);
    assert.ok(lampFallAngle(fall) > 0 && lampFallAngle(fall) < Math.PI / 2);
    stepLampFalls(world.lampFalls.values(), fall.contactTime + LAMP_FALL.settlingSeconds);
    assert.equal(lampFallAngle(fall), Math.PI / 2);
    assert.equal(physics.ray(upright, aim, 1), null);
    const downed = { x: lamp.x - 0.5, y: lamp.base + LAMP_FALL.groundLift, z: lamp.z + 2 };
    assert.ok(physics.ray(downed, aim, 1));

    const rebuilt = createRapierPhysics(RAPIER, world);
    try {
      assert.equal(rebuilt.ray(upright, aim, 1), null);
      assert.ok(rebuilt.ray(downed, aim, 1));
    } finally {
      rebuilt.dispose();
    }
  } finally {
    physics.dispose();
  }
});
