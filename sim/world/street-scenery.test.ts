import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createCar } from '../car.ts';
import { createRapierPhysics } from '../physics.ts';
import { collideCar } from './drive.ts';
import { MALIBU } from './malibu.ts';
import { obstacleBounds } from './street-scenery.ts';
import { VEHICLES } from './vehicle-contact.ts';
import { buildWorld, pushOutOfBlocks } from './world.ts';

test('rendered trunks, hydrants, planters and bins stop vehicles and intercept rays at their solid height', async () => {
  await RAPIER.init();
  const world = buildWorld(MALIBU);
  const physics = createRapierPhysics(RAPIER, world);
  const kinds = ['tree', 'hydrant', 'planter', 'bin'] as const;
  const body = { ...VEHICLES.coupe, yaw: 0 };
  const radius = Math.hypot(body.halfWidth, body.halfLength);
  try {
    for (const kind of kinds) {
      const obstacle = world.scenery.obstacles.find((candidate, index) => {
        if (candidate.kind !== kind) return false;
        const obstacleCells = new Map(Array.from(world.obstacleCells, ([key, entries]) => [key, entries.filter((i) => i !== index)]));
        return !pushOutOfBlocks({ ...world, obstacleCells }, candidate.x, candidate.z - 2, radius, candidate.y, body.height, body);
      });
      assert.ok(obstacle, `expected a ${kind} with a clear car approach`);

      const car = createCar(world.loopTrack);
      const startZ = obstacle.z - 2;
      Object.assign(car, { x: obstacle.x, z: startZ, yaw: 0, vx: 0, vz: 9 });
      collideCar(car, world, obstacle.y);
      assert.ok(car.wallContact && car.z < startZ && car.vz <= 0, `${kind} should stop a head-on impact`);

      const origin = { x: obstacle.x, y: obstacle.y + obstacle.height / 2, z: obstacleBounds(obstacle).minZ - 0.4 };
      const reach = obstacle.z - origin.z;
      const ray = physics.ray(origin, { x: 0, y: 0, z: 1 }, reach);
      assert.ok(ray && ray.t > 0 && ray.t < reach, `${kind} should intercept a ray aimed at its solid body`);
      if (kind === 'tree') {
        const aboveTrunk = { ...origin, y: obstacle.y + obstacle.height + 0.15 };
        assert.equal(physics.ray(aboveTrunk, { x: 0, y: 0, z: 1 }, reach), null, 'tree foliage stays passable');
      }
    }
  } finally {
    physics.dispose();
  }
});
