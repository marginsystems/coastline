import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDriftScore, DRIFT_SCORE, settleDriftScore, stepDriftScore } from './drift-score.ts';
import { createCoastlineSim } from './game.ts';
import { BTN, type InputFrame } from './input.ts';

test('settleDriftScore banks active drifts cleanly and fails drifts on abort without leaving stale state', () => {
  const score = createDriftScore();
  assert.equal(settleDriftScore(score, true), null);

  stepDriftScore(score, { slip: 0.6, speed: 22, onRoad: true, grounded: true, impact: 0 }, 1.2);
  assert.equal(score.active, true);
  assert.ok(score.current > 100);

  const banked = settleDriftScore(score, true);
  assert.ok(banked && banked.kind === 'bank');
  assert.equal(banked.best, true);
  assert.equal(score.active, false);
  assert.equal(score.current, 0);
  assert.equal(score.total, banked.points);
  assert.equal(score.best, banked.points);

  stepDriftScore(score, { slip: -0.5, speed: 20, onRoad: true, grounded: true, impact: 0 }, 1.0);
  assert.equal(score.active, true);
  const failed = settleDriftScore(score, false);
  assert.ok(failed && failed.kind === 'fail' && failed.lost > 50);
  assert.equal(score.active, false);
  assert.equal(score.current, 0);
  assert.equal(score.total, banked.points);
});

test('exiting a car settles an active drift immediately, while wrecking or resetting fails it', () => {
  const sim = createCoastlineSim({ seed: 4242, startInCar: true });
  const h = sim.primaryHuman();
  const car = sim.vehicles[0];
  assert.ok(car);

  h.drift.active = true;
  h.drift.current = 800;
  h.drift.multiplier = 2;
  h.drift.grace = DRIFT_SCORE.graceSeconds;
  const cashBefore = h.cash;

  const frames = new Map<number, InputFrame>();
  frames.set(1, { b: BTN.ACTIVE | BTN.INTERACT_P, yaw: h.player.yaw, pitch: 0 });
  const exitEvents = sim.step(frames);
  assert.equal(h.drift.active, false, 'exiting car must clear active drift chain immediately');
  assert.ok(exitEvents.some((e) => e.kind === 'drift-banked' && e.points === 800));
  assert.equal(h.cash, cashBefore + 200);

  const simWreck = createCoastlineSim({ seed: 4242, startInCar: true });
  const hw = simWreck.primaryHuman();
  const cw = simWreck.vehicles[0];
  assert.ok(cw);
  hw.drift.active = true;
  hw.drift.current = 640;
  cw.hp = 0;
  cw.wreckTimer = 10;
  hw.player.mode = { kind: 'on-foot' };
  const wreckEvents = simWreck.step(new Map([[1, { b: BTN.ACTIVE, yaw: 0, pitch: 0 }]]));
  assert.equal(hw.drift.active, false);
  assert.ok(wreckEvents.some((e) => e.kind === 'drift-failed' && e.lost === 640));

  const simReset = createCoastlineSim({ seed: 4242, startInCar: true });
  const hr = simReset.primaryHuman();
  hr.drift.active = true;
  hr.drift.current = 500;
  const resetEvents = simReset.step(new Map([[1, { b: BTN.ACTIVE, yaw: 0, pitch: 0, cmd: { kind: 'reset-car' } }]]));
  assert.equal(hr.drift.active, false);
  assert.ok(resetEvents.some((e) => e.kind === 'drift-failed' && e.lost === 500));
});
