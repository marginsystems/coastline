import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createCar } from '../car.ts';
import { createRapierPhysics } from '../physics.ts';
import { createWorld } from '../world.ts';
import { collideCar } from './drive.ts';
import { MALIBU } from './malibu.ts';
import { fallenHydrantPose, HYDRANT_FALL } from './hydrant-fall.ts';
import { LOOSE_PROPS } from './loose-props.ts';
import { holdsFast } from './push-geometry.ts';
import { obstacleBounds, TOWN_TREE_SCALE, townTreeScale } from './street-scenery.ts';
import { PLANTING } from './town-planting.ts';
import { VEHICLES } from './vehicle-contact.ts';
import { buildWorld, pushOutOfBlocks, stepBreakableProps } from './world.ts';

test('rendered trunks, hydrants stop vehicles, planters and bins stop a crawl, and all intercept rays at their solid height', async () => {
  await RAPIER.init();
  const world = buildWorld(MALIBU);
  const physics = createRapierPhysics(RAPIER, world);
  const kinds = ['tree', 'hydrant', 'planter', 'bin'] as const;
  const body = { ...VEHICLES.coupe, yaw: 0 };
  const radius = Math.hypot(body.halfWidth, body.halfLength);
  try {
    for (const kind of kinds) {
      const obstacle = world.scenery.obstacles.find((candidate, index) => {
        if (kind === 'planter' ? candidate.kind !== 'loose' || candidate.model !== 'concrete-planter' : candidate.kind !== kind) return false;
        const obstacleCells = new Map(Array.from(world.obstacleCells, ([key, entries]) => [key, entries.filter((i) => i !== index)]));
        return !pushOutOfBlocks({ ...world, obstacleCells }, candidate.x, candidate.z - 2, radius, candidate.y, body.height, body);
      });
      assert.ok(obstacle, `expected a ${kind} with a clear car approach`);

      const car = createCar(world.loopTrack);
      const startZ = obstacle.z - 2;
      Object.assign(car, { x: obstacle.x, z: startZ, yaw: 0, vx: 0, vz: kind === 'hydrant' ? HYDRANT_FALL.breakSpeed - 0.5 : kind === 'bin' ? LOOSE_PROPS.nudgeSpeed * 0.8 : kind === 'planter' ? LOOSE_PROPS.knockSpeed * 0.8 : 9 });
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

test('hard hydrant impacts move the solid body down without affecting a slow bump', async () => {
  await RAPIER.init();
  const town = buildWorld(MALIBU);
  const world = createWorld(town);
  const body = { ...VEHICLES.coupe, yaw: 0 };
  const radius = Math.hypot(body.halfWidth, body.halfLength);
  const hydrant = town.scenery.hydrants.find((prop) =>
    pushOutOfBlocks(town, prop.x, prop.z - 2, radius, prop.y, body.height, body)?.hydrant === prop);
  assert.ok(hydrant);
  const car = createCar(town.loopTrack);
  const aim = { x: 1, y: 0, z: 0 };
  const upright = { x: hydrant.x - 0.5, y: hydrant.y + hydrant.height * 0.8, z: hydrant.z };
  const physics = createRapierPhysics(RAPIER, town);
  try {
    Object.assign(car, { x: hydrant.x, z: hydrant.z - 2, yaw: 0, vx: 0, vz: HYDRANT_FALL.breakSpeed - 1 });
    collideCar(car, town, hydrant.y);
    assert.ok(car.wallContact && car.vz < 0);
    assert.equal(town.hydrantFalls.size, 0);
    assert.ok(physics.ray(upright, aim, 1));
    assert.ok(world.shotRayDist(upright, aim, 1) < 1);

    const highSpeed = HYDRANT_FALL.breakSpeed + 6;
    Object.assign(car, { x: hydrant.x, z: hydrant.z - 2, vx: 0, vz: highSpeed });
    collideCar(car, town, hydrant.y);
    const fall = town.hydrantFalls.get(hydrant);
    assert.ok(fall);
    assert.equal(fall.z, 1);
    assert.ok(car.vz > 0 && car.vz < highSpeed);
    assert.equal(pushOutOfBlocks(town, hydrant.x, hydrant.z, radius, hydrant.y, body.height, body)?.hydrant, undefined);

    stepBreakableProps(town, HYDRANT_FALL.seconds);
    assert.equal(physics.ray(upright, aim, 1), null);
    assert.equal(world.shotRayDist(upright, aim, 1), 1);
    const { centre } = fallenHydrantPose(hydrant, fall);
    const downed = { ...centre, x: centre.x - 0.5 };
    assert.ok(physics.ray(downed, aim, 1));
    assert.ok(world.shotRayDist(downed, aim, 1) < 1);
    assert.ok(pushOutOfBlocks(town, centre.x, centre.z, 0.35, hydrant.y, 1.7));
  } finally {
    physics.dispose();
  }
});

test('residential driveway car slots do not bake permanent static ghost walls into empty driveways', async () => {
  await RAPIER.init();
  const world = buildWorld(MALIBU);
  const physics = createRapierPhysics(RAPIER, world);
  try {
    const lot = world.houseLots.find((candidate) => candidate.car !== null);
    assert.ok(lot && lot.car);
    const car = lot.car;
    assert.equal(
      pushOutOfBlocks(world, car.x, car.z, 0.4, 0.2, 1.2),
      null,
      'empty driveway slot must stay clear of permanent static fixture colliders',
    );
    const ray = physics.ray({ x: car.x, y: 2.2, z: car.z }, { x: 0, y: -1, z: 0 }, 2.1, true);
    assert.equal(ray, null, 'static Rapier world must not contain an invisible driveway car box');
  } finally {
    physics.dispose();
  }
});

test('garden hedges, porch posts and chimneys stop a car instead of letting it through', () => {
  const world = buildWorld(MALIBU), { halfWidth, halfLength, height } = VEHICLES.sedan;
  let checked = 0;
  for (const { hedges, fittings } of world.houseLots) for (const { minX, maxX, minZ, maxZ } of [...hedges, ...fittings]) {
    const push = pushOutOfBlocks(world, (minX + maxX) / 2, (minZ + maxZ) / 2, Math.hypot(halfWidth, halfLength), 0.35, height - 0.35, { yaw: 0, halfWidth, halfLength });
    assert.ok(push && holdsFast(push), `${minX},${minZ}`);
    checked++;
  }
  assert.ok(checked > 2000);
});

test('a tree short of room grows shorter instead of being squeezed into a pole', () => {
  const free = townTreeScale({ x: 0, y: 0, z: 0, size: 1, kind: 'broadleaf', canopyRadius: 20 });
  assert.equal(free.tall, TOWN_TREE_SCALE.height);
  const tight = townTreeScale({ x: 0, y: 0, z: 0, size: 1, kind: 'broadleaf', canopyRadius: 1.6 });
  assert.ok(tight.tall < free.tall);
  assert.ok(PLANTING.tallestTree >= Math.max(...PLANTING.treeSize, ...PLANTING.garageTreeSize) * TOWN_TREE_SCALE.height);
  const world = buildWorld(MALIBU);
  assert.ok(world.scenery.trees.length > 1500);
  for (const spot of world.scenery.trees) {
    const { tall, across, index } = townTreeScale(spot);
    assert.ok(across / tall >= TOWN_TREE_SCALE.slimmest - 1e-9, `${spot.x}, ${spot.z}`);
    assert.ok(across * TOWN_TREE_SCALE.models[index].canopy <= (spot.canopyRadius ?? TOWN_TREE_SCALE.maxCanopyRadius) + 1e-9);
  }
});
