import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advanceProgress, BOOT_PROGRESS, createBootProgress, createSliceYielder } from './boot-progress.ts';

test('advanceProgress eases monotonically toward target without exceeding maxBeforeDone', () => {
  let value = 0.1;
  for (let i = 0; i < 60; i++) {
    const next = advanceProgress(value, 0.72, 1 / 60, false);
    assert.ok(next >= value);
    assert.ok(next <= BOOT_PROGRESS.maxBeforeDone);
    value = next;
  }
  assert.ok(value >= 0.7);
  const finished = advanceProgress(value, 1, 0.5, true);
  assert.equal(finished, 1);
});

test('createSliceYielder only yields once the time budget elapses', async () => {
  let yields = 0;
  const maybeYield = createSliceYielder(0, async () => {
    yields += 1;
  });
  await maybeYield();
  await maybeYield();
  assert.equal(yields, 2);

  let skippedYields = 0;
  const highBudget = createSliceYielder(10_000, async () => {
    skippedYields += 1;
  });
  await highBudget();
  assert.equal(skippedYields, 0);
});

test('the loading screen takes no focus and no press from the moment the town shows', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const before = { document: Object.getOwnPropertyDescriptor(globalThis, 'document'), frame: Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame') };
  const frames: ((now: number) => void)[] = [];
  const screen = { hidden: false, inert: false, addEventListener: () => undefined };
  const page = { body: { dataset: { scene: '' } }, getElementById: (id: string) => (id === 'boot-screen' ? screen : null) };
  Object.defineProperty(globalThis, 'document', { value: page, configurable: true });
  Object.defineProperty(globalThis, 'requestAnimationFrame', { value: (run: (now: number) => void) => frames.push(run), configurable: true });
  t.after(() => {
    for (const [key, was] of [['document', before.document], ['requestAnimationFrame', before.frame]] as const) {
      if (was) Object.defineProperty(globalThis, key, was);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  const nextFrame = (): void => { for (const run of frames.splice(0)) run(performance.now()); };

  const progress = createBootProgress();
  nextFrame();
  assert.equal(screen.inert, false);
  progress.finish();
  nextFrame();
  assert.equal(page.body.dataset.scene, 'shown');
  assert.deepEqual({ hidden: screen.hidden, inert: screen.inert }, { hidden: false, inert: true });
  t.mock.timers.tick(BOOT_PROGRESS.hideDelayMs);
  assert.equal(screen.hidden, true);
});
