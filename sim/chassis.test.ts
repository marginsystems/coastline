import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHASSIS, createChassis, stepChassis, strikeBody, strikeBodyAt, wheelAt } from './chassis.ts';
import { createCoastlineSim } from './game.ts';
import { resolveVehicleContacts } from './vehicles.ts';
import { VEHICLES } from './world/vehicle-contact.ts';

test('pressure bleeds from the selected wheel, while window and door hits leave tyres intact on all models', () => {
  const car = createCoastlineSim().vehicles[0]?.car;
  assert.ok(car);
  for (const kind of ['coupe', 'sedan', 'ambulance', 'cruiser'] as const) {
    const f = createChassis(kind), spec = VEHICLES[kind];
    strikeBodyAt(f, spec.halfWidth, 1.1, 1.32, 28);
    strikeBodyAt(f, spec.halfWidth, 0.33, 0, 28);
    assert.ok(f.wheels.every((w) => !w.punctured));
    strikeBodyAt(f, -spec.halfWidth, 0.29, 1.29, 28);
    const wheel = wheelAt(f, -1, 1);
    assert.ok(wheel?.punctured);
    assert.equal(wheel.pressure, 1);
    stepChassis(f, 8, 0.35, car, 0);
    assert.ok(wheel.pressure < 1 && wheel.pressure > 0);
    stepChassis(f, 8, 1, car, 0);
    assert.equal(wheel.pressure, 0);
    assert.ok(f.wheels.filter((w) => w !== wheel).every((w) => w.pressure === 1));
  }
});

test('an offset collision spins and damages both cars while transferring linear momentum', () => {
  const [a, b] = createCoastlineSim().vehicles;
  assert.ok(a && b);
  Object.assign(a.car, { x: 2.85, z: 170, yaw: 0, speed: 34, vx: 0, vz: 34 });
  Object.assign(b.car, { x: 2, z: 174.48, yaw: Math.PI, speed: 0, vx: 0, vz: 0 });
  a.air.y = b.air.y = 0;
  resolveVehicleContacts([a, b]);
  const ma = VEHICLES[a.kind].mass, mb = VEHICLES[b.kind].mass;
  assert.ok(Math.abs(a.car.vz * ma + b.car.vz * mb - 34 * ma) < 0.01);
  assert.ok(b.car.speed > 10 && a.car.speed < 30);
  for (const v of [a, b]) {
    assert.ok(Math.abs(v.car.yawRate) > 0);
    const f = v.car.structure;
    assert.ok(f && f.crush.nose > 0 && f.crush.tail === 0);
    assert.equal(f.wheels.filter((w) => w.toe !== 0).length, 1);
  }
});

test('rear bumper buckles and drags before detaching in world space', () => {
  const car = createCoastlineSim().vehicles[0]?.car;
  assert.ok(car?.structure);
  const f = car.structure;
  car.yaw = 0;
  strikeBody(car, 18, 0, -1);
  const first = f.crush.tail;
  assert.ok(first > CHASSIS.drag && first < CHASSIS.release);
  for (let i = 0; i < 80; i++) stepChassis(f, 12, 1 / 60, car, 0);
  assert.ok(f.crush.tail > first && !Object.hasOwn(f.debris, 'tail'));
  strikeBody(car, 19, 0, -1);
  stepChassis(f, 12, 1 / 60, car, 0);
  assert.ok(f.debris.tail);
  const start = f.debris.tail.z;
  car.z += 24;
  stepChassis(f, 12, 1 / 60, car, 0);
  assert.ok(Math.abs(f.debris.tail.z - start) < 1);
  assert.equal(f.crush.nose, 0);
});
