import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cityRows } from './city-owner.ts';
import { resumeCity } from './city-seed.ts';
import { createCitizenSim, stepCitizens } from '../sim/world/citizen-sim.ts';
import { createPolice } from '../sim/world/police.ts';
import { createTownTraffic } from '../sim/world/town.ts';
import { buildWorld } from '../sim/world/world.ts';
import { MALIBU } from '../sim/world/malibu.ts';

test('the last driver inherits live motion, routes, cruisers and displaced parking', () => {
  const world = buildWorld(MALIBU), city = createCitizenSim(world);
  stepCitizens(city, world, 500, 1, 0.05, [{ x: -66, z: 117 }]);
  const car = [...city.active.values()].find(a => a.inVehicle);
  assert.ok(car);
  Object.assign(car, { x: -60, z: 120, vx: 7, vz: 3, shoveTimer: 0.5, integrity: 56 });
  const police = createPolice(world), traffic = createTownTraffic(world);
  const van = traffic.find(c => c.ambulance);
  assert.ok(van && police.cops[0]);
  van.shoveX = 5;
  police.heat.level = 2;
  police.cops[0].slip = 4;
  const rows = cityRows(city, traffic, police);
  const parking = [4, -1001, 1, 2, 3, 4, 5, 6];
  rows.push(parking, [2, 10001, -66, 117, 0, 9, 2, 0, 0.4, 3, 0, 1, 1, 0]);
  const next = createCitizenSim(world), local = createPolice(world), vans = createTownTraffic(world);
  const restored: number[][] = [];
  resumeCity(next, world, vans, local, rows, 500, row => restored.push(row));
  assert.deepEqual(restored, [parking]);
  assert.equal(local.cops.find(c => c.id === 10001)?.speed, 9);
  assert.ok(local.nextId > 10001);
  assert.equal(local.heat.level, 2);
  assert.equal(local.cops[0]?.slip, 4);
  assert.equal(vans.find(c => c.ambulance)?.shoveX, 5);
  const body = next.active.get(car.id);
  assert.ok(body && next.activeVehicleIds.has(car.id));
  assert.deepEqual([body.x, body.z, body.vx, body.vz, body.shoveTimer, body.integrity, body.routeId],
    [-60, 120, 7, 3, 0.5, 56, car.routeId]);
});
