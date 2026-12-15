import assert from 'node:assert/strict';
import { test } from 'node:test';
import { beginBoarding } from './boarding.ts';
import { IDLE_INPUT } from './car.ts';
import { DT, TICK_HZ } from './clock.ts';
import type { SimEvent } from './combat.ts';
import { exitDrivenVehicle, shouldJetBailout } from './jet-flight.ts';
import { createPlayerState } from './player.ts';
import { UFO_FLIGHT } from './ufo-flight.ts';
import { SPECIAL_VEHICLE_IDS, vehicleSeatLayout } from './vehicle-catalog.ts';
import { driverSeatWorld, nearestEnterableVehicle, spawnVehicles, stepVehicle } from './vehicles.ts';
import { DRIVE, placeCar } from './world/drive.ts';
import { shoreAt } from './world/world.ts';
import { createWorld } from './world.ts';

test('Malibu Saucer UFO performs VTOL hover, vertical climb, ocean float, warp surge, mid-air skydive bailout, and soft unmanned landing', () => {
  const world = createWorld();
  const [ufo] = spawnVehicles([{ x: 0, z: 540, yaw: 0, kind: 'ufo', paint: 'silver' }], world);
  assert.ok(ufo);
  ufo.driverId = 1;

  for (let i = 0; i < TICK_HZ * 2; i++) {
    stepVehicle(ufo, { throttle: 0, brake: 0, steer: 0, handbrake: true, boost: false }, world, DT);
  }
  assert.equal(ufo.air.airborne, true, 'UFO must lift vertically when Space is held');
  assert.ok(ufo.air.y > 30, `expected VTOL altitude > 30m, got ${ufo.air.y}`);

  for (let i = 0; i < TICK_HZ * 2; i++) {
    stepVehicle(ufo, { throttle: 1, brake: 0, steer: 0.7, handbrake: false, boost: true }, world, DT);
  }
  assert.ok(ufo.car.speed > 78, `warp boost UFO should exceed 78 m/s, got ${ufo.car.speed}`);
  assert.ok(ufo.air.roll < -0.1, 'turning UFO banks smoothly');

  const altBeforeDescend = ufo.air.y;
  for (let i = 0; i < TICK_HZ; i++) {
    stepVehicle(ufo, { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false, dive: true }, world, DT);
  }
  assert.ok(ufo.air.y < altBeforeDescend - 12, 'holding C descends cleanly');

  ufo.air.y = 50;
  ufo.air.airborne = true;
  assert.equal(shouldJetBailout(ufo, world), true);
  const pilot = createPlayerState(ufo.car.x, ufo.air.y, ufo.car.z, ufo.car.yaw);
  pilot.mode = { kind: 'driving', vehicleId: ufo.id };
  const events: SimEvent[] = [];
  exitDrivenVehicle(1, pilot, ufo, world, events);
  assert.equal(ufo.driverId, null);
  assert.equal(pilot.chute, 'dive', 'bailing out of a high-altitude UFO deploys skydive parachute');
  assert.ok(events.some((e) => e.kind === 'exit-vehicle'));

  for (let i = 0; i < TICK_HZ * 12; i++) {
    stepVehicle(ufo, IDLE_INPUT, world, DT);
  }
  const oceanX = 120;
  const oceanZ = shoreAt(world.malibu.map, oceanX) + 40;
  placeCar(ufo.car, ufo.air, oceanX, oceanZ, 0);
  ufo.air.y = UFO_FLIGHT.waterFloorY + UFO_FLIGHT.hoverClearance;
  ufo.driverId = 1;
  for (let i = 0; i < TICK_HZ * 2; i++) {
    stepVehicle(ufo, { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false }, world, DT);
  }
  assert.ok(ufo.air.y >= UFO_FLIGHT.waterFloorY + UFO_FLIGHT.hoverClearance - 0.1, 'UFO hovers cleanly above ocean water');
  assert.ok(ufo.car.speed > 35);
});

test('swimming player can climb straight onto floating S.S. Quack and centered rides seat drivers at x=0', () => {
  const world = createWorld();
  const oceanX = 120;
  const oceanZ = shoreAt(world.malibu.map, oceanX) + 32;
  const [duck, ufo, coupe] = spawnVehicles([
    { x: oceanX, z: oceanZ, yaw: 0, kind: 'duck', paint: 'cream' },
    { x: 0, z: 220, yaw: 0, kind: 'ufo', paint: 'silver' },
    { x: 10, z: 220, yaw: 0, kind: 'coupe', paint: 'silver' },
  ], world);
  assert.ok(duck && ufo && coupe);
  placeCar(duck.car, duck.air, oceanX, oceanZ, 0);
  duck.air.y = DRIVE.duckWaterHeight;

  const swimmer = createPlayerState(oceanX + 2.1, -0.32, oceanZ, 0);
  swimmer.swimming = true;
  swimmer.grounded = false;
  assert.equal(nearestEnterableVehicle([duck], swimmer.x, swimmer.y, swimmer.z), duck);
  assert.equal(beginBoarding(1, swimmer, duck, [duck], world, 0), true, 'swimmer beside S.S. Quack must be able to climb aboard');
  assert.equal(swimmer.mode.kind, 'driving');
  assert.equal(swimmer.swimming, false);
  assert.equal(duck.driverId, 1);

  for (const kind of SPECIAL_VEHICLE_IDS) {
    const layout = vehicleSeatLayout(kind);
    assert.equal(layout.centered, true, `${kind} should use centered cockpit seating`);
    assert.equal(layout.seatX, 0);
    assert.equal(layout.wheelX, 0);
  }
  assert.equal(vehicleSeatLayout('coupe').centered, false);
  assert.equal(vehicleSeatLayout('coupe').seatX, 0.42);

  ufo.car.yaw = 0;
  const ufoSeat = driverSeatWorld(ufo);
  assert.equal(ufoSeat.x, ufo.car.x, 'UFO driver seat aligns horizontally with center of saucer');
  coupe.car.yaw = 0;
  const coupeSeat = driverSeatWorld(coupe);
  assert.ok(Math.abs(coupeSeat.x - (coupe.car.x + 0.42)) < 1e-6);

  const [parkedJet] = spawnVehicles([{ x: 0, z: 220, yaw: 0, kind: 'jet', paint: 'white' }], world);
  assert.ok(parkedJet);
  const pilot = createPlayerState(4.6, world.groundAt(4.6, 220), 220, 0);
  pilot.grounded = true;
  assert.equal(nearestEnterableVehicle([parkedJet], pilot.x, pilot.y, pilot.z), parkedJet, 'jet enter radius covers wingtip approach');
  const jetEvents: SimEvent[] = [];
  assert.equal(beginBoarding(1, pilot, parkedJet, [parkedJet], world, 0, jetEvents), true);
  assert.equal(pilot.mode.kind, 'driving');
  assert.equal(parkedJet.driverId, 1);
  assert.ok(jetEvents.some((e) => e.kind === 'enter-vehicle' && e.vehicleId === parkedJet.id));
});
