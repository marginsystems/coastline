import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inContactWindow, type ClipGait } from './gait.ts';
import { clipPhase, createStride, headingFor, LOCOMOTION_TUNING, naturalSpeed, resolveGait, startPhase, tierWeightsFor, type GaitClips, type GaitTable } from './locomotion.ts';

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

const aligned = (g: ClipGait): ClipGait => ({
  ...g,
  contacts: {
    L: { ...g.contacts.L, down: 0, up: (g.contacts.L.up - g.contacts.L.down + 1) % 1 },
    R: { ...g.contacts.R, down: 0.5, up: (g.contacts.R.up - g.contacts.L.down + 1) % 1 },
  },
});

const lerpClip = (a: ClipGait, b: ClipGait, t: number): ClipGait => ({
  ...a,
  strideLength: a.strideLength + (b.strideLength - a.strideLength) * t,
});

const TABLE: GaitTable = {
  clips: CLIPS,
  crouch: aligned(CLIPS.crouch),
  blends: {
    walkJog: Array.from({ length: LOCOMOTION_TUNING.blendSamples }, (_, k) => lerpClip(aligned(CLIPS.walk), aligned(CLIPS.jog), k / (LOCOMOTION_TUNING.blendSamples - 1))),
    jogSprint: Array.from({ length: LOCOMOTION_TUNING.blendSamples }, (_, k) => lerpClip(aligned(CLIPS.jog), aligned(CLIPS.sprint), k / (LOCOMOTION_TUNING.blendSamples - 1))),
  },
};

const dt = 1 / 60;

test('pure strafes from standing keep the forward stride with the legs turned toward travel', () => {
  const left = headingFor(Math.PI / 2, false, 0);
  assert.equal(left.reverse, false);
  assert.ok(Math.abs(left.legsOffset - Math.PI / 2) < 1e-9);
  const right = headingFor(-Math.PI / 2, false, 0);
  assert.equal(right.reverse, false);
  assert.ok(Math.abs(right.legsOffset + Math.PI / 2) < 1e-9);
});

test('backpedal runs the stride in reverse with the legs facing the aim', () => {
  const back = headingFor(Math.PI, false, 0);
  assert.equal(back.reverse, true);
  assert.ok(Math.abs(back.legsOffset) < 1e-9);
  const backLeft = headingFor(Math.PI * 0.75, false, 0);
  assert.equal(backLeft.reverse, true);
  assert.ok(Math.abs(backLeft.legsOffset + Math.PI * 0.25) < 1e-9);
});

test('reversing a strafe keeps the legs where they are and runs the stride backwards', () => {
  const flip = headingFor(-Math.PI / 2, false, Math.PI / 2);
  assert.equal(flip.reverse, true);
  assert.ok(Math.abs(flip.legsOffset - Math.PI / 2) < 1e-9);
});

test('the legs never point further than the limit from the aim', () => {
  for (let a = -Math.PI; a <= Math.PI; a += 0.05) {
    for (const legs of [-1.5, 0, 1.5]) {
      for (const wasReverse of [false, true]) {
        assert.ok(Math.abs(headingFor(a, wasReverse, legs).legsOffset) <= LOCOMOTION_TUNING.maxLegsOffAimRadians + 1e-9);
      }
    }
  }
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

test('resolved stride length interpolates the measured blend samples', () => {
  const half = resolveGait(TABLE, { walk: 0.5, jog: 0.5 });
  assert.ok(Math.abs(half.strideLength - (CLIPS.walk.strideLength + CLIPS.jog.strideLength) / 2) < 1e-9);
  assert.equal(resolveGait(TABLE, { crouch: 1 }).strideLength, CLIPS.crouch.strideLength);
});

test('clip phase puts every clip on its own left touchdown at stride phase zero', () => {
  assert.ok(Math.abs(clipPhase(CLIPS, 'walk', 0) - CLIPS.walk.contacts.L.down) < 1e-9);
  assert.ok(Math.abs(clipPhase(CLIPS, 'sprint', 0) - CLIPS.sprint.contacts.L.down) < 1e-9);
});

test('the stride advances by the distance travelled over the stride length, backwards on backpedal', () => {
  for (const [moveYaw, reverse] of [[0, false], [Math.PI / 2, false], [Math.PI, true]] as const) {
    const stride = createStride();
    const speed = 4.6;
    stride.advance(dt, { speed, travelled: speed * dt, moveYaw, aimYaw: 0, legsOffAim: 0, crouch: false, sprinting: false, wishing: true }, TABLE, null);
    const before = stride.phase;
    stride.advance(dt, { speed, travelled: speed * dt, moveYaw, aimYaw: 0, legsOffAim: 0, crouch: false, sprinting: false, wishing: true }, TABLE, null);
    const step = (((stride.phase - before) % 1) + 1.5) % 1 - 0.5;
    assert.equal(stride.reverse, reverse);
    assert.ok(Math.abs(Math.abs(step) - (speed * dt) / stride.strideLength) < 1e-9);
    assert.equal(step < 0, reverse);
  }
});

test('a fresh stride starts with the left foot planted in its contact window', () => {
  const gait = resolveGait(TABLE, { jog: 1 });
  for (const reverse of [false, true]) {
    for (const lead of [-0.3, 0, 0.3]) {
      assert.ok(inContactWindow(startPhase(gait, lead, reverse), gait.contacts.L));
    }
  }
});

test('holding a key against a wall settles the stride to idle once the brief reversal hold runs out', () => {
  const stride = createStride();
  const step = (speed: number): void => stride.advance(dt, { speed, travelled: speed * dt, moveYaw: 0, aimYaw: 0, legsOffAim: 0, crouch: false, sprinting: false, wishing: true }, TABLE, null);
  for (let i = 0; i < 30; i++) step(5.4);
  step(0);
  assert.equal(stride.move, 1);
  for (let i = 0; i < 30; i++) step(0);
  assert.equal(stride.move, 0);
});
