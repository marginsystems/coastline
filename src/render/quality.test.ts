import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createQualityGovernor, GOVERNOR, observeFrame, setManualLevel } from './quality.ts';

test('Auto drops a tier when recurring slower frames hide behind a healthy median', () => {
  const governor = createQualityGovernor(0);
  const unevenWindow = [...Array<number>(40).fill(16), ...Array<number>(15).fill(25)];
  const windowsToDrop = GOVERNOR.warmupMs / GOVERNOR.windowMs + GOVERNOR.slowWindowsToDrop;
  for (let window = 0; window < windowsToDrop; window++) {
    for (const frame of unevenWindow) observeFrame(governor, frame);
  }
  assert.equal(governor.level, 1);
  assert.ok(governor.fps > 53 && governor.fps < 55);

  for (let frame = 0; frame < 150; frame++) observeFrame(governor, 14);
  assert.equal(governor.level, 1);
  assert.equal(governor.beforeDropMs, null);
  assert.ok(governor.fps > 70);
});

test('manual graphics stay selected while reporting slower frames', () => {
  const governor = createQualityGovernor(0);
  setManualLevel(governor, 0);
  for (let frame = 0; frame < 180; frame++) observeFrame(governor, 30);
  assert.equal(governor.level, 0);
  assert.ok(governor.fps > 33 && governor.fps < 34);
});

test('Auto waits through the backoff before retrying a failed tier increase', () => {
  const governor = createQualityGovernor(1);
  const framesAt = (frameMs: number, windows: number): void => {
    for (let frame = 0; frame < Math.ceil(GOVERNOR.windowMs / frameMs) * windows; frame++) {
      observeFrame(governor, frameMs);
    }
  };
  framesAt(13, GOVERNOR.warmupMs / GOVERNOR.windowMs + GOVERNOR.headroomWindowsToRaise);
  assert.equal(governor.level, 0);
  framesAt(20, GOVERNOR.slowWindowsToDrop);
  assert.equal(governor.level, 1);
  framesAt(13, GOVERNOR.raiseBlockedWindowsAfterFailure - 1);
  assert.equal(governor.level, 1);
  framesAt(13, 1);
  assert.equal(governor.level, 0);
});
