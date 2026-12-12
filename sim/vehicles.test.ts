import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT } from './clock.ts';
import { M } from './dmath.ts';
import { strikeCar } from './car.ts';
import { createCoastlineSim } from './game.ts';
import { BTN } from './input.ts';
import { CAR_TUNES } from './tuning.ts';
import {
  applyGaragePerformance,
  findSafeExitSpot,
  nearestEnterableVehicle,
  resetVehicleToRoad,
  resolveVehicleContacts,
  spawnVehicles,
  stepVehicle,
  stepVehicleWrecks,
  VEHICLE_SIM,
  type ExitWorldQuery,
} from './vehicles.ts';
import { placeCar } from './world/drive.ts';
import { damageVehicle } from './vehicle-wreck.ts';
import { GARAGE_ECONOMY } from './world/garage-upgrades.ts';
import { VEHICLES } from './world/vehicle-contact.ts';
import { createWorld } from './world.ts';

test('vehicles spawn on real Malibu roads, drive smoothly, and find safe exit spots', () => {
  const world = createWorld();
  const vehicles = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(vehicles.length >= 6);

  const coupe = vehicles[0];
  assert.ok(coupe);
  const found = nearestEnterableVehicle(vehicles, coupe.car.x + 1.5, coupe.air.y, coupe.car.z);
  assert.equal(found?.id, coupe.id);

  coupe.driverId = 1;
  const startX = coupe.car.x;
  const startZ = coupe.car.z;
  for (let i = 0; i < 180; i++) {
    stepVehicle(coupe, { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false }, world, DT);
  }
  assert.ok(Math.hypot(coupe.car.x - startX, coupe.car.z - startZ) > 10);

  const exit = findSafeExitSpot(coupe, world, 1.78);
  assert.equal(world.blockedAt(exit.x, exit.y + 0.08, exit.z, 1.78), null);
});

test('findSafeExitSpot avoids wall capsule clips, prefers dry ground over deep water, and exits onto the roof when boxed in', () => {
  const world = createWorld();
  const coupe = spawnVehicles(world.map.vehicleSpawns.slice(0, 1), world)[0];
  assert.ok(coupe);
  coupe.car.x = 0;
  coupe.car.z = 0;
  coupe.car.yaw = 0;
  coupe.air.y = 0;

  const wallOnDriverSide: ExitWorldQuery = {
    groundAt: () => 0,
    isDeepWater: () => false,
    blockedAt: () => null,
    pushCircleOut: (x) => (x > 1 ? { x: -0.3, z: 0, nx: -1, nz: 0, depth: 0.3 } : null),
  };
  const sideExit = findSafeExitSpot(coupe, wallOnDriverSide, 1.78);
  assert.ok(sideExit.x < -1, 'capsule wall overlap on driver side must fall back to passenger side');

  const waterOnDriverSide: ExitWorldQuery = {
    groundAt: () => 0,
    isDeepWater: (x) => x > 1,
    blockedAt: () => null,
    pushCircleOut: () => null,
  };
  const dryExit = findSafeExitSpot(coupe, waterOnDriverSide, 1.78);
  assert.ok(dryExit.x < -1, 'deep water on driver side must prefer dry passenger side');

  const submerged: ExitWorldQuery = {
    groundAt: () => -1,
    isDeepWater: () => true,
    blockedAt: () => null,
    pushCircleOut: () => null,
  };
  const swimExit = findSafeExitSpot(coupe, submerged, 1.78);
  assert.ok(swimExit.x > 1, 'fully submerged car still allows exiting beside driver door into water');

  const boxedIn: ExitWorldQuery = {
    groundAt: () => 0,
    isDeepWater: () => false,
    blockedAt: (_x, y) => (y < 1.2 ? { minX: -10, minY: 0, minZ: -10, maxX: 10, maxY: 1.2, maxZ: 10 } : null),
    pushCircleOut: () => null,
  };
  const roofExit = findSafeExitSpot(coupe, boxedIn, 1.78);
  assert.equal(roofExit.x, 0);
  assert.equal(roofExit.z, 0);
  assert.ok(
    Math.abs(roofExit.y - (VEHICLES[coupe.kind].height + VEHICLE_SIM.roofExitLift)) < 1e-6,
    `boxed-in roof fallback must place player on roof, got y=${roofExit.y}`,
  );
});

