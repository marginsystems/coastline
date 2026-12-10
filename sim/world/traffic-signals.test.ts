import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createCar } from '../car.ts';
import { createRapierPhysics } from '../physics.ts';
import { createWorld } from '../world.ts';
import { collideCar } from './drive.ts';
import { LAMP_FALL } from './lamp-fall.ts';
import { createSignalFall, signalBoxes } from './traffic-signals.ts';
import { VEHICLES } from './vehicle-contact.ts';
import { pushOutOfBlocks, stepBreakableProps } from './world.ts';

test('a Main Street traffic mast stops pedestrians and tips at a hard car impact', async () => {
  await RAPIER.init();
  const game = createWorld();
  const world = game.malibu;
  const masts = world.scenery.signalMasts.get('avenue-0') ?? [];
  const body = { ...VEHICLES.coupe, yaw: 0 };
  const radius = Math.hypot(body.halfWidth, body.halfLength);
  const mast = masts.find((candidate) =>
    pushOutOfBlocks(world, candidate.x, candidate.z - 2.05, radius, 0, body.height, body)?.mast === candidate);
  assert.ok(mast);
  const car = createCar(world.loopTrack);
  const physics = createRapierPhysics(RAPIER, world);
  const close = { x: mast.x, z: mast.z - 2.05, yaw: 0, vx: 0 };
  try {
    const walkZ = mast.z - 1;
    physics.sync(mast.x, game.groundAt(mast.x, walkZ), walkZ, 1.78);
    assert.ok(physics.move(0, 0, 2).z < 0.7);
    Object.assign(car, close, { vz: LAMP_FALL.breakSpeed - 2 });
    collideCar(car, world, 0);
    assert.ok(car.wallContact && car.vz <= 0);
    assert.equal(world.signalFalls.size, 0);

    const impactSpeed = LAMP_FALL.breakSpeed + 4;
    Object.assign(car, close, { vz: impactSpeed });
    collideCar(car, world, 0);
    const fall = world.signalFalls.get(mast);
    assert.ok(fall);
    assert.ok(car.vz < impactSpeed && car.z < close.z);
    stepBreakableProps(world, fall.contactTime + LAMP_FALL.settlingSeconds);

    const [base, fallenPost, , fallenHead] = signalBoxes(mast, fall);
    assert.ok(base && fallenPost && fallenHead);
    assert.equal(base.centre.y, mast.base.y);
    assert.ok(fallenPost.centre.z > mast.z + 1);
    assert.ok(fallenHead.bounds.minY > -0.01);
    const dir = { x: 1, y: 0, z: 0 };
    assert.equal(physics.ray({ x: mast.x - 0.5, y: 2.5, z: mast.z }, dir, 1), null);
    const from = { ...fallenPost.centre, x: fallenPost.centre.x - 0.5 };
    assert.ok(physics.ray(from, dir, 1));
    assert.ok(game.shotRayDist(from, dir, 1) < 1);
    for (const side of [-1, 1]) {
      const turn = createSignalFall(mast, (mast.arm.x - mast.x) * side, (mast.arm.z - mast.z) * side, impactSpeed);
      turn.seconds = turn.contactTime + LAMP_FALL.settlingSeconds;
      const [, , , head] = signalBoxes(mast, turn);
      assert.ok(head && head.bounds.minY >= 0 && head.bounds.maxY < 0.8);
    }
  } finally {
    physics.dispose();
  }
});
