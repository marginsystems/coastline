import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { BTN, type InputFrame } from './input.ts';
import { createCoastlineSim } from './game.ts';
import { mulberry32 } from './rng.ts';
import { WEAPONS } from './weapons.ts';

test('default freeroam starts straight inside the Malibu coupe and exits cleanly on interact', () => {
  const sim = createCoastlineSim({ seed: 4242 });
  assert.equal(sim.primaryHuman().player.mode.kind, 'driving');
  const map = new Map<number, InputFrame>();
  map.set(1, { b: BTN.ACTIVE | BTN.INTERACT_P, yaw: 0, pitch: 0 });
  sim.step(map);
  assert.equal(sim.primaryHuman().player.mode.kind, 'exiting-vehicle');
  for (let i = 0; i < sim.tickHz * 2; i++) {
    map.set(1, { b: BTN.ACTIVE, yaw: 0, pitch: 0 });
    sim.step(map);
    if (sim.primaryHuman().player.mode.kind === 'on-foot') break;
  }
  assert.equal(sim.primaryHuman().player.mode.kind, 'on-foot');
});

test('rifle recoil accumulates during a burst and recovers to the same aim after release', () => {
  const sim = createCoastlineSim({ seed: 4242, startInCar: false });
  sim.bots.length = 0;
  const human = sim.primaryHuman();
  const frame: InputFrame = { b: BTN.ACTIVE | BTN.FIRE, yaw: 0.35, pitch: 0.02 };
  const frames = new Map([[1, frame]]);
  let fired = 0, peak = 0;
  for (let i = 0; i < sim.tickHz * 1.25; i++) {
    fired += sim.step(frames).filter((event) => event.kind === 'shot' && event.actorId === 1).length;
    peak = Math.max(peak, human.recoilPitch);
  }
  assert.ok(fired >= 8);
  assert.ok(peak > WEAPONS.ar.recoilUp * 1.3 && peak < WEAPONS.ar.recoilUp * 3);

  frames.set(1, { ...frame, b: BTN.ACTIVE });
  for (let i = 0; i < sim.tickHz; i++) sim.step(frames);
  assert.ok(human.recoilPitch < 0.0001 && Math.abs(human.recoilYaw) < 0.0001);
  assert.ok(Math.abs(human.player.yaw - frame.yaw) < 1e-7);
  assert.equal(human.player.pitch, frame.pitch);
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
    for (let i = 0; i < sim.tickHz * 8; i++) {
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

    for (let i = 0; i < sim.tickHz * 3 && coupe.car.speed > 5; i++) {
      map.set(1, { b: BTN.ACTIVE | BTN.BACK, yaw: 0, pitch: 0 });
      sim.step(map);
    }
    map.set(1, { b: BTN.ACTIVE | BTN.INTERACT_P, yaw: 0, pitch: 0 });
    sim.step(map);
    const stopping = sim.primaryHuman().player.mode;
    assert.ok(stopping.kind === 'driving' && stopping.stopping !== undefined, 'a slow exit brakes the car before the door opens');

    let exited = false;
    for (let i = 0; i < sim.tickHz * 4; i++) {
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

const REPLAYS = [{ seed: 7, hash: '960b30f9' }, { seed: 4242, hash: 'fa63cbc2' }, { seed: 90210, hash: '634cb30f' }] as const;

for (const { seed, hash } of REPLAYS) {
  test(`seed ${seed} replays 2000 steps of driving and walking to the recorded state`, async () => {
    await RAPIER.init();
    const sim = createCoastlineSim({ seed, RAPIER });
    sim.bots.length = 0;
    const walker = sim.addHuman(2, 'Walker');
    const turns = mulberry32(seed);
    let steer = 0, wander = 0;
    for (let i = 0; i < 2000; i++) {
      if (i % 45 === 0) { steer = turns(); wander = turns() * 6 - 3; }
      const driving = BTN.ACTIVE | (i % 500 > 420 ? BTN.BACK : BTN.FWD) | (steer < 0.3 ? BTN.LEFT : steer > 0.7 ? BTN.RIGHT : 0);
      const walking = BTN.ACTIVE | BTN.FWD | (steer < 0.5 ? BTN.SPRINT : 0) | (i % 160 === 0 ? BTN.JUMP : 0);
      sim.step(new Map([[1, { b: driving, yaw: 0, pitch: 0 }], [2, { b: walking, yaw: wander, pitch: 0 }]]));
      assert.ok(walker.player.alive);
    }
    assert.equal(sim.hash(), hash);
  });
}
