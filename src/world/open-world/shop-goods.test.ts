import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillCase, GOODS, loaf } from './shop-goods.ts';

test('bread and icing always get a colour from the bakery, whichever way they are turned', () => {
  for (let turn = -0.4; turn <= 0.4; turn += 0.02) {
    loaf((_bucket, _u, _y, _v, _w, _h, _d, color) => {
      assert.ok(GOODS.crust.some((crust) => crust === color), `loaf turned ${turn.toFixed(2)} is ${color.toString(16)}`);
    }, 0, 0, 0, turn);
  }
  const iced = new Set<number>();
  for (let seed = 0; seed < 60; seed++) fillCase((_bucket, _u, _y, _v, _w, _h, _d, color) => {
    assert.notEqual(color, 0xffffff);
    iced.add(color);
  }, 'bakery', [0.4, 0.7, 1], 3, 0.6, seed);
  for (const color of GOODS.icing) assert.ok(iced.has(color), color.toString(16));
});
