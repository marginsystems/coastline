import assert from 'node:assert/strict';
import { test } from 'node:test';
import { glazedShare, upperRibbon, WINDOW_PLAN, windowPlan } from './town-window-plan.ts';

test('clerestories stay inside empty upper office bays and preserve occupied or short runs', () => {
  const existing = (_floor: number, col: number) => col === 0 || col === 4;
  for (const character of ['punched', 'curtain'] as const) {
    for (let column = 0; column < 7; column++) {
      assert.equal(upperRibbon(character, existing, 0, column, 7, 4.2, 3.6), null);
      const panel = upperRibbon(character, existing, 1, column, 7, 4.2, 3.6);
      if (column !== 2) {
        assert.equal(panel, null);
        continue;
      }
      assert.ok(panel);
      assert.ok(panel.size[0] < 4.2 && panel.outset > panel.size[2] / 2);
      assert.ok(panel.y - panel.size[1] / 2 > 3.6 && panel.y + panel.size[1] / 2 < 7.2);
    }
  }
  for (const kind of ['house', 'plain', 'shopfront'] as const) {
    assert.equal(upperRibbon(kind, () => false, 2, 1, 4, 3, 4), null);
  }
});

test('a long shop side wall is never left with a single column of windows', () => {
  for (let i = 0; i < 200; i++) assert.ok(glazedShare(windowPlan('shopfront', 'side', 3, WINDOW_PLAN.longestBlankShopSide + 1, i / 200), 3, WINDOW_PLAN.longestBlankShopSide + 1) > 0.25, `seed ${i}`);
});

test('walls above the shops carry more window than blank brick', () => {
  const shares = Array.from({ length: 60 }, (_, i) => {
    const plan = windowPlan('shopfront', 'front', 4, 9, i / 60);
    return glazedShare((floor, column) => plan(floor + 1, column), 3, 9);
  });
  assert.ok(shares.reduce((sum, share) => sum + share, 0) / shares.length > 0.58);
  assert.ok(Math.min(...shares) > 0.4 && Math.max(...shares) < 0.7);
});
