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
