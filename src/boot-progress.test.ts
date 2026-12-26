import assert from 'node:assert/strict';
import { test } from 'node:test';
import { yieldBootTask, advanceProgress, BOOT_PROGRESS, createBootProgress, createSliceYielder } from './boot-progress.ts';

test('loading holds at reported milestones through long stalls and catches up when work resumes', () => {
  let value: number = BOOT_PROGRESS.initialFraction;
  for (const target of [0.42, 0.72, 0.89, 1]) {
    const ceiling = Math.min(target, BOOT_PROGRESS.maxBeforeDone);
    for (let frame = 0; frame < 60 * 30; frame++) {
      const next = advanceProgress(value, target, 1 / 60, false);
      assert.ok(next >= value && next <= ceiling);
      value = next;
    }
    assert.ok(ceiling - value < 0.001);
  }
  assert.ok(value < 1);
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
  const percent = { textContent: '' };
  const attributes = new Map<string, string>();
  const bar = { setAttribute: (key: string, value: string) => attributes.set(key, value) };
  const elements = new Map<string, unknown>([['boot-screen', screen], ['boot-pct', percent], ['boot-bar', bar]]);
  const page = { body: { dataset: { scene: '' } }, getElementById: (id: string) => elements.get(id) ?? null };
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
  progress.setTarget(0.72, 'Preparing Malibu');
  nextFrame();
  assert.equal(percent.textContent, `${attributes.get('aria-valuenow')}%`);
  assert.notEqual(percent.textContent, '100%');
  assert.equal(screen.inert, false);
  progress.finish();
  assert.equal(percent.textContent, '100%');
  assert.equal(attributes.get('aria-valuenow'), '100');
  nextFrame();
  assert.equal(page.body.dataset.scene, 'shown');
  assert.deepEqual({ hidden: screen.hidden, inert: screen.inert }, { hidden: false, inert: true });
  t.mock.timers.tick(BOOT_PROGRESS.hideDelayMs);
  assert.equal(screen.hidden, true);
});

test('boot CPU slices resume on a browser task and still yield without the Scheduler API', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'scheduler');
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'scheduler', original);
    else Reflect.deleteProperty(globalThis, 'scheduler');
  });
  let calls = 0;
  const scheduler = { async yield() { calls++; } };
  Object.defineProperty(globalThis, 'scheduler', { value: scheduler, configurable: true });
  await yieldBootTask();
  assert.equal(calls, 1);
  Reflect.deleteProperty(globalThis, 'scheduler');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let done = false;
  const task = yieldBootTask().then(() => { done = true; });
  await Promise.resolve();
  assert.equal(done, false);
  t.mock.timers.tick(1);
  await task;
  assert.ok(done);
});
