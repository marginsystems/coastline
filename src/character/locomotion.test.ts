import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strideTiming } from './eight-way.ts';
import { type ClipGait } from './gait.ts';
import { clipPhase, createStride, headingFor, LOCOMOTION_TUNING, naturalSpeed, tierWeightsFor, type GaitClips } from './locomotion.ts';

const clipGait = (strideLength: number, duration: number, down: number, up: number): ClipGait => ({
  strideLength,
  duration,
  contacts: { L: { down, up, travel: strideLength * 0.4 }, R: { down: (down + 0.5) % 1, up: (up + 0.5) % 1, travel: strideLength * 0.4 } },
});

const CLIPS: GaitClips = {
  walk: clipGait(1.68, 1.03, 0.23, 0.84),
  jog: clipGait(3.16, 0.73, 0.27, 0.68),
  run: clipGait(3.16, 0.73, 0.27, 0.68),
  sprint: clipGait(3.21, 0.53, 0.31, 0.62),
  crouch: clipGait(2.01, 1.0, 0.27, 0.87),
};

const dt = 1 / 60;

test('neutral clips keep zero artificial hip yaw offset across all travel headings', () => {
  for (let a = -Math.PI; a <= Math.PI; a += 0.2) {
    assert.equal(headingFor(a), 0);
  }
});

test('orient-to-travel keeps the locomotion cycle aligned forward while combat strafe tracks relative travel', () => {
  const free = createStride();
  for (let i = 0; i < 20; i++) {
    free.advance(dt, {
      speed: 4.2, travelled: 4.2 * dt, moveYaw: Math.PI / 2, aimYaw: 0, facingYaw: Math.PI / 2,
      orientToTravel: true, crouch: false, sprinting: false, wishing: true,
    }, CLIPS, null);
  }
  assert.ok(Math.abs(free.cycle.x) < 0.05 && free.cycle.z > 0.95);

  const strafe = createStride();
  for (let i = 0; i < 20; i++) {
    strafe.advance(dt, {
      speed: 2.1, travelled: 2.1 * dt, moveYaw: Math.PI / 2, aimYaw: 0, facingYaw: 0,
      orientToTravel: false, crouch: false, sprinting: false, wishing: true, ads: true,
    }, CLIPS, null);
  }
  assert.ok(strafe.cycle.x > 0.9 && Math.abs(strafe.cycle.z) < 0.1);
});

test('a strafe reversal redirects smoothly without rewinding the stride phase', () => {
  const stride = createStride();
  const step = (sign: number) => stride.advance(dt, {
    speed: 2.4, travelled: 2.4 * dt, moveYaw: sign * Math.PI / 2, aimYaw: 0, facingYaw: 0,
    orientToTravel: false, crouch: false, sprinting: false, wishing: true, ads: true,
  }, CLIPS, null);
  step(1);
  assert.ok(stride.cycle.x > 0.9);
  for (let i = 0; i < 20; i++) {
    const phase = stride.phase;
    step(-1);
    assert.ok((stride.phase - phase + 1) % 1 < 0.05);
  }
  assert.ok(stride.cycle.x < -0.5);
});

