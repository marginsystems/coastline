import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BTN, type InputFrame } from './input.ts';
import { createCoastlineSim } from './game.ts';

test('default freeroam starts straight inside the Malibu coupe and exits cleanly on interact', () => {
  const sim = createCoastlineSim({ seed: 4242 });
  assert.equal(sim.primaryHuman().player.mode.kind, 'driving');
  const map = new Map<number, InputFrame>();
  map.set(1, { b: BTN.ACTIVE | BTN.INTERACT_P, yaw: 0, pitch: 0 });
  sim.step(map);
  assert.equal(sim.primaryHuman().player.mode.kind, 'exiting-vehicle');
  for (let i = 0; i < 120; i++) {
    map.set(1, { b: BTN.ACTIVE, yaw: 0, pitch: 0 });
    sim.step(map);
    if (sim.primaryHuman().player.mode.kind === 'on-foot') break;
  }
  assert.equal(sim.primaryHuman().player.mode.kind, 'on-foot');
});

test('player boards car via approach/seat choreography, drives, exits cleanly, and drops into BR deterministically', () => {
  const runScenario = (): string => {
    const sim = createCoastlineSim({ seed: 4242, initialMode: 'freeroam', startInCar: false });
    const p = sim.primaryHuman().player;
    const coupe = sim.vehicles[0];
    assert.ok(coupe);
    p.x = coupe.car.x + 2.2;
    p.z = coupe.car.z;

    const map = new Map<number, InputFrame>();
    map.set(1, { b: BTN.ACTIVE | BTN.INTERACT_P, yaw: 0, pitch: 0 });
    sim.step(map);
    assert.equal(sim.primaryHuman().player.mode.kind, 'entering-vehicle');

    let entered = false;
    for (let i = 0; i < 160; i++) {
      map.set(1, { b: BTN.ACTIVE, yaw: 0, pitch: 0 });
      const evts = sim.step(map);
      if (evts.some((e) => e.kind === 'enter-vehicle')) entered = true;
      if (sim.primaryHuman().player.mode.kind === 'driving') break;
    }
    assert.ok(entered, 'expected enter-vehicle event after boarding animation');
    assert.equal(sim.primaryHuman().player.mode.kind, 'driving');

    for (let i = 0; i < 140; i++) {
      map.set(1, { b: BTN.ACTIVE | BTN.FWD | BTN.SPRINT, yaw: 0, pitch: 0 });
      sim.step(map);
    }
    assert.ok(coupe.car.speed > 10, `expected speed > 10, got ${coupe.car.speed}`);

    map.set(1, { b: BTN.ACTIVE | BTN.INTERACT_P, yaw: 0, pitch: 0 });
    sim.step(map);
    assert.equal(sim.primaryHuman().player.mode.kind, 'exiting-vehicle');

    let exited = false;
    for (let i = 0; i < 120; i++) {
      map.set(1, { b: BTN.ACTIVE, yaw: 0, pitch: 0 });
      const evts = sim.step(map);
      if (evts.some((e) => e.kind === 'exit-vehicle')) exited = true;
      if (sim.primaryHuman().player.mode.kind === 'on-foot') break;
    }
    assert.ok(exited, 'expected exit-vehicle event after exit animation');
    assert.equal(sim.primaryHuman().player.mode.kind, 'on-foot');

    map.set(1, { b: BTN.ACTIVE, yaw: 0, pitch: 0, cmd: { kind: 'join-br' } });
    const brEvents = sim.step(map);
    assert.ok(brEvents.some((e) => e.kind === 'mode' && e.mode === 'br'));
    assert.equal(sim.mode, 'br');
    assert.equal(p.chute, 'dive');
    assert.ok(sim.bots.length === 12);

    for (let i = 0; i < 180; i++) {
      map.set(1, { b: BTN.ACTIVE | BTN.FWD, yaw: 0.4, pitch: -0.2 });
      sim.step(map);
    }
    return sim.hash();
  };

  const hashA = runScenario();
  const hashB = runScenario();
  assert.equal(hashA, hashB, 'simulation must be bit-for-bit deterministic');
});
