import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildWorld } from '../../../sim/world/world.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { createTownTraffic, TOWN } from '../../../sim/world/town.ts';
import { nearestRoad, onAnyRoad, roadSample } from '../../../sim/world/roads.ts';
import { createTrafficDrivers, TRAFFIC_DRIVER, type OfferDriver } from './traffic-drivers.ts';

const world = buildWorld(MALIBU);

function offered(drivers: ReturnType<typeof createTrafficDrivers>, x: number, z: number) {
  const people: { x: number; z: number; style: string; key: number; seed: number; walking: boolean }[] = [];
  const offer: OfferDriver = (person, seed, style, key) => people.push({ x: person.x, z: person.z, walking: person.walking, style, key, seed });
  drivers.draw(x, z, offer);
  return people;
}

test('every nearby traffic car carries one driver and distant cars cost nothing', () => {
  const cars = createTownTraffic(world);
  const drivers = createTrafficDrivers(cars, world.index);
  const car = cars[0];
  assert.ok(car);
  const expected = cars.filter((other) => Math.hypot(other.x - car.x, other.z - car.z) < TRAFFIC_DRIVER.reach).length;
  const people = offered(drivers, car.x, car.z);
  assert.equal(people.length, expected);
  assert.ok(people.every((person) => person.style === 'driver'));
  assert.equal(new Set(people.map((person) => person.seed)).size, people.length);
  assert.equal(offered(drivers, car.x + 1e5, car.z).length, 0);
});

test('a carjacked driver gets out on the kerb side, walks away and returns with the car', () => {
  const cars = createTownTraffic(world);
  for (const [index, car] of cars.entries()) {
    const drivers = createTrafficDrivers(cars, world.index);
    car.taken = true;
    drivers.step(1 / 60);
    const out = offered(drivers, car.x, car.z).find((person) => person.key === index);
    assert.ok(out);
    assert.equal(out.style, 'street');
    const hit = nearestRoad(world.index, car.x, car.z, 20);
    assert.ok(hit);
    const centre = roadSample(hit.road, hit.index);
    const lateral = (at: { x: number; z: number }) => Math.abs((at.x - centre.x) * centre.nx + (at.z - centre.z) * centre.nz);
    assert.ok(lateral(out) > lateral(car), `car ${index} lets its driver out into traffic`);
    for (let i = 0; i < 180; i++) drivers.step(1 / 60);
    const later = offered(drivers, car.x, car.z).find((person) => person.key === index);
    assert.ok(later?.walking);
    assert.ok(Math.hypot(later.x - out.x, later.z - out.z) > 1);
    car.taken = false;
    drivers.step(1 / 60);
    assert.equal(offered(drivers, car.x, car.z).find((person) => person.key === index)?.style, 'driver');
  }
});

test('a driver on foot reaches the pavement, stays on it and stops', () => {
  const cars = createTownTraffic(world);
  for (const [index, car] of cars.entries()) {
    const drivers = createTrafficDrivers(cars, world.index);
    car.taken = true;
    drivers.step(1 / 60);
    const find = () => offered(drivers, car.x, car.z).find((person) => person.key === index);
    for (let i = 0; i < 60 * 8; i++) drivers.step(1 / 60);
    for (let i = 0; i < 60 * 30; i++) {
      drivers.step(1 / 60);
      const at = find();
      assert.ok(at);
      assert.equal(onAnyRoad(world.index, at.x, at.z, -1)?.id, undefined, `car ${index} sends its driver back onto the road`);
      assert.ok(!world.blocks.some((block) => at.x > block.minX && at.x < block.maxX && at.z > block.minZ && at.z < block.maxZ), `car ${index} sends its driver into a building`);
    }
    const end = find();
    assert.ok(end && !end.walking);
    assert.ok(Math.hypot(end.x - car.x, end.z - car.z) < TRAFFIC_DRIVER.walkMetres + 14);
    car.taken = false;
  }
});

test('a driver on foot can be knocked down and gets back up', () => {
  const cars = createTownTraffic(world);
  const drivers = createTrafficDrivers(cars, world.index);
  const car = cars[0];
  assert.ok(car);
  car.taken = true;
  drivers.step(1 / 60);
  const [person] = [...drivers.onFoot()];
  assert.ok(person);
  person.down = TOWN.fallSeconds;
  person.vx = 3;
  const from = person.x;
  drivers.step(1 / 60);
  assert.ok(person.x > from && !person.walking);
  for (let i = 0; i < 60 * 4; i++) drivers.step(1 / 60);
  assert.equal(person.down, 0);
  assert.ok(person.walking);
});

test('a wrecked car empties and its driver is forgotten only once nobody is near', () => {
  const cars = createTownTraffic(world);
  const drivers = createTrafficDrivers(cars, world.index);
  const car = cars[0];
  assert.ok(car);
  car.integrity = 0;
  drivers.step(1 / 60);
  assert.equal(offered(drivers, car.x, car.z).find((person) => person.key === 0)?.style, 'street');
  for (let i = 0; i <= TRAFFIC_DRIVER.forgetSeconds; i++) drivers.step(1);
  assert.ok(offered(drivers, car.x, car.z).some((person) => person.key === 0));
  assert.equal([...drivers.onFoot()].length, 1);
  offered(drivers, car.x + 1e5, car.z);
  assert.equal([...drivers.onFoot()].length, 0);
});
