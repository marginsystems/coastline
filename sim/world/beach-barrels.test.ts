import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createCar } from '../car.ts';
import { createRapierPhysics } from '../physics.ts';
import { BARREL_FALL, fallenBarrelPose } from './beach-barrels.ts';
import { collideCar } from './drive.ts';
import { LOOSE_PROPS } from './loose-props.ts';
import { MALIBU } from './malibu.ts';
import { VEHICLES } from './vehicle-contact.ts';
import { buildWorld, pushOutOfBlocks, stepBreakableProps } from './world.ts';

test('upright beach barrels hold a touch and keep their Rapier shape as they tip', async () => {
  await RAPIER.init();
  const world = buildWorld(MALIBU);
  const body = { ...VEHICLES.coupe, yaw: 0 };
  const reach = Math.hypot(body.halfWidth, body.halfLength);
  const barrel = world.scenery.beachBarrels.find((prop) =>
    pushOutOfBlocks(world, prop.x, prop.z - 2, reach, prop.y, body.height, body)?.barrel === prop
    && !world.scenery.beachBarrels.some((other) => other !== prop && Math.hypot(prop.x - other.x, prop.z - other.z) < 3));
  assert.ok(barrel);
  const car = createCar(world.loopTrack);
  const aim = { x: 1, y: 0, z: 0 };
  const upright = { x: barrel.x - 0.6, y: barrel.y + barrel.height * 0.85, z: barrel.z };
  const physics = createRapierPhysics(RAPIER, world);
  try {
    Object.assign(car, { x: barrel.x, z: barrel.z - 2, yaw: 0, vx: 0, vz: LOOSE_PROPS.nudgeSpeed * 0.8 });
    collideCar(car, world, barrel.y);
    assert.ok(car.wallContact && car.vz <= 0);
    assert.equal(world.barrelFalls.size, 0);
    assert.ok(physics.ray(upright, aim, 1));

    const impactSpeed = BARREL_FALL.breakSpeed + 3;
    Object.assign(car, { x: barrel.x, z: barrel.z - 2, yaw: 0, vx: 0, vz: impactSpeed });
    collideCar(car, world, barrel.y);
    const fall = world.barrelFalls.get(barrel);
    assert.ok(fall);
    assert.equal(fall.z, 1);
    assert.ok(car.vz > 0 && car.vz < impactSpeed);
    stepBreakableProps(world, BARREL_FALL.seconds);

    assert.equal(physics.ray(upright, aim, 1), null);
    const { centre } = fallenBarrelPose(barrel, fall);
    assert.ok(physics.ray({ ...centre, x: centre.x - 0.6 }, aim, 1));
    assert.ok(pushOutOfBlocks(world, centre.x, centre.z, 0.35, barrel.y, 1.78));
  } finally {
    physics.dispose();
  }
});
