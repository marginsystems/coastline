import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatUpgradeAction } from './garage-shop.ts';

test('formatUpgradeAction surfaces exact shortfall when locked, buy price when affordable, and install/remove states', () => {
  assert.equal(formatUpgradeAction(1200, 350, false, false), 'Need $850');
  assert.equal(formatUpgradeAction(1200, 1200, false, false), 'Buy $1,200');
  assert.equal(formatUpgradeAction(1200, 5000, false, false), 'Buy $1,200');
  assert.equal(formatUpgradeAction(1200, 0, true, false), 'Install');
  assert.equal(formatUpgradeAction(1200, 0, true, true), 'Remove');
});
