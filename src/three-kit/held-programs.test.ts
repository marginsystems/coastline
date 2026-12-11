import assert from 'node:assert/strict';
import { test } from 'node:test';
import { holdPrograms, type HeldProgram } from './held-programs.ts';

test('holdPrograms pins each shader program exactly once', () => {
  const first: HeldProgram = { usedTimes: 1 };
  const second: HeldProgram = { usedTimes: 1 };
  const owner = { info: { programs: [first, second] } };
  assert.equal(holdPrograms(owner), 2);
  assert.equal(first.usedTimes, 2);
  assert.equal(second.usedTimes, 2);
  assert.equal(holdPrograms(owner), 0);
  assert.equal(first.usedTimes, 2);
});
