import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILD_GRID } from '../sim/building.ts';
import { evaluateBuildClick } from './runtime-keys.ts';

test('evaluateBuildClick distinguishes insufficient wood, blocked placement, and valid build clicks', () => {
  const lowWood = evaluateBuildClick(BUILD_GRID.materialCost - 1, true);
  assert.equal(lowWood.ok, false);
  assert.ok(lowWood.message.includes('Wood'));

  const blocked = evaluateBuildClick(BUILD_GRID.materialCost, false);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.message.includes('Blocked'));

  const valid = evaluateBuildClick(BUILD_GRID.materialCost, true);
  assert.equal(valid.ok, true);
});
