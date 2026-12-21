import assert from 'node:assert/strict';
import { test } from 'node:test';
import { playAmbulance, receiveAmbulances, responseTarget } from './emergency-traffic.ts';
import { driveRoadCar } from './road-driver.ts';
import { projectedHit, townUser, vehicleUser } from './road-users.ts';
import { createTownTraffic, setTownMomentum, stepTownTraffic } from './town.ts';
import { VEHICLES } from './vehicle-contact.ts';
import { buildWorld } from './world.ts';
import { MALIBU } from './malibu.ts';

const world = buildWorld(MALIBU);
const road = world.roads[0];
assert.ok(road);
for (const kind of ['ambulance', 'cruiser'] as const) {
  for (const blocked of [true, false]) {
    test(kind + (blocked ? ' stops behind a blocked queue' : ' clears a stopped sedan on an open road'), () => {
      const car = { x: 0, z: 0, yaw: 0, speed: 10, road, s: 0 };
      const users = (blocked ? [-3.3, 0, 3.3] : [0]).map(x => vehicleUser({ x, z: 24, speed: 0, yaw: 0 }));
      for (let i = 0; i < 240; i++) {
        const path = responseTarget(car, kind, users, undefined, 0, car.z + 8, 12, 8, true);
        driveRoadCar(car, VEHICLES[kind], path.x, path.z, path.speed, 0, 4, 8, 0.05);
        for (const b of users) assert.equal(projectedHit(car.x, car.z, car.yaw, VEHICLES[kind], b, 0), null);
      }
      if (blocked) assert.ok(car.z < 20 && Math.abs(car.speed) < 0.2);
      else assert.ok(car.z > 34 && Math.abs(car.x) < 1, JSON.stringify(car, ['x', 'z', 'speed', 'yaw']));
    });
  }
}

test('authoritative ambulance playback coasts briefly, holds on loss and releases on disconnect', () => {
  const cars = createTownTraffic(world).filter(c => c.ambulance);
  const car = cars[0];
  assert.ok(car);
  receiveAmbulances(cars, [[0, 0, 0, 0, 10, 0]]);
  assert.equal(playAmbulance(car, 0.05), true);
  assert.ok(Math.abs(car.z - 0.5) < 0.001);
  playAmbulance(car, 0.3);
  assert.ok(car.z <= 1.31);
  assert.equal(playAmbulance(car, 0.5), false);
  assert.equal(car.remote, undefined);
  const update = [[0, 200, 0, 0, 10, 0]];
  car.taken = true;
  receiveAmbulances(cars, update);
  assert.equal(car.remote, undefined);
  car.taken = false;
  receiveAmbulances(cars, update);
  assert.equal(cars[0]?.remote?.x, 200);
});

test('ordinary sedans retain their footprint and only ambulances request priority', () => {
  const cars = createTownTraffic(world);
  const sedan = cars.find(c => !c.ambulance), ambulance = cars.find(c => c.ambulance);
  assert.ok(sedan && ambulance);
  assert.equal(townUser(sedan).priority, false);
  assert.equal(townUser(sedan).halfLength, VEHICLES.sedan.halfLength);
  assert.equal(townUser(ambulance).priority, true);
  assert.equal(townUser(ambulance).halfLength, VEHICLES.ambulance.halfLength);
});

test('ambulance indices exclude sedans even in mixed fleets', () => {
  const cars = createTownTraffic(world);
  const responders = cars.filter(car => car.ambulance);
  receiveAmbulances(cars, [[1, 22, 12, 0, 8, 0]]);
  assert.equal(responders[1]?.remote?.x, 22);
  assert.equal(cars.filter(car => car.remote).length, 1);
});

test('buffered ambulance rows preserve a local side swipe through handoff', () => {
  const van = createTownTraffic(world).find(c => c.ambulance);
  assert.ok(van);
  const x = van.x, z = van.z;
  van.yaw = 0;
  const rows = [[0, x, z, 0, 0, 0, 0, 1, 6, 0]];
  receiveAmbulances([van], rows);
  setTownMomentum(van, { x, z, vx: 6, vz: 0, yawRate: 0 });
  let last = x;
  for (let i = 0; i < 20; i++) {
    receiveAmbulances([van], rows);
    van.bufferedPose = { x, z, yaw: 0, speed: 0 };
    stepTownTraffic([van], [], [], 1 / 18);
    if (!i) assert.ok(van.x > x + 0.2);
    assert.ok(Math.abs(van.x - last) < 0.34);
    last = van.x;
  }
});
