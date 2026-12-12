import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SHOP_SIGN_NAMES } from '../../../sim/world/shop-catalog.ts';
import { SHOP_SIGN, addressCell, addressTile, signGlow, signRows, signStyle } from './shop-signs.ts';

test('each address locates a distinct subcell without resizing shop lettering or door plaques', () => {
  const { cellWidth, cellHeight, columns, aspect, plaquesPerCell } = SHOP_SIGN;
  const homes = 321;
  const positions = new Set<string>();
  for (let i = 0; i < homes; i++) {
    const { x, y, width, height } = addressTile(i);
    assert.equal(addressCell(i), SHOP_SIGN_NAMES.length + i + 1);
    assert.ok(y >= 0 && x >= 0 && Math.floor(x / cellWidth) + Math.floor(y / cellHeight) * columns >= SHOP_SIGN_NAMES.length);
    assert.ok(x + width <= cellWidth * columns + 1e-6 && y + height <= signRows(i + 1) * cellHeight);
    assert.equal(width / height, aspect / plaquesPerCell);
    positions.add([x, y].join('/'));
  }
  assert.equal(positions.size, homes);
  assert.ok(signRows(homes) < Math.ceil((SHOP_SIGN_NAMES.length + homes / plaquesPerCell) / columns));
});

test('painted signs keep the original night lighting and low daytime emission', () => {
  assert.equal(signGlow(0), SHOP_SIGN.emissive * 1.4);
  assert.ok(signGlow(1) <= 0.025);
  assert.ok(signGlow(0.5) < signGlow(0) && signGlow(0.5) > signGlow(1));
  assert.notEqual(signStyle('records', 64), signStyle('bakery', 0));
});
