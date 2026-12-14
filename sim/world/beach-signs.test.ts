import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createCar } from '../car.ts';
import { createRapierPhysics } from '../physics.ts';
import { createWorld } from '../world.ts';
import { BEACH_SIGNS, SIGN_FALL, beachSignBoxes } from './beach-signs.ts';
import { collideCar } from './drive.ts';
import { LOOSE_PROPS } from './loose-props.ts';
import { VEHICLES } from './vehicle-contact.ts';
import { pushOutOfBlocks, stepBreakableProps } from './world.ts';

test('Zuma Beach signs hold a touch and their shaft and panels stay solid as they fall', async () => {
  await RAPIER.init();
  const gameWorld = createWorld();
  const world = gameWorld.malibu;
  const body = { ...VEHICLES.coupe, yaw: 0 };
  const reach = Math.hypot(body.halfWidth, body.halfLength);
  const stand = world.scenery.beachSigns.find((sign) =>
    pushOutOfBlocks(world, sign.x, sign.z - 2, reach, 0, body.height, body)?.sign === sign
    && !world.scenery.beachSigns.some((neighbour) => neighbour !== sign && Math.hypot(neighbour.x - sign.x, neighbour.z - sign.z) < SIGN_FALL.reach));
  assert.ok(stand);
  assert.deepEqual([...new Set(world.scenery.beachSigns.map((sign) => sign.variant))].sort(), BEACH_SIGNS.variants);
  const [, panel] = beachSignBoxes(stand);
  assert.ok(panel);
  const { centre, forward, right } = panel;
  const nearPanelEdge = {
    x: centre.x + right.x * 0.22 - forward.x * 0.5,
    y: centre.y + right.y * 0.22 - forward.y * 0.5,
    z: centre.z + right.z * 0.22 - forward.z * 0.5,
  };
  assert.ok(gameWorld.shotRayDist(nearPanelEdge, forward, 1) < 1);
  assert.equal(gameWorld.shotRayDist({ ...nearPanelEdge, y: stand.y + 0.8 }, forward, 1), 1);

  const car = createCar(world.loopTrack);
  const physics = createRapierPhysics(RAPIER, world);
  try {
    physics.sync(stand.x, gameWorld.groundAt(stand.x, stand.z - 1), stand.z - 1, 1.78);
    assert.ok(physics.move(0, 0, 2).z < 1);
    assert.ok(physics.ray(nearPanelEdge, forward, 1));
    Object.assign(car, { x: stand.x, z: stand.z - 2, yaw: 0, vx: 0, vz: LOOSE_PROPS.nudgeSpeed * 0.8 });
    collideCar(car, world, 0);
    assert.ok(car.wallContact && car.vz <= 0 && car.z < stand.z - 2);
    assert.equal(world.signFalls.size, 0);

    const impactSpeed = SIGN_FALL.breakSpeed + 3;
    Object.assign(car, { x: stand.x, z: stand.z - 2, yaw: 0, vx: 0, vz: impactSpeed });
    collideCar(car, world, 0);
    const fall = world.signFalls.get(stand);
    assert.ok(fall);
    assert.equal(fall.z, 1);
    assert.ok(car.vz > 0 && car.vz < impactSpeed && car.z < stand.z - 2);

    stepBreakableProps(world, SIGN_FALL.seconds);
    const [shaft] = beachSignBoxes(stand, fall);
    assert.ok(shaft);
    assert.ok(shaft.centre.z > stand.z + 1);
    assert.equal(physics.ray(nearPanelEdge, forward, 1), null);
    const across = { x: 1, y: 0, z: 0 };
    const atShaft = { ...shaft.centre, x: shaft.centre.x - 0.5 };
    assert.ok(physics.ray(atShaft, across, 1));
    assert.ok(gameWorld.shotRayDist(atShaft, across, 1) < 1);

    const diagonal = { x: Math.SQRT1_2, z: Math.SQRT1_2, elapsed: SIGN_FALL.seconds };
    world.signFalls.set(stand, diagonal);
    const [tippedShaft] = beachSignBoxes(stand, diagonal);
    assert.ok(tippedShaft);
    const nearBaseX = tippedShaft.centre.x - diagonal.x * 0.86;
    const nearBaseZ = tippedShaft.centre.z - diagonal.z * 0.86;
    assert.ok(pushOutOfBlocks(world, nearBaseX, nearBaseZ, 0.15, stand.y, 1.78));
    assert.equal(pushOutOfBlocks(world, nearBaseX + 0.32, nearBaseZ - 0.32, 0.15, stand.y, 1.78), null);
  } finally {
    physics.dispose();
  }
});
