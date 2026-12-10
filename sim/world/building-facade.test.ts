import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createCar } from '../car.ts';
import { createRapierPhysics } from '../physics.ts';
import { createWorld } from '../world.ts';
import { collideCar } from './drive.ts';
import { FACADE } from './building-facade.ts';
import { obstacleBounds } from './street-scenery.ts';
import { VEHICLES } from './vehicle-contact.ts';

test('Main Street plinth stops the coupe and catches shots beyond the building shell', async () => {
  await RAPIER.init();
  const world = createWorld(), malibu = world.malibu;
  const trim = malibu.scenery.obstacles.find((p) => p.kind === 'building-trim' && p.height === FACADE.pier.baseHeight
    && p.x > -15 && p.x < -14 && p.z > 188 && p.z < 189);
  assert.ok(trim);
  const edge = obstacleBounds(trim).maxX;
  const car = createCar(malibu.loopTrack);
  const x = edge + VEHICLES.coupe.halfLength - 0.11;
  Object.assign(car, { x, z: trim.z, yaw: -Math.PI / 2, vx: -8, vz: 0 });
  collideCar(car, { ...malibu, obstacleCells: new Map() }, 0);
  assert.equal(car.wallContact, false);
  collideCar(car, malibu, 0);
  assert.ok(car.wallContact && car.x >= edge + VEHICLES.coupe.halfLength - 0.001 && car.vx >= 0);

  const from = { x: edge + 1, y: 0.6, z: trim.z }, inward = { x: -1, y: 0, z: 0 };
  const checkHit = (): void => assert.ok(Math.abs(world.shotRayDist(from, inward, 1.1) - 1) < 0.001);
  checkHit();
  const physics = createRapierPhysics(RAPIER, malibu);
  try {
    world.phys = physics;
    checkHit();
  } finally {
    physics.dispose();
  }
});

test('a broken shopfront keeps its approach clear of trim, with and without Rapier', async () => {
  await RAPIER.init();
  const world = createWorld(), malibu = world.malibu;
  const physics = createRapierPhysics(RAPIER, malibu);
  try {
    assert.ok(malibu.storefronts.size > 0);
    for (const storefront of malibu.storefronts.values()) {
      const { x, z, nx, nz } = storefront;
      const from = { x: x + nx * 2, y: 0.39, z: z + nz * 2 };
      const inward = { x: -nx, y: 0, z: -nz };
      for (const phys of [null, physics]) {
        world.phys = phys;
        assert.ok(Math.abs(world.shotRayDist(from, inward, 4) - 2) < 0.02);
      }
      storefront.impact = { u: 0, inwardSpeed: 6, lateralSpeed: 0 };
      physics.syncStorefronts();
      for (const phys of [null, physics]) {
        world.phys = phys;
        assert.equal(world.shotRayDist(from, inward, 4), 4);
      }
      const car = createCar(malibu.loopTrack);
      Object.assign(car, { x: from.x, z: from.z, yaw: Math.atan2(-nx, -nz), vx: -nx * 5, vz: -nz * 5 });
      collideCar(car, malibu, 0);
      assert.equal(car.wallContact, false);
    }
  } finally {
    physics.dispose();
  }
});
