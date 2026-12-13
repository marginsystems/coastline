import assert from 'node:assert/strict';
import { test } from 'node:test';
import { armBootGate, releaseBootGate, resetBootGateForTest, whenBootSettled } from './boot-gate.ts';

test('boot gate resolves immediately when unarmed and waits until released when armed', async () => {
  resetBootGateForTest();
  await whenBootSettled();

  armBootGate();
  let released = false;
  const pending = whenBootSettled().then(() => {
    released = true;
  });
  await Promise.resolve();
  assert.equal(released, false);
  releaseBootGate();
  await pending;
  assert.equal(released, true);
  resetBootGateForTest();
});
