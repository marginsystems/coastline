import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLazyWorldEventsSession } from './lazy-world-events.ts';
import type { WorldEventsSession, WorldEventsSessionDeps } from './world-events-session.ts';

test('createLazyWorldEventsSession stays inert before ready and delegates once loaded', async () => {
  let resolveReady: () => void = () => undefined;
  const ready = new Promise<void>((r) => { resolveReady = r; });
  let stepCount = 0;
  let detonateCount = 0;

  const session = createLazyWorldEventsSession({} as WorldEventsSessionDeps, {
    ready,
    load: async () => (): WorldEventsSession => ({
      step() { stepCount++; },
      handlePlayerShot() { return { x: 1, y: 2, z: 3, damage: 10, destroyed: false }; },
      handleThrowableDetonate() { detonateCount++; },
      collectMarkers() { return { kind: 'event', label: 'Convoy', x: 5, y: 0, z: 6 }; },
    }),
  });

  session.step(null, false, 1, 0.016);
  assert.equal(session.handlePlayerShot({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 50, 20), null);
  assert.equal(session.collectMarkers([]), null);
  assert.equal(stepCount, 0);

  resolveReady();
  await new Promise((resolve) => setTimeout(resolve, 0));

  session.step(null, false, 2, 0.016);
  session.handleThrowableDetonate(1, 'emp', 0, 0, 0, 10);
  assert.equal(stepCount, 1);
  assert.equal(detonateCount, 1);
  assert.deepEqual(session.handlePlayerShot({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 50, 20), { x: 1, y: 2, z: 3, damage: 10, destroyed: false });
  assert.equal(session.collectMarkers([])?.label, 'Convoy');
});

test('createLazyWorldEventsSession retries after cooldown when an import fails', async () => {
  let now = 1000;
  let attempts = 0;
  let stepCount = 0;
  const origError = console.error;
  console.error = () => undefined;
  try {
    const session = createLazyWorldEventsSession({} as WorldEventsSessionDeps, {
      ready: Promise.resolve(),
      nowMs: () => now,
      retryCooldownMs: 3000,
      load: async () => {
        attempts++;
        if (attempts === 1) throw new Error('network error');
        return (): WorldEventsSession => ({
          step() { stepCount++; },
          handlePlayerShot() { return null; },
          handleThrowableDetonate() {},
          collectMarkers() { return null; },
        });
      },
    });

    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(attempts, 1);

    now = 2500;
    session.step(null, false, 1, 0.016);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(attempts, 1);

    now = 4500;
    session.step(null, false, 2, 0.016);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(attempts, 2);

    session.step(null, false, 3, 0.016);
    assert.equal(stepCount, 1);
  } finally {
    console.error = origError;
  }
});
