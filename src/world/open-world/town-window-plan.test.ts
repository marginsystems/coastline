import assert from 'node:assert/strict';
import { test } from 'node:test';
import { upperRibbon } from './town-window-plan.ts';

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
