import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createCar } from '../car.ts';
import { createRapierPhysics } from '../physics.ts';
import { createWorld } from '../world.ts';
import { collideCar } from './drive.ts';
import { DISPLAY_GLASS, FACADE } from './building-facade.ts';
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

test('a Market display stops a coupe and a character at the visible case front', async () => {
  await RAPIER.init();
  const world = createWorld(), malibu = world.malibu;
  const market = [...malibu.storefronts.values()].find((shop) => shop.id === 'main-street-market');
  assert.ok(market);
  const displayReach = DISPLAY_GLASS.depth + DISPLAY_GLASS.thickness / 2;
  const display = malibu.scenery.obstacles.find((piece) => piece.kind === 'building-trim'
    && Math.abs(piece.halfLength * 2 - displayReach) < 0.0001
    && Math.abs(piece.z - (market.z - displayReach / 2)) < 0.001
    && Math.abs(piece.x - market.x) < 22);
  assert.ok(display);
  const bounds = obstacleBounds(display);
  const car = createCar(malibu.loopTrack);
  Object.assign(car, { x: display.x, z: bounds.minZ - VEHICLES.coupe.halfLength + 0.08, yaw: 0, vx: 0, vz: 10 });
  collideCar(car, malibu, 0);
  assert.ok(car.wallContact && car.z <= bounds.minZ - VEHICLES.coupe.halfLength + 0.01);

  const origin = { x: display.x, y: display.y + display.height / 2, z: bounds.minZ - 0.6 };
  const { thickness, mullion } = DISPLAY_GLASS;
  const frameAdvance = mullion.outset + (mullion.depth - thickness) / 2;
  const atMullion = { ...origin, y: origin.y + display.height * mullion.heightShare };
  const intoCase = { x: 0, y: 0, z: 1 };
  const checkRay = (): void => {
    assert.ok(Math.abs(world.shotRayDist(origin, intoCase, 0.8) - 0.6) < 0.005);
    assert.ok(Math.abs(world.shotRayDist(atMullion, intoCase, 0.8) - (0.6 - frameAdvance)) < 0.005);
  };
  checkRay();
  assert.ok(world.pushCircleOut(display.x, bounds.minZ - 0.08, 0.24, 0, 1.8));

  const physics = createRapierPhysics(RAPIER, malibu);
  try {
    world.phys = physics;
    checkRay();
    physics.sync(display.x, 0, origin.z, 1.8);
    const moved = physics.move(0, -0.03, 0.78);
    assert.ok(moved.z < 0.49);
  } finally {
    physics.dispose();
  }
});