test('tier weights blend walk into run and sprint by speed and sum to one', () => {
  const slow = tierWeightsFor(CLIPS, naturalSpeed(CLIPS, 'walk'), false, false);
  assert.equal(slow.walk, 1);
  const full = tierWeightsFor(CLIPS, LOCOMOTION_TUNING.runFullAtSpeed, false, false);
  assert.equal(full.run, 1);
  const mid = tierWeightsFor(CLIPS, 2.8, false, false);
  const sum = (mid.walk ?? 0) + (mid.run ?? 0) + (mid.sprint ?? 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
  assert.ok((mid.walk ?? 0) > 0 && (mid.run ?? 0) > 0);
  assert.deepEqual(tierWeightsFor(CLIPS, 2, true, false), { crouch: 1 });
  const sprint = tierWeightsFor(CLIPS, LOCOMOTION_TUNING.sprintFullAtSpeed, false, true);
  assert.equal(sprint.sprint, 1);
});

test('stride distance and contact travel interpolate between walk and run cycles', () => {
  for (const heading of [0, Math.PI / 2, -Math.PI * 3 / 4]) {
    const walk = strideTiming(heading, { walk: 1 }), run = strideTiming(heading, { run: 1 });
    const half = strideTiming(heading, { walk: 0.5, run: 0.5 });
    assert.ok(Math.abs(half.length - (walk.length + run.length) / 2) < 1e-9);
    assert.ok(Math.abs(half.duty * half.length - (walk.duty * walk.length + run.duty * run.length) / 2) < 1e-9);
  }
});

test('clip phase aligns every clip on its own left touchdown at stride phase zero', () => {
  assert.ok(Math.abs(clipPhase(CLIPS, 'walk', 0) - CLIPS.walk.contacts.L.down) < 1e-9);
  assert.ok(Math.abs(clipPhase(CLIPS, 'sprint', 0) - CLIPS.sprint.contacts.L.down) < 1e-9);
});

test('the stride advances by distance travelled over stride length in every direction', () => {
  for (const moveYaw of [0, Math.PI / 2, Math.PI]) {
    const stride = createStride();
    const speed = 4.2;
    stride.advance(dt, { speed, travelled: speed * dt, moveYaw, aimYaw: 0, facingYaw: 0, orientToTravel: false, crouch: false, sprinting: false, wishing: true }, CLIPS, null);
    const before = stride.phase;
    stride.advance(dt, { speed, travelled: speed * dt, moveYaw, aimYaw: 0, facingYaw: 0, orientToTravel: false, crouch: false, sprinting: false, wishing: true }, CLIPS, null);
    const step = (((stride.phase - before) % 1) + 1.5) % 1 - 0.5;
    assert.ok(Math.abs(stride.cycle.z - Math.cos(moveYaw)) < 1e-6);
    assert.ok(Math.abs(Math.abs(step) - (speed * dt) / stride.strideLength) < 1e-9);
    assert.ok(step > 0);
  }
});

test('a fresh stride starts with the left foot planted in its contact window', () => {
  for (const hz of [22, 60]) {
    for (const lead of [-0.3, 0, 0.3]) {
      const stride = createStride();
      const stance = { L: { x: 0, z: lead }, R: { x: 0, z: -lead } };
      stride.advance(1 / hz, {
        speed: 4.2, travelled: 4.2 / hz, moveYaw: 0, aimYaw: 0, facingYaw: 0,
        orientToTravel: true, crouch: false, sprinting: false, wishing: true,
      }, CLIPS, { stand: stance, crouch: stance });
      assert.equal(stride.contact.L, true);
      assert.equal(stride.swing.L, -1);
      assert.ok(stride.phase > 0 && stride.phase < stride.cycle.duty);
      const fraction = stride.phase / stride.cycle.duty;
      assert.ok(Math.abs(fraction - (0.5 - Math.sign(lead) * 0.4)) < 1e-6);
    }
  }
});

test('holding a key against a wall settles the stride to idle once the brief hold runs out', () => {
  const stride = createStride();
  const step = (speed: number): void => stride.advance(dt, { speed, travelled: speed * dt, moveYaw: 0, aimYaw: 0, facingYaw: 0, orientToTravel: true, crouch: false, sprinting: false, wishing: true }, CLIPS, null);
  for (let i = 0; i < 30; i++) step(4.2);
  step(0);
  assert.equal(stride.move, 1);
  for (let i = 0; i < 30; i++) step(0);
  assert.equal(stride.move, 0);
});

test('short indoor clips are clamped to realistic human cadence instead of spinning legs at cartoon speed', () => {
  const shortClips: GaitClips = {
    walk: clipGait(1.2, 1.3, 0.2, 0.8),
    jog: clipGait(1.33, 0.8, 0.25, 0.7),
    run: clipGait(1.33, 0.8, 0.25, 0.7),
    sprint: clipGait(2.1, 0.5, 0.3, 0.6),
    crouch: clipGait(1.1, 1.0, 0.2, 0.8),
  };
  const stride = createStride();
  stride.advance(dt, { speed: 4.7, travelled: 4.7 * dt, moveYaw: 0, aimYaw: 0, facingYaw: 0, orientToTravel: true, crouch: false, sprinting: false, wishing: true }, shortClips, null);
  const before = stride.phase;
  stride.advance(dt, { speed: 4.7, travelled: 4.7 * dt, moveYaw: 0, aimYaw: 0, facingYaw: 0, orientToTravel: true, crouch: false, sprinting: false, wishing: true }, shortClips, null);
  const cyclesPerSecond = (((stride.phase - before + 1) % 1)) / dt;
  assert.ok(cyclesPerSecond <= LOCOMOTION_TUNING.maxCadenceRun + 1e-6, `run cadence too fast: ${cyclesPerSecond}`);
  assert.ok(cyclesPerSecond > 1.3, `run cadence too slow: ${cyclesPerSecond}`);
});
