import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { CAR_EXIT, requestCarExit, stoppingFrame } from './car-exit.ts';
import { DT } from './clock.ts';
import { createCoastlineSim } from './game.ts';
import { BTN, type InputFrame } from './input.ts';
import type { PlayerMode, PlayerState } from './player.ts';
import { driverDoorWorld, driverSeatWorld } from './vehicles.ts';

const modeKind = (p: PlayerState): PlayerMode['kind'] => p.mode.kind;

function cruising(speed: number, physics = false) {
  const sim = createCoastlineSim(physics ? { seed: 4242, RAPIER } : { seed: 4242 });
  sim.bots.length = sim.police.cops.length = 0;
  const human = sim.primaryHuman();
  const p = human.player;
  const v = sim.vehicles.find((cand) => p.mode.kind === 'driving' && cand.id === p.mode.vehicleId);
  assert.ok(v);
  Object.assign(v.car, { x: 2, z: 176, yaw: 0, vx: 0, vz: speed, speed, forwardSpeed: speed });
  const frames = new Map<number, InputFrame>([[1, { b: BTN.ACTIVE, yaw: 0, pitch: 0 }]]);
  const step = (b = 0) => {
    frames.set(1, { b: BTN.ACTIVE | b, yaw: 0, pitch: 0 });
    return sim.step(frames);
  };
  step(BTN.FWD);
  Object.assign(v.car, { vx: 0, vz: speed, speed, forwardSpeed: speed });
  return { sim, p, v, step };
}

test('a slow exit brakes the car to rest, then opens the door without a jump', () => {
  const { sim, p, v, step } = cruising(6);
  step(BTN.INTERACT_P);
  assert.ok(p.mode.kind === 'driving' && p.mode.stopping !== undefined);
  assert.equal(v.driverId, 1);
  let last = { x: p.x, z: p.z };
  let exitAt: { x: number; z: number } | null = null;
  let maxStep = 0;
  for (let i = 0; i < sim.tickHz * 6 && modeKind(p) !== 'on-foot'; i++) {
    const before = v.car.speed;
    step();
    assert.ok(v.car.forwardSpeed > -0.05, `braking must never reverse the car, got ${v.car.forwardSpeed}`);
    const moved = Math.hypot(p.x - last.x, p.z - last.z);
    maxStep = Math.max(maxStep, moved);
    assert.ok(moved <= before * DT + 0.06, `player jumped ${moved} m in one tick at ${before} m/s`);
    last = { x: p.x, z: p.z };
    if (modeKind(p) === 'exiting-vehicle' && !exitAt) {
      assert.ok(v.car.speed <= CAR_EXIT.restSpeed, `door opened at ${v.car.speed} m/s`);
      exitAt = { x: v.car.x, z: v.car.z };
    }
  }
  assert.ok(exitAt, 'the normal exit must play after the stop');
  assert.equal(modeKind(p), 'on-foot');
  assert.equal(p.ragdoll, null);
  assert.ok(Math.hypot(v.car.x - exitAt.x, v.car.z - exitAt.z) < 0.05, 'the car stays put while the driver climbs out');
  assert.ok(maxStep > 0);
});

test('pressing exit again while the car is braking keeps the driver in the seat', () => {
  const { p, v, step } = cruising(6);
  step(BTN.INTERACT_P);
  assert.ok(p.mode.kind === 'driving' && p.mode.stopping !== undefined);
  step(BTN.INTERACT_P);
  assert.deepEqual(p.mode, { kind: 'driving', vehicleId: v.id });
  assert.equal(v.driverId, 1);
});

