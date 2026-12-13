import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advanceProgress, BOOT_PROGRESS, createSliceYielder } from './boot-progress.ts';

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
