import assert from 'node:assert/strict';
import { test } from 'node:test';
import { armBootGate, awaitPeople, BOOT_GATE, releaseBootGate, resetBootGateForTest, whenBootSettled, whenPeopleMayLoad, whenSceneryMayLoad } from './boot-gate.ts';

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

const pause = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve); });

function watch(promise: Promise<void>): () => boolean {
  let open = false;
  void promise.then(() => { open = true; });
  return () => open;
}

test('people may load before startup settles, as soon as their file is in, and scenery waits for both', async (t) => {
  t.after(resetBootGateForTest);
  resetBootGateForTest();
  armBootGate();
  const people = watch(whenPeopleMayLoad()), scenery = watch(whenSceneryMayLoad());
  awaitPeople(Promise.resolve());
  await pause();
  assert.deepEqual([people(), scenery()], [true, false]);
  releaseBootGate();
  await pause();
  assert.equal(scenery(), true);
});

test('scenery stays behind a slow people file until it fails or takes too long', async (t) => {
  t.after(resetBootGateForTest);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const stuck of [false, true]) {
    resetBootGateForTest();
    armBootGate();
    let fail = (): void => undefined;
    const scenery = watch(whenSceneryMayLoad()), people = watch(whenPeopleMayLoad());
    awaitPeople(new Promise((_, reject) => { fail = () => reject(new Error('offline')); }));
    releaseBootGate();
    await pause();
    assert.deepEqual([people(), scenery()], [true, false]);
    if (stuck) t.mock.timers.tick(BOOT_GATE.longestWaitMs);
    else fail();
    await pause();
    assert.equal(scenery(), true);
  }
});

test('scenery does not wait for people when nobody asked for them', async (t) => {
  t.after(resetBootGateForTest);
  resetBootGateForTest();
  armBootGate();
  const scenery = watch(whenSceneryMayLoad());
  releaseBootGate();
  await pause();
  assert.equal(scenery(), true);
});
