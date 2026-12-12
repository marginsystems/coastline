import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT } from '../../sim/clock.ts';
import { EJECT } from '../../sim/ejection.ts';
import { createWorld } from '../../sim/world.ts';
import { createPlayerState, launchPlayerRagdoll, stepPlayerRagdoll } from '../../sim/player.ts';
import { createEjectionFrame } from './ejection-frame.ts';

test('ejection interpolates through an angle wrap and retains the same render pose between ticks', () => {
  const p = createPlayerState(1, 2, 3);
  const frame = createEjectionFrame();
  launchPlayerRagdoll(p, 0, 4, 20, EJECT.seconds);
  const rd = p.ragdoll;
  assert.ok(rd);
  rd.ejected = true;
  rd.roll = Math.PI - 0.04;
  const first = frame.sample(p, 0).ragdoll;
  assert.notEqual(first, rd);
  frame.capture(p);
  p.z += 20 * DT;
  rd.elapsed += DT;
  rd.timer -= DT;
  rd.roll = -Math.PI + 0.04;
  for (const alpha of [0, 0.2, 0.5, 0.8]) {
    const presented = frame.sample(p, alpha);
    assert.equal(presented.ragdoll, first);
    assert.ok(first && Math.abs(first.roll) >= Math.PI - 0.041);
    assert.equal(first.elapsed, DT * alpha);
    assert.ok(Math.abs(presented.z - 3 - 20 * DT * alpha) < 1e-8);
  }
  assert.equal(rd.elapsed, DT);
  assert.equal(p.z, 3 + 20 * DT);
  p.ragdoll = null;
  assert.equal(frame.sample(p, 0), p);
  launchPlayerRagdoll(p, 0, 4, 20, EJECT.seconds);
  assert.equal(frame.sample(p, 0.2), p);
});

test('the first angled launch frame matches the next tick of travel through the windshield', () => {
  const world = createWorld();
  for (const yaw of [0, 0.7, -0.9]) {
    const p = createPlayerState(2, 1, 177, yaw);
    launchPlayerRagdoll(p, 10, 4, 21, EJECT.seconds);
    assert.ok(p.ragdoll);
    p.ragdoll.ejected = true;
    const frame = createEjectionFrame();
    const before = { ...frame.sample(p, 0.5) };
    const origin = { ...p };
    frame.capture(p);
    stepPlayerRagdoll(p, world, DT);
    const after = frame.sample(p, 0.5);
    for (const key of ['x', 'y', 'z'] as const) {
      assert.ok(Math.abs(before[key] + after[key] - 2 * origin[key]) < 1e-8);
    }
    if (yaw === 0) assert.ok(before.x < origin.x && origin.x - before.x < p.vx * DT * 0.5);
  }
});
