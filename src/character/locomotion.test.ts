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
  walk: clipGait(1.35, 1.33, 0.1, 0.55),
  jog: clipGait(5.7, 0.93, 0.03, 0.18),
  sprint: clipGait(5.9, 0.67, 0.98, 0.2),
  crouch: clipGait(1.47, 2, 0.82, 0.3),
};

const dt = 1 / 60;

test('side steps open the hips toward travel without turning the player broadside', () => {
  assert.ok(headingFor(Math.PI / 2) > 0);
  assert.equal(headingFor(-Math.PI / 2), -headingFor(Math.PI / 2));
  assert.ok(Math.abs(headingFor(Math.PI)) < 1e-9);
  for (let a = -Math.PI; a <= Math.PI; a += 0.05) {
    assert.ok(Math.abs(headingFor(a)) <= LOCOMOTION_TUNING.maxLegsOffAimRadians);
    if (Math.abs(a) >= Math.PI / 2) assert.ok(Math.abs(headingFor(a)) < Math.PI / 6);
  }
});

test('forward diagonals point both knees down the lane and mirror across the aim line', () => {
  const diagonal = Math.PI / 4;
  assert.ok(Math.abs(headingFor(diagonal) - diagonal) < 0.09);
  assert.equal(headingFor(-diagonal), -headingFor(diagonal));
});

test('a reversal redirects the stride without rewinding the animation', () => {
  const stride = createStride();
  const run = (sign: number) => stride.advance(dt, {
    speed: 5, travelled: 5 * dt, moveYaw: sign * Math.PI / 2, aimYaw: 0, crouch: false, sprinting: false, wishing: true,
  }, CLIPS, null);
  run(1);
  assert.ok(stride.cycle.x > 0.9);
  for (let i = 0; i < 15; i++) {
    const phase = stride.phase;
    run(-1);
    assert.ok((stride.phase - phase + 1) % 1 < 0.05);
  }
  assert.ok(stride.cycle.x < -0.9);
  assert.ok(stride.legsOffset < 0);
});

test('tier weights blend walk into jog by speed and sum to one', () => {
  const slow = tierWeightsFor(CLIPS, naturalSpeed(CLIPS, 'walk'), false, false);
  assert.equal(slow.walk, 1);
  const full = tierWeightsFor(CLIPS, LOCOMOTION_TUNING.jogFullAtSpeed, false, false);
  assert.equal(full.jog, 1);
  const mid = tierWeightsFor(CLIPS, 3.4, false, false);
  const sum = (mid.walk ?? 0) + (mid.jog ?? 0) + (mid.sprint ?? 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
  assert.ok((mid.walk ?? 0) > 0 && (mid.jog ?? 0) > 0);
  assert.deepEqual(tierWeightsFor(CLIPS, 3, true, false), { crouch: 1 });
  const sprint = tierWeightsFor(CLIPS, LOCOMOTION_TUNING.sprintFullAtSpeed, false, true);
  assert.equal(sprint.sprint, 1);
});

test('stride distance and contact travel interpolate between directional walk and jog cycles', () => {
  for (const heading of [0, Math.PI / 2, -Math.PI * 3 / 4]) {
    const walk = strideTiming(heading, { walk: 1 }), jog = strideTiming(heading, { jog: 1 });
    const half = strideTiming(heading, { walk: 0.5, jog: 0.5 });
    assert.ok(Math.abs(half.length - (walk.length + jog.length) / 2) < 1e-9);
    assert.ok(Math.abs(half.duty * half.length - (walk.duty * walk.length + jog.duty * jog.length) / 2) < 1e-9);
  }
});

test('clip phase puts every clip on its own left touchdown at stride phase zero', () => {
  assert.ok(Math.abs(clipPhase(CLIPS, 'walk', 0) - CLIPS.walk.contacts.L.down) < 1e-9);
  assert.ok(Math.abs(clipPhase(CLIPS, 'sprint', 0) - CLIPS.sprint.contacts.L.down) < 1e-9);
});

test('the stride advances by the distance travelled over the stride length in every direction', () => {
  for (const moveYaw of [0, Math.PI / 2, Math.PI]) {
    const stride = createStride();
    const speed = 4.6;
    stride.advance(dt, { speed, travelled: speed * dt, moveYaw, aimYaw: 0, crouch: false, sprinting: false, wishing: true }, CLIPS, null);
    const before = stride.phase;
    stride.advance(dt, { speed, travelled: speed * dt, moveYaw, aimYaw: 0, crouch: false, sprinting: false, wishing: true }, CLIPS, null);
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
        speed: 5.4, travelled: 5.4 / hz, moveYaw: 0, aimYaw: 0, crouch: false, sprinting: false, wishing: true,
      }, CLIPS, { stand: stance, crouch: stance });
      assert.equal(stride.contact.L, true);
      assert.equal(stride.swing.L, -1);
      assert.ok(stride.phase > 0 && stride.phase < stride.cycle.duty);
      const fraction = stride.phase / stride.cycle.duty;
      assert.ok(Math.abs(fraction - (0.5 - Math.sign(lead) * 0.4)) < 1e-6);
    }
  }
});

test('holding a key against a wall settles the stride to idle once the brief reversal hold runs out', () => {
  const stride = createStride();
  const step = (speed: number): void => stride.advance(dt, { speed, travelled: speed * dt, moveYaw: 0, aimYaw: 0, crouch: false, sprinting: false, wishing: true }, CLIPS, null);
  for (let i = 0; i < 30; i++) step(5.4);
  step(0);
  assert.equal(stride.move, 1);
  for (let i = 0; i < 30; i++) step(0);
  assert.equal(stride.move, 0);
});
