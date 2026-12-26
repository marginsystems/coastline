import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HOME_ART, homeCells, homePrints } from './home-art.ts';

test('every picture and rug has its own place on the sheet and something painted on it', () => {
  const cells = homeCells(), [width, height] = HOME_ART.size;
  assert.ok(cells.length >= 12);
  for (const cell of cells) {
    const [x, y, w, h] = HOME_ART.cells[cell];
    assert.ok(x >= 0 && y >= 0 && x + w <= width && y + h <= height, `${cell} leaves the sheet`);
    assert.ok(HOME_ART.marks[cell].length > 3, `${cell} is empty`);
    for (const other of cells) {
      if (other === cell) continue;
      const [ox, oy, ow, oh] = HOME_ART.cells[other];
      assert.ok(x + w <= ox || ox + ow <= x || y + h <= oy || oy + oh <= y, `${cell} overlaps ${other}`);
    }
    const uv = homePrints([{ cell, at: [0, 0, 0], width: 1 }]).getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      const across = uv.getX(i) * width - x, down = (1 - uv.getY(i)) * height - y, gap = HOME_ART.inset - 0.01;
      assert.ok(across > gap && across < w - gap && down > gap && down < h - gap, `${cell} reaches its neighbour`);
    }
  }
});
