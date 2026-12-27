import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CRASH } from './crash-injury.ts';
import { crashScale, ejectDriver, EJECT, launchEjection } from './ejection.ts';
import { createCoastlineSim } from './game.ts';
import { BTN } from './input.ts';

test('a severe frontal stop releases the driver and returns to real time with control after the fall', () => {
  const sim = createCoastlineSim();
  const [a, b] = sim.vehicles;
  assert.ok(a && b);
  sim.bots.length = sim.police.cops.length = 0;
  const p = sim.primaryHuman().player;
  const { hp, shield } = p;
  Object.assign(a.car, { x: 2, z: 176, yaw: 0, vx: 0, vz: 38, speed: 38, forwardSpeed: 38 });
  Object.assign(b.car, { x: 2, z: 194, yaw: Math.PI, vx: 0, vz: 0, speed: 0, forwardSpeed: 0 });
  a.air.y = b.air.y = 0;
  const step = () => sim.step(new Map([[1, { b: BTN.ACTIVE, yaw: 0, pitch: 0 }]]));
  for (let i = 0; i < sim.tickHz && !p.ragdoll; i++) step();
  assert.ok(p.ragdoll?.ejected && a.car.structure?.glass);
  assert.equal(a.driverId, null);
  assert.equal(p.mode.kind, 'on-foot');
  assert.equal(crashScale(p), EJECT.scale);
  const injuries = p.ragdoll.injuries;
  assert.ok(injuries && injuries.windshield > 0);
  assert.equal(p.hp, hp - injuries.windshield);
  let rest = 0;
  for (let i = 0; i < sim.tickHz * 7 && p.ragdoll; i++) {
    if (p.grounded && p.vx === 0 && p.vz === 0 && p.ragdoll.timer > CRASH.rise) rest++;
    step();
  }
  assert.ok(rest >= sim.tickHz * CRASH.rest - 1);
  assert.ok(injuries.collision + injuries.landing > 0);
  assert.equal(p.hp, hp - injuries.windshield - injuries.collision - injuries.landing);
  assert.equal(p.shield, shield);
  assert.equal(crashScale(p), 1);
  assert.ok(p.alive && p.grounded && !p.ragdoll);
  assert.ok(Math.hypot(p.x - a.car.x, p.z - a.car.z) > 3);
});

test('braking, side impacts and low speed nose contact leave the driver in control', () => {
  const sim = createCoastlineSim();
  const p = sim.primaryHuman().player, v = sim.vehicles[0];
  assert.ok(v?.car.structure);
  Object.assign(v.car, { yaw: 0, vx: 0, vz: 0 });
  for (const [speed, impact, x, z] of [[32, 0, 0, 1], [32, 25, 1, 0], [12, 18, 0, 1], [30, 18, 0, -1]] as const) {
    v.car.structure.speedBefore = speed;
    Object.assign(v.car, { impact, impactNx: x, impactNz: z });
    assert.equal(ejectDriver(v, p), false);
    assert.equal(p.mode.kind, 'driving');
    assert.equal(crashScale(p), 1);
  }
});

test('lethal ejection damage preserves the fall and records one elimination', () => {
  const sim = createCoastlineSim({ startInCar: false });
  sim.bots.length = sim.police.cops.length = 0;
  const p = sim.primaryHuman().player;
  p.hp = 15;
  p.shield = 100;
  launchEjection(p, -1, 22, 34);
  const fall = p.ragdoll;
  const events = sim.step(new Map());
  assert.equal(p.hp, 0);
  assert.equal(p.shield, 100);
  assert.equal(p.alive, false);
  assert.equal(p.ragdoll, fall);
  assert.equal(crashScale(p), 1);
  assert.equal(events.filter(e => e.kind === 'kill' && e.killerName === 'Vehicle crash').length, 1);
  assert.equal(sim.step(new Map()).some(e => e.kind === 'kill'), false);
});
