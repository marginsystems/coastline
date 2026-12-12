import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bicycleDisplay, entryHardware } from './shop-fitting.ts';
import { SHOP_DISPLAY } from './shop-displays.ts';
import { DISPLAY_GLASS } from '../../../sim/world/building-facade.ts';
import { SHOPFRONT_LOOK } from './shopfront-pieces.ts';

test('the cycle fills its plinth in three dimensions without crossing the room or glazing', () => {
  const bike = bicycleDisplay();
  bike.computeBoundingBox();
  const box = bike.boundingBox;
  assert.ok(box);
  assert.ok(box.min.z + SHOP_DISPLAY.offset > SHOPFRONT_LOOK.paneOutset);
  assert.ok(box.max.z + SHOP_DISPLAY.offset < DISPLAY_GLASS.depth - DISPLAY_GLASS.thickness / 2);
  assert.ok(box.max.x - box.min.x <= SHOP_DISPLAY.width + 0.001 && box.max.y < SHOP_DISPLAY.height);
  assert.ok(Math.abs(box.min.y) < 0.0001);
  assert.ok(Array.from(bike.getAttribute('uv').array).every(value => value < 0));
  const p = bike.getAttribute('position');
  let near = 0, far = 0;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) < 0.3) continue;
    if (p.getZ(i) < 0.14) far++;
    if (p.getZ(i) > 0.30) near++;
  }
  assert.ok(near > 10 && far > 10);
  assert.ok(bike.index && bike.index.count < 16000);
  bike.dispose();
});

test('hardware stays against its entry jambs and above the pavement', () => {
  const geometry = entryHardware();
  geometry.computeBoundingBox();
  const b = geometry.boundingBox;
  assert.ok(b && b.min.y > 0.05 && b.max.y < SHOPFRONT_LOOK.doorLeaf);
  assert.ok(b.min.x > -0.52 && b.max.x < 0.52);
  assert.ok(b.min.z > SHOPFRONT_LOOK.paneOutset && b.max.z < 0.31);
  geometry.dispose();
});
