import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTransitionClips, TRANSITION_CLIPS } from './transition-clips.ts';

const dt = 1 / 60;

test('releasing input from a run triggers a braking stop overlay that cancels immediately on renewed input', () => {
  const tr = createTransitionClips();
  for (let i = 0; i < 20; i++) {
    const out = tr.update({ dt, active: true, snap: i === 0, crouched: false, wishing: true, speed: 4.5, bodyYaw: 0, useRiflePack: false });
    assert.equal(out.weight, 0);
  }
  let peaked = 0;
  let seenClip: string | null = null;
  for (let i = 0; i < 15; i++) {
    const out = tr.update({ dt, active: true, snap: false, crouched: false, wishing: false, speed: Math.max(0, 2.0 - i * 0.18), bodyYaw: 0, useRiflePack: false });
    if (out.weight > peaked) {
      peaked = out.weight;
      seenClip = out.clip;
    }
  }
  assert.equal(seenClip, 'runStop');
  assert.ok(peaked > TRANSITION_CLIPS.stopMaxWeight * 0.7);
  const resumed = tr.update({ dt, active: true, snap: false, crouched: false, wishing: true, speed: 1.5, bodyYaw: 0, useRiflePack: false });
  assert.equal(resumed.weight, 0);
  assert.equal(resumed.clip, null);
});

test('stationary fast body yaw turns trigger left and right pivot step clips and clear when settled', () => {
  const tr = createTransitionClips();
  tr.update({ dt, active: true, snap: true, crouched: false, wishing: false, speed: 0, bodyYaw: 0, useRiflePack: true });
  let sawLeft = false;
  for (let i = 1; i <= 15; i++) {
    const out = tr.update({ dt, active: true, snap: false, crouched: false, wishing: false, speed: 0, bodyYaw: i * 0.08, useRiflePack: true });
    if (out.clip === 'rifle_turn90_l' && out.turning) sawLeft = true;
  }
  assert.equal(sawLeft, true);
  let lastWeight = 1;
  for (let i = 0; i < 40; i++) {
    lastWeight = tr.update({ dt, active: true, snap: false, crouched: false, wishing: false, speed: 0, bodyYaw: 1.2, useRiflePack: true }).weight;
  }
  assert.equal(lastWeight, 0);
});

test('starting from idle triggers push-off and stopping from a casual walk triggers walkStop', () => {
  const tr = createTransitionClips();
  for (let i = 0; i < 20; i++) {
    tr.update({ dt, active: true, snap: i === 0, crouched: false, wishing: false, speed: 0, bodyYaw: 0, useRiflePack: false });
  }
  const start = tr.update({ dt, active: true, snap: false, crouched: false, wishing: true, speed: 0.6, bodyYaw: 0, useRiflePack: false });
  assert.equal(start.clip, 'walkStart');
  assert.ok(start.weight > 0);
  for (let i = 0; i < 25; i++) {
    tr.update({ dt, active: true, snap: false, crouched: false, wishing: true, speed: 1.6, bodyYaw: 0, useRiflePack: false });
  }
  let sawWalkStop = false;
  for (let i = 0; i < 15; i++) {
    const out = tr.update({ dt, active: true, snap: false, crouched: false, wishing: false, speed: Math.max(0, 1.2 - i * 0.1), bodyYaw: 0, useRiflePack: false });
    if (out.clip === 'walkStop' && out.weight > 0.1) sawWalkStop = true;
  }
  assert.equal(sawWalkStop, true);
});

test('crouch enter, crouch exit, crouched turns, and 180-degree run reversals play dedicated clips', () => {
  const tr = createTransitionClips();
  tr.update({ dt, active: true, snap: true, crouched: false, wishing: false, speed: 0, bodyYaw: 0, moveYaw: 0, orientToTravel: true, useRiflePack: true });
  const enter = tr.update({ dt, active: true, snap: false, crouched: true, wishing: false, speed: 0, bodyYaw: 0, moveYaw: 0, orientToTravel: false, useRiflePack: true });
  assert.equal(enter.clip, 'rifle_crouch_enter');
  assert.ok(enter.weight > 0);
  for (let i = 0; i < 30; i++) {
    tr.update({ dt, active: true, snap: false, crouched: true, wishing: false, speed: 0, bodyYaw: 0, moveYaw: 0, orientToTravel: false, useRiflePack: true });
  }
  let sawCrouchTurn = false;
  for (let i = 1; i <= 10; i++) {
    const turn = tr.update({ dt, active: true, snap: false, crouched: true, wishing: false, speed: 0, bodyYaw: i * 0.07, moveYaw: 0, orientToTravel: false, useRiflePack: true });
    if (turn.clip === 'rifle_crouch_turn90_l') sawCrouchTurn = true;
  }
  assert.equal(sawCrouchTurn, true);
  const exit = tr.update({ dt, active: true, snap: false, crouched: false, wishing: false, speed: 0, bodyYaw: 0.7, moveYaw: 0, orientToTravel: true, useRiflePack: false });
  assert.equal(exit.clip, 'crouch_exit');
  for (let i = 0; i < 35; i++) {
    tr.update({ dt, active: true, snap: false, crouched: false, wishing: true, speed: 4.2, bodyYaw: 0, moveYaw: 0, orientToTravel: true, useRiflePack: false });
  }
  const pivot = tr.update({ dt, active: true, snap: false, crouched: false, wishing: true, speed: 4.2, bodyYaw: 0, moveYaw: Math.PI, orientToTravel: true, useRiflePack: false });
  assert.ok(pivot.clip === 'turn180_l' || pivot.clip === 'turn180_r');
  assert.equal(pivot.turning, true);
});