test('a fast exit bails out through the driver door into a ragdoll carrying the car velocity', () => {
  const { sim, p, v, step } = cruising(22);
  const seat = driverSeatWorld(v);
  const door = driverDoorWorld(v, sim.world);
  const carBefore = { x: v.car.x, z: v.car.z };
  const events = step(BTN.INTERACT_P);
  assert.ok(events.some((e) => e.kind === 'exit-vehicle'));
  assert.equal(p.mode.kind, 'on-foot');
  assert.equal(v.driverId, null);
  assert.ok(p.ragdoll && !p.ragdoll.ejected);
  const travelled = Math.hypot(p.x - seat.x, p.z - seat.z);
  assert.ok(Math.abs(travelled - Math.hypot(p.vx, p.vz) * DT) < 0.02, `the bail tick moves the body one tick from the seat, moved ${travelled}`);
  const carMoved = Math.hypot(v.car.x - carBefore.x, v.car.z - carBefore.z);
  const ahead = (p.x - seat.x) * Math.sin(v.car.yaw) + (p.z - seat.z) * Math.cos(v.car.yaw);
  assert.ok(Math.abs(ahead - carMoved) < 0.03, `the body keeps pace with the car on the bail tick: ${ahead} vs ${carMoved}`);
  assert.ok(v.coasting && v.doorHold > 0, 'the empty car coasts with its door swung open');
  const forward = p.vx * Math.sin(v.car.yaw) + p.vz * Math.cos(v.car.yaw);
  assert.ok(Math.abs(forward - 22) < 0.6, `carried forward speed ${forward}`);
  const side = Math.sign((door.x - seat.x) * Math.cos(v.car.yaw) - (door.z - seat.z) * Math.sin(v.car.yaw));
  const outward = side * (p.vx * Math.cos(v.car.yaw) - p.vz * Math.sin(v.car.yaw));
  assert.ok(Math.abs(outward - CAR_EXIT.bailPush) < 0.6, `outward push ${outward}`);

  let last = { x: p.x, z: p.z };
  let carSpeed = v.car.speed;
  let landedApart = false;
  for (let i = 0; i < sim.tickHz * 8 && (p.ragdoll || !landedApart); i++) {
    step();
    const moved = Math.hypot(p.x - last.x, p.z - last.z);
    assert.ok(moved <= (22 + CAR_EXIT.bailPush) * DT + 0.05, `ragdoll jumped ${moved} m in one tick`);
    last = { x: p.x, z: p.z };
    assert.ok(carSpeed - v.car.speed < 1.2, `empty car lost ${carSpeed - v.car.speed} m/s in one tick`);
    carSpeed = v.car.speed;
    if (i === Math.round(sim.tickHz * 0.5)) assert.ok(v.car.speed > 19, `empty car must coast, got ${v.car.speed}`);
    if (!p.ragdoll) landedApart = true;
  }
  assert.equal(p.ragdoll, null);
  assert.ok(p.alive && p.grounded);
  assert.equal(p.mode.kind, 'on-foot');
});

test('an exit request at rest keeps the parked exit', () => {
  const { sim, p, v } = cruising(0);
  Object.assign(v.car, { vx: 0, vz: 0, speed: 0, forwardSpeed: 0 });
  assert.equal(requestCarExit(1, p, v, sim.world, []), 'exit');
  assert.equal(p.mode.kind, 'exiting-vehicle');
});

test('the stopping pedal brakes forward, brakes reverse and holds at rest', () => {
  const { v } = cruising(0);
  const frame: InputFrame = { b: BTN.ACTIVE | BTN.FWD | BTN.LEFT, yaw: 0, pitch: 0 };
  v.car.forwardSpeed = 5;
  assert.equal(stoppingFrame(v, frame).b, BTN.ACTIVE | BTN.LEFT | BTN.BACK);
  v.car.forwardSpeed = -3;
  assert.equal(stoppingFrame(v, frame).b, BTN.ACTIVE | BTN.LEFT | BTN.FWD);
  v.car.forwardSpeed = 0.2;
  assert.equal(stoppingFrame(v, frame).b, BTN.ACTIVE | BTN.LEFT | BTN.JUMP);
});

test('the empty car coasts on the Rapier vehicle path and stops coasting once driven', async () => {
  await RAPIER.init();
  const { sim, v, step } = cruising(22, true);
  try {
    step(BTN.INTERACT_P);
    assert.equal(v.driverId, null);
    for (let i = 0; i < sim.tickHz; i++) step();
    assert.ok(v.car.speed > 17, `a bailed car must roll on, not brake hard: ${v.car.speed} m/s after 1 s`);
    assert.ok(v.coasting);
    v.driverId = 99;
    step();
    assert.equal(v.coasting, false);
  } finally {
    sim.world.phys?.dispose();
  }
});

test('a car that cannot brake hands a moving driver to the ragdoll instead of the parked exit', () => {
  for (const setup of ['wrecked', 'airborne'] as const) {
    const { sim, p, v } = cruising(5);
    if (setup === 'wrecked') v.hp = 0;
    else v.air.airborne = true;
    assert.equal(requestCarExit(1, p, v, sim.world, []), 'bailout', setup);
    assert.ok(p.ragdoll && p.mode.kind === 'on-foot', setup);
  }
});
