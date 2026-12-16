import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { TICK_HZ } from '../clock.ts';
import { createCoastlineSim } from '../game.ts';
import { createRapierPhysics } from '../physics.ts';
import { createWorld } from '../world.ts';
import { stepDoors, toggleDoor } from './doors.ts';
import { GROCERY, groceryPaved, insideRect, planGrocery, type GroceryPlan } from './grocery.ts';
import { MALIBU } from './malibu.ts';
import { nearestRoad } from './roads.ts';
import { curbHeightAt } from './street-edge.ts';
import { TOWN, townCrossings } from './town.ts';
import { VEHICLES } from './vehicle-contact.ts';
import { buildWorld, pushOutOfBlocks, surfaceAt, type World } from './world.ts';

const malibu = (): { world: World; plan: GroceryPlan } => {
  const world = buildWorld(MALIBU);
  const plan = world.grocery;
  if (!plan) throw new Error('Malibu has no grocery');
  return { world, plan };
};

test('the grocery layout is deterministic', () => {
  const { world, plan } = malibu();
  assert.deepEqual(planGrocery(world.index), plan);
  assert.deepEqual(malibu().plan, plan);
  assert.equal(buildWorld({ ...MALIBU, id: 'elsewhere' }).grocery, undefined);
});

test('the lot sits on open ground clear of buildings, roads, sidewalks, ramps and mounds', () => {
  const { world, plan } = malibu();
  const { site } = plan;
  for (const block of world.blocks) {
    const apart = block.maxX <= site.minX || block.minX >= site.maxX || block.maxZ <= site.minZ || block.minZ >= site.maxZ;
    assert.ok(apart, `the site overlaps a ${block.kind} block`);
  }
  for (let x = site.minX; x <= site.maxX; x += 0.5) {
    for (let z = site.minZ; z <= site.maxZ; z += 0.5) {
      const hit = nearestRoad(world.index, x, z, 30);
      if (hit) assert.ok(hit.distance >= hit.road.halfWidth + TOWN.sidewalkWidth - 1e-6, `${x},${z} sits on ${hit.road.id} or its sidewalk`);
    }
  }
  for (const ramp of world.ramps) {
    const across = ramp.width / 2 + 4, along = 3 * ramp.length;
    const sideways = Math.abs(Math.sin(ramp.yaw)) > 0.5;
    const lane = { minX: ramp.x - (sideways ? along : across), maxX: ramp.x + (sideways ? along : across), minZ: ramp.z - (sideways ? across : along), maxZ: ramp.z + (sideways ? across : along) };
    const apart = lane.maxX <= site.minX || lane.minX >= site.maxX || lane.maxZ <= site.minZ || lane.minZ >= site.maxZ;
    assert.ok(apart, `the site blocks the ${ramp.id} run-up`);
  }
  for (const mound of world.mounds) {
    const dx = Math.max(site.minX - mound.x, 0, mound.x - site.maxX), dz = Math.max(site.minZ - mound.z, 0, mound.z - site.maxZ);
    assert.ok((dx / mound.rx) ** 2 + (dz / mound.rz) ** 2 >= 1, 'the site cuts into a mound');
  }
  for (const garage of world.garages) assert.ok(!insideRect(site, garage.x, garage.z, 30));
});

test('no foreign street furniture or park tree stands inside the lot, and the curb cuts clear lamps, hydrants and crossings', () => {
  const { world, plan } = malibu();
  const own = new Set(plan.obstacles);
  const ownTrees = new Set(plan.trees.map((tree) => `${tree.x},${tree.z}`));
  for (const obstacle of world.scenery.obstacles) {
    if (own.has(obstacle) || (obstacle.kind === 'tree' && ownTrees.has(`${obstacle.x},${obstacle.z}`))) continue;
    assert.ok(!insideRect(plan.site, obstacle.x, obstacle.z), `a ${obstacle.kind} at ${obstacle.x},${obstacle.z} stands in the lot`);
  }
  const crossings = townCrossings(world);
  for (const drive of plan.drives) {
    const { surface } = drive;
    const reach = 2.5;
    for (const lamp of world.lampPosts) assert.ok(!insideRect(surface, lamp.x, lamp.z, reach + TOWN.sidewalkWidth), 'a lamp stands in a curb cut');
    for (const hydrant of world.scenery.hydrants) assert.ok(!insideRect(surface, hydrant.x, hydrant.z, reach + TOWN.sidewalkWidth), 'a hydrant stands in a curb cut');
    for (const crossing of crossings) assert.ok(Math.hypot(crossing.x - (surface.minX + surface.maxX) / 2, crossing.z - (surface.minZ + surface.maxZ) / 2) > 25);
    const road = world.roads.find((candidate) => candidate.id === drive.road);
    assert.ok(road, `${drive.road} exists`);
    const junctions = road.controlAt.filter((_, i) => i > 0 && i < road.controlAt.length - 1);
    for (const at of junctions) assert.ok(Math.abs(at - drive.s) > road.halfWidth + TOWN.sidewalkWidth + drive.halfWidth + 6, `${drive.road} cut is too close to a junction`);
  }
  assert.equal(plan.drives.length, GROCERY.entries.length);
});

