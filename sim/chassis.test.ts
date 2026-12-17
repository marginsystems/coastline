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

test('severe nose impact launches a 3D ballistic hood that rises, tumbles, bounces, and settles deterministically', () => {
  const run = () => {
    const car = createCoastlineSim().vehicles[0]?.car;
    assert.ok(car?.structure);
    const f = car.structure;
    car.x = 0;
    car.z = 100;
    car.yaw = 0;
    car.vx = 0;
    car.vz = 18;
    car.speed = 18;
    car.forwardSpeed = 18;
    strikeBody(car, 36, 0, 1);
    strikeBody(car, 36, 0, 1);
    let peakY = 0;
    let bounced = false;
    let prevVy = 0;
    for (let i = 0; i < 240; i++) {
      stepChassis(f, 18, 1 / 60, car, 0);
      const hood = f.debris.hood;
      if (!hood) continue;
      peakY = Math.max(peakY, hood.y);
      const vy = hood.vy ?? 0;
      if (prevVy < -1 && vy > 0) bounced = true;
      prevVy = vy;
    }
    const hood = f.debris.hood;
    assert.ok(hood && f.debris.nose);
    return {
      peakY,
      bounced,
      endX: hood.x,
      endY: hood.y,
      endZ: hood.z,
      endPitch: hood.pitch ?? 0,
      endYaw: hood.yaw,
    };
  };
  const first = run();
  const second = run();
  assert.deepEqual(first, second);
  assert.ok(first.peakY > 1.8, `detached hood should launch well above the car, peaked at ${first.peakY}`);
  assert.equal(first.bounced, true, 'detached hood should bounce on asphalt impact');
  assert.ok(Math.abs(first.endY - CHASSIS.debrisGroundClear) < 0.05, 'detached hood settles on asphalt');
  assert.ok(Math.abs(first.endPitch) > 0.5, 'detached hood tumbles in pitch');
});

test('hood detached while airborne spawns from car height and settles on terrain ground', () => {
  const car = createCoastlineSim().vehicles[0]?.car;
  assert.ok(car?.structure);
  const f = car.structure;
  car.x = 0;
  car.z = 100;
  car.yaw = 0;
  car.vx = 0;
  car.vz = 14;
  car.speed = 14;
  car.forwardSpeed = 14;
  strikeBody(car, 36, 0, 1);
  strikeBody(car, 36, 0, 1);
  stepChassis(f, 14, 1 / 60, car, 0, true, 3.5);
  const launched = f.debris.hood;
  assert.ok(launched && launched.y > 4.0, 'hood detached mid-air starts at airborne car height');
  for (let i = 0; i < 300; i++) stepChassis(f, 14, 1 / 60, car, 0, true, 3.5);
  assert.ok(Math.abs((f.debris.hood?.y ?? 99) - CHASSIS.debrisGroundClear) < 0.05, 'airborne detached hood settles on road floor, not airborne height');
});
