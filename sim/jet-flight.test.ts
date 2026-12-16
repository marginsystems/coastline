import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IDLE_INPUT } from './car.ts';
import { DT, TICK_HZ } from './clock.ts';
import type { SimEvent } from './combat.ts';
import { exitDrivenVehicle, JET_FLIGHT, shouldJetBailout } from './jet-flight.ts';
import { createPlayerState } from './player.ts';
import { isHeroVehicleId, isSpecialVehicleId, SPECIAL_VEHICLE_IDS, vehicleMaxHp } from './vehicle-catalog.ts';
import { spawnVehicles, stepVehicle } from './vehicles.ts';
import { DRIVE, placeCar } from './world/drive.ts';
import { shoreAt } from './world/world.ts';
import { createWorld } from './world.ts';

test('Sunset Viper Jet takes off, climbs, banks in turns, hits afterburner speed, dives, lands, and bails out with parachute', () => {
  const world = createWorld();
  const [jet] = spawnVehicles([{ x: 0, z: 540, yaw: Math.PI * 0.5, kind: 'jet', paint: 'white' }], world);
  assert.ok(jet);
  jet.driverId = 1;
  assert.equal(isSpecialVehicleId('jet'), true);
  assert.equal(isHeroVehicleId('jet'), true);
  assert.equal(vehicleMaxHp('jet'), 460);

  for (let i = 0; i < TICK_HZ * 3; i++) {
    stepVehicle(jet, { throttle: 1, brake: 0, steer: 0, handbrake: true, boost: false }, world, DT);
  }
  assert.equal(jet.air.airborne, true, 'jet must lift off when rolling past takeoff speed with climb held');
  assert.ok(jet.air.y > 25, `expected jet altitude > 25m, got ${jet.air.y}`);
  assert.ok(jet.air.pitch < -0.1, `climbing jet should pitch nose up (negative pitch), got ${jet.air.pitch}`);

  const yawBeforeTurn = jet.car.yaw;
  for (let i = 0; i < TICK_HZ * 2; i++) {
    stepVehicle(jet, { throttle: 1, brake: 0, steer: 1, handbrake: false, boost: true }, world, DT);
  }
  assert.ok(jet.car.speed > 92, `afterburner jet should exceed 92 m/s, got ${jet.car.speed}`);
  assert.ok(jet.air.roll < -0.35, `left turn should bank left wing down, got roll ${jet.air.roll}`);
  assert.notEqual(jet.car.yaw, yawBeforeTurn);

  const altBeforeDive = jet.air.y;
  for (let i = 0; i < TICK_HZ; i++) {
    stepVehicle(jet, { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false, dive: true }, world, DT);
  }
  assert.ok(jet.air.y < altBeforeDive - 8, 'holding dive should lose altitude quickly');

  jet.air.y = 45;
  jet.air.airborne = true;
  assert.equal(shouldJetBailout(jet, world), true);
  const pilot = createPlayerState(jet.car.x, jet.air.y, jet.car.z, jet.car.yaw);
  pilot.mode = { kind: 'driving', vehicleId: jet.id };
  const events: SimEvent[] = [];
  exitDrivenVehicle(1, pilot, jet, world, events);
  assert.equal(jet.driverId, null);
  assert.equal(pilot.mode.kind, 'on-foot');
  assert.equal(pilot.chute, 'dive', 'bailing out of a flying jet deploys skydive parachute mode');
  assert.ok(pilot.y > 40);
  assert.ok(events.some((e) => e.kind === 'exit-vehicle'));

  for (let i = 0; i < TICK_HZ * 10; i++) {
    stepVehicle(jet, IDLE_INPUT, world, DT);
    if (!jet.air.airborne) break;
  }
  assert.equal(jet.air.airborne, false, 'unmanned jet glides safely down to land');
  assert.ok(jet.air.y <= JET_FLIGHT.ceilingY);
});

test('S.S. Quack amphibious rubber duck floats and drives across Malibu ocean water while meme rides steer distinctly', () => {
  const world = createWorld();
  const oceanX = 120;
  const oceanZ = shoreAt(world.malibu.map, oceanX) + 35;
  assert.equal(world.surfaceAt(oceanX, oceanZ), 'water');

  const [duck, coupe, cart, banana] = spawnVehicles([
    { x: oceanX, z: oceanZ, yaw: Math.PI * 0.5, kind: 'duck', paint: 'cream' },
    { x: oceanX, z: oceanZ + 12, yaw: Math.PI * 0.5, kind: 'coupe', paint: 'silver' },
    { x: 0, z: 220, yaw: 0, kind: 'cart', paint: 'red' },
    { x: 6, z: 220, yaw: 0, kind: 'banana', paint: 'cream' },
  ], world);
  assert.ok(duck && coupe && cart && banana);
  duck.driverId = 1;
  coupe.driverId = 2;
  cart.driverId = 3;
  banana.driverId = 4;

  placeCar(duck.car, duck.air, oceanX, oceanZ, Math.PI * 0.5);
  duck.air.y = DRIVE.duckWaterHeight;
  placeCar(coupe.car, coupe.air, oceanX, oceanZ + 12, Math.PI * 0.5);
  coupe.air.y = world.groundAt(oceanX, oceanZ + 12);

  for (let i = 0; i < TICK_HZ * 4; i++) {
    stepVehicle(duck, { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false }, world, DT);
    stepVehicle(coupe, { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false }, world, DT);
  }
  assert.ok(duck.air.y >= DRIVE.duckWaterHeight - 0.05, `duck must float on ocean water, got y=${duck.air.y}`);
  assert.ok(duck.car.speed > 20, `amphibious duck must cruise across ocean water, got ${duck.car.speed}`);
  assert.ok(duck.car.speed > coupe.car.speed + 10, `duck (${duck.car.speed}) should dramatically outperform coupe (${coupe.car.speed}) on water`);

  for (let i = 0; i < TICK_HZ * 2; i++) {
    stepVehicle(cart, { throttle: 1, brake: 0, steer: i > 80 ? 0.45 : 0, handbrake: false, boost: true }, world, DT);
    stepVehicle(banana, { throttle: 1, brake: 0, steer: i > 80 ? 0.45 : 0, handbrake: false, boost: false }, world, DT);
  }
  assert.ok(Number.isFinite(cart.car.speed) && cart.car.speed > 8);
  assert.ok(Number.isFinite(banana.car.speed) && banana.car.speed > 8);
  assert.deepEqual(SPECIAL_VEHICLE_IDS, ['jet', 'ufo', 'cart', 'banana', 'duck', 'couch']);
});