test('stalls, islands and fixtures never overlap, and parked cars sit in open stalls', () => {
  const { world, plan } = malibu();
  const rects = [...plan.stalls, ...plan.islands];
  for (const [i, a] of rects.entries()) {
    for (const b of rects.slice(i + 1)) {
      const apart = a.maxX <= b.minX + 1e-6 || b.maxX <= a.minX + 1e-6 || a.maxZ <= b.minZ + 1e-6 || b.maxZ <= a.minZ + 1e-6;
      assert.ok(apart, 'two lot cells overlap');
    }
  }
  for (const stall of plan.stalls) assert.ok(insideRect(plan.lot, stall.x, stall.z));
  assert.ok(plan.stalls.filter((stall) => stall.use === 'accessible').every((stall) => Math.hypot(stall.x - plan.store.door.x, stall.z - plan.store.door.z) < 25), 'accessible bays sit near the door');
  const spawns = world.map.id === MALIBU.id ? createWorld(world).map.vehicleSpawns : [];
  for (const car of plan.parked) {
    assert.ok(spawns.some((spawn) => spawn.x === car.x && spawn.z === car.z), 'every parked car is a real vehicle');
    const body = { ...VEHICLES.coupe, yaw: car.yaw };
    assert.equal(pushOutOfBlocks(world, car.x, car.z, Math.hypot(body.halfWidth, body.halfLength), 0, body.height, body), null, `the car at ${car.x},${car.z} spawns inside something`);
  }
  assert.ok(plan.parked.length >= 6);
});

test('cars and players hit the store, islands, poles, corrals and carts, and ground stays paved only on the lot', async () => {
  await RAPIER.init();
  const { world, plan } = malibu();
  const physics = createRapierPhysics(RAPIER, world);
  try {
    const kinds = new Set(plan.obstacles.map((obstacle) => obstacle.kind));
    assert.deepEqual(kinds, new Set(['fixture', 'loose']));
    for (const fixture of [...plan.store.fixtures, ...plan.lots]) {
      if (['wall', 'glass', 'cooler', 'kerb'].includes(fixture.kind)) continue;
      const body = plan.bodies.get(fixture);
      assert.ok(body && world.scenery.obstacles.includes(body), fixture.kind);
      assert.equal(pushOutOfBlocks(world, body.x, body.z, Math.hypot(body.halfWidth, body.halfLength), body.y, body.height, body, body), null, fixture.kind);
    }
    const body = { ...VEHICLES.coupe, yaw: 0 };
    for (const kind of ['wall', 'kerb', 'pole', 'corral', 'cart', 'shelf', 'pylon'] as const) {
      const fixture = [...plan.store.fixtures, ...plan.lots].find((candidate) => candidate.kind === kind);
      assert.ok(fixture, `the plan has a ${kind}`);
      assert.ok(pushOutOfBlocks(world, fixture.x, fixture.z, 0.4, fixture.y, 1.7), `a player walks through a ${kind}`);
      if (kind === 'kerb') assert.equal(curbHeightAt(world, fixture.x, fixture.z), fixture.height, 'wheels climb the entry curb');
      else assert.ok(pushOutOfBlocks(world, fixture.x, fixture.z + fixture.depth / 2 + 0.5, 3, 0, body.height, body), `a car drives through a ${kind}`);
      const origin = { x: fixture.x, y: fixture.y + Math.min(fixture.height, 1) / 2, z: fixture.z + fixture.depth / 2 + 2 };
      const hit = physics.ray(origin, { x: 0, y: 0, z: -1 }, 4);
      assert.ok(hit && hit.t < 2.2, `rapier misses a ${kind}`);
    }
    const { door } = plan.store;
    assert.ok(pushOutOfBlocks(world, door.x, door.z, 0.35, 0.1, 1.7), 'the closed grocery door blocks until opened');
    const groceryDoorId = world.doors.byTag.get('grocery');
    assert.ok(groceryDoorId !== undefined);
    toggleDoor(world.doors, groceryDoorId);
    for (let i = 0; i < 60; i++) stepDoors(world.doors, 1 / 60);
    assert.equal(pushOutOfBlocks(world, door.x, door.z, 0.35, 0.1, 1.7), null, 'the doorway lets a player through');
    assert.ok(groceryPaved(plan, 40, 80) && !groceryPaved(plan, 40, 0) && !groceryPaved(plan, 120, 80));
    assert.equal(surfaceAt(world, 40, 80), 'road', 'the lot reads as paved for footsteps and grip');
    assert.equal(surfaceAt(world, 40, 0), 'grass');
  } finally {
    physics.dispose();
  }
});

test('the parked cars spawn in their stalls in the live sim and stay put', async () => {
  await RAPIER.init();
  const { plan } = malibu();
  const sim = createCoastlineSim({ seed: 515, RAPIER, startInCar: false });
  const parked = () => sim.vehicles.filter((car) => plan.parked.some((spot) => Math.hypot(car.car.x - spot.x, car.car.z - spot.z) < 0.6));
  assert.equal(parked().length, plan.parked.length);
  const before = parked().map((car) => [car.car.x, car.car.z] as const);
  for (let t = 0; t < 2 * TICK_HZ; t++) sim.step(new Map());
  const after = parked().map((car) => [car.car.x, car.car.z] as const);
  assert.equal(after.length, plan.parked.length);
  after.forEach(([x, z], k) => assert.ok(Math.hypot(x - (before[k]?.[0] ?? x), z - (before[k]?.[1] ?? z)) < 0.3, 'a parked car drifted'));
});
