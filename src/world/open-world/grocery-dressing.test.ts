import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GROCERY_STORE, planStore } from '../../../sim/world/grocery-store.ts';
import { groceryLawnCut } from '../../../sim/world/grocery.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { draftGrocery, GROCERY_DRESSING, groceryFootprint } from './grocery-dressing.ts';

test('the market dressing stays close to its walls and under the roof line', () => {
  const store = planStore(), on = groceryFootprint(store), bounds = draftGrocery(store).boundingBox;
  assert.ok(bounds);
  assert.ok(bounds.min.x > on.u0 - 0.4 && bounds.max.x < on.u1 + 0.4, `${bounds.min.x} to ${bounds.max.x}`);
  assert.ok(bounds.min.z > on.back - 1.15 && bounds.max.z < on.front + 0.45, `${bounds.min.z} to ${bounds.max.z}`);
  assert.ok(bounds.max.y <= GROCERY_STORE.parapet.height + 0.001);
});

test('nothing below head height sticks out where people walk along the market', () => {
  const store = planStore(), on = groceryFootprint(store), spots = draftGrocery(store).getAttribute('position');
  for (let i = 0; i < spots.count; i++) {
    if (spots.getY(i) > 2.1) continue;
    const out = Math.max(on.u0 - spots.getX(i), spots.getX(i) - on.u1, on.back - spots.getZ(i), spots.getZ(i) - on.front);
    assert.ok(out < 0.3, `${out.toFixed(2)} m out at ${spots.getX(i).toFixed(1)}, ${spots.getY(i).toFixed(1)}, ${spots.getZ(i).toFixed(1)}`);
  }
});

test('no brick covers the market glass, its posters or its mural', () => {
  const { piers, pier, posters, mural, portal } = GROCERY_DRESSING, half = pier.width / 2;
  for (const h of [...piers.front, -portal.h, portal.h]) {
    assert.ok(Math.abs(h) - half > GROCERY_STORE.glass.halfWidth, `pier at ${h} covers the glass`);
    for (const at of posters.at) assert.ok(Math.abs(h - at) > half + posters.width / 2, `pier at ${h} covers the poster at ${at}`);
  }
  for (const h of piers.left) assert.ok(h - half > mural.to || h + half < mural.from, `pier at ${h} covers the mural`);
});

test('both delivery doors open onto the paved pad, and no grass grows on it', () => {
  const { grocery } = buildWorld(MALIBU);
  assert.ok(grocery);
  const { footprint } = grocery.store, { at, width } = GROCERY_DRESSING.delivery;
  for (const h of at) for (const side of [-1, 0, 1]) {
    const x = (footprint.minX + footprint.maxX) / 2 - h + side * width / 2;
    for (const z of [footprint.minZ - 0.2, footprint.minZ - 2.5]) assert.ok(groceryLawnCut(grocery, x, z), `lawn in front of the delivery door at ${x}, ${z}`);
  }
});