test('resolveVehicleContacts ignores vertically separated airborne cars jumping over a parked roof', () => {
  const world = createWorld();
  const vehicles = spawnVehicles(world.map.vehicleSpawns.slice(0, 2), world);
  const a = vehicles[0];
  const b = vehicles[1];
  assert.ok(a && b);

  const ground = world.groundAt(a.car.x, a.car.z);
  placeCar(a.car, a.air, a.car.x, a.car.z, 0);
  placeCar(b.car, b.air, a.car.x, a.car.z + 3.2, 0);
  a.air.y = ground + VEHICLES[b.kind].height + 0.5;
  a.car.vx = 0;
  a.car.vz = 32;
  a.car.speed = 32;
  b.air.y = ground;
  b.car.vx = 0;
  b.car.vz = 0;
  b.car.speed = 0;

  resolveVehicleContacts([a, b]);
  assert.equal(a.car.vz, 32);
  assert.equal(b.car.speed, 0);
  assert.equal(a.car.impact, 0);

  a.air.y = ground;
  resolveVehicleContacts([a, b]);
  assert.ok(a.car.vz < 32 && b.car.speed > 0, 'ground-level overlap must transfer momentum');
});

test('stepVehicleWrecks defers respawn when an observer or another vehicle occupies the spawn point', () => {
  const world = createWorld();
  const vehicles = spawnVehicles(world.map.vehicleSpawns.slice(0, 2), world);
  const wreck = vehicles[0];
  const blocker = vehicles[1];
  assert.ok(wreck && blocker);

  const farX = wreck.spawn.x + 120;
  const farZ = wreck.spawn.z + 120;
  placeCar(wreck.car, wreck.air, farX, farZ, 0);
  wreck.hp = 0;
  wreck.wreckTimer = VEHICLE_SIM.wreckRespawnSeconds;

  const blockedByObserver = stepVehicleWrecks([wreck], [{ x: wreck.spawn.x, z: wreck.spawn.z }], world, 0.1);
  assert.equal(blockedByObserver.length, 0);
  assert.equal(wreck.hp, 0);

  placeCar(blocker.car, blocker.air, wreck.spawn.x, wreck.spawn.z, 0);
  const blockedByVehicle = stepVehicleWrecks([wreck, blocker], [], world, 0.1);
  assert.equal(blockedByVehicle.length, 0);
  assert.equal(wreck.hp, 0);

  placeCar(blocker.car, blocker.air, wreck.spawn.x + 40, wreck.spawn.z + 40, 0);
  const cleared = stepVehicleWrecks([wreck, blocker], [], world, 0.1);
  assert.deepEqual(cleared, [wreck.id]);
  assert.equal(wreck.hp, VEHICLE_SIM.maxHp);
});

test('resetVehicleToRoad picks a nearby clear road slot when another vehicle occupies the default lane spot', () => {
  const world = createWorld();
  const vehicles = spawnVehicles(world.map.vehicleSpawns.slice(0, 2), world);
  const car = vehicles[0];
  const parked = vehicles[1];
  assert.ok(car && parked);

  resetVehicleToRoad(car, world, []);
  const primaryX = car.car.x;
  const primaryZ = car.car.z;

  placeCar(parked.car, parked.air, primaryX, primaryZ, car.car.yaw);
  placeCar(car.car, car.air, primaryX + 1.5, primaryZ, 0);

  resetVehicleToRoad(car, world, [car, parked]);
  const separation = M.hypot(car.car.x - parked.car.x, car.car.z - parked.car.z);
  assert.ok(
    separation >= VEHICLE_SIM.spawnVehicleClearRadius - 1e-3,
    `expected reset coupe to clear parked car by >= ${VEHICLE_SIM.spawnVehicleClearRadius}m, got ${separation.toFixed(2)}m`,
  );
  assert.equal(world.isDeepWater(car.car.x, car.car.z), false);
});

test('applyGaragePerformance and sim garage-upgrades boost coupe acceleration and compose across handling presets', () => {
  const stock = applyGaragePerformance(CAR_TUNES.street, { ecu: false, roadTyres: false });
  assert.equal(stock, CAR_TUNES.street);

  const upgraded = applyGaragePerformance(CAR_TUNES.drift, { ecu: true, roadTyres: true });
  assert.equal(upgraded.id, 'drift');
  assert.ok(Math.abs(upgraded.accelScale - CAR_TUNES.drift.accelScale * GARAGE_ECONOMY.ecuPull) < 1e-6);
  assert.equal(upgraded.roadTyres, true);

  const stockSim = createCoastlineSim({ seed: 77, startInCar: true });
  const ecuSim = createCoastlineSim({ seed: 77, startInCar: true });
  ecuSim.setGarageUpgrades(1, { ecu: true, roadTyres: true });
  ecuSim.step(new Map([[1, { b: BTN.ACTIVE, yaw: 0, pitch: 0, cmd: { kind: 'tune', tuneId: 'grip' } }]]));
  stockSim.step(new Map([[1, { b: BTN.ACTIVE, yaw: 0, pitch: 0, cmd: { kind: 'tune', tuneId: 'grip' } }]]));

  for (let i = 0; i < 120; i++) {
    stockSim.step(new Map([[1, { b: BTN.ACTIVE | BTN.FWD, yaw: 0, pitch: 0 }]]));
    ecuSim.step(new Map([[1, { b: BTN.ACTIVE | BTN.FWD, yaw: 0, pitch: 0 }]]));
  }
  const stockVeh = stockSim.vehicles[0];
  const ecuVeh = ecuSim.vehicles[0];
  assert.ok(stockVeh && ecuVeh);
  assert.equal(ecuVeh.tune.id, 'grip');
  assert.equal(ecuVeh.tune.roadTyres, true);
  assert.ok(
    ecuVeh.car.speed > stockVeh.car.speed + 0.5,
    `ECU tune must noticeably out-accelerate stock (${ecuVeh.car.speed.toFixed(2)} vs ${stockVeh.car.speed.toFixed(2)} m/s)`,
  );

  ecuSim.setGarageUpgrades(1, { ecu: false, roadTyres: false });
  assert.equal(ecuVeh.tune, CAR_TUNES.grip);
});

test('expanded garage upgrades improve braking, nitro boost, and chassis armor in sim', () => {
  const full = applyGaragePerformance(CAR_TUNES.street, {
    ecu: false,
    roadTyres: false,
    brakes: true,
    nitro: true,
    armor: true,
  });
  assert.equal(full.brakeScale, GARAGE_ECONOMY.brakeScale);
  assert.equal(full.boostScale, GARAGE_ECONOMY.boostScale);
  assert.equal(full.boostRechargeScale, GARAGE_ECONOMY.boostRechargeScale);
  assert.equal(full.armorScale, GARAGE_ECONOMY.armorScale);

  const stockSim = createCoastlineSim({ seed: 88, startInCar: true });
  const nitroSim = createCoastlineSim({ seed: 88, startInCar: true });
  nitroSim.setGarageUpgrades(1, { ecu: false, roadTyres: false, brakes: true, nitro: true, armor: true });

  for (let i = 0; i < 60; i++) {
    stockSim.step(new Map([[1, { b: BTN.ACTIVE | BTN.FWD | BTN.SPRINT, yaw: 0, pitch: 0 }]]));
    nitroSim.step(new Map([[1, { b: BTN.ACTIVE | BTN.FWD | BTN.SPRINT, yaw: 0, pitch: 0 }]]));
  }
  const sVeh = stockSim.vehicles[0];
  const nVeh = nitroSim.vehicles[0];
  assert.ok(sVeh && nVeh);
  assert.ok(nVeh.car.speed > sVeh.car.speed + 0.5, 'Twin-stage nitro accelerates faster');
  assert.ok(nVeh.car.boost > sVeh.car.boost, 'Twin-stage nitro drains slower');

  sVeh.car.vx = Math.sin(sVeh.car.yaw) * 30;
  sVeh.car.vz = Math.cos(sVeh.car.yaw) * 30;
  sVeh.car.speed = 30;
  sVeh.car.forwardSpeed = 30;
  nVeh.car.vx = Math.sin(nVeh.car.yaw) * 30;
  nVeh.car.vz = Math.cos(nVeh.car.yaw) * 30;
  nVeh.car.speed = 30;
  nVeh.car.forwardSpeed = 30;
  for (let i = 0; i < 30; i++) {
    stockSim.step(new Map([[1, { b: BTN.ACTIVE | BTN.BACK, yaw: 0, pitch: 0 }]]));
    nitroSim.step(new Map([[1, { b: BTN.ACTIVE | BTN.BACK, yaw: 0, pitch: 0 }]]));
  }
  assert.ok(nVeh.car.speed < sVeh.car.speed - 0.5, 'Carbon-ceramic brakes decelerate measurably faster');

  const hpBefore = sVeh.hp;
  damageVehicle(sVeh, 100);
  damageVehicle(nVeh, 100);
  assert.ok(nVeh.hp > sVeh.hp + 25 && sVeh.hp === hpBefore - 100, 'Reinforced chassis absorbs 35% of vehicle damage');

  sVeh.car.damage = 0;
  sVeh.car.impact = 0;
  nVeh.car.damage = 0;
  nVeh.car.impact = 0;
  strikeCar(sVeh.car, 18, 1, 0);
  strikeCar(nVeh.car, 18, 1, 0);
  assert.ok(nVeh.car.damage > 0 && nVeh.car.damage < sVeh.car.damage * 0.72, 'Reinforced chassis reduces crash impact wear too');
});
