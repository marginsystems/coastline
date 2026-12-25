import assert from 'node:assert/strict';
import test from 'node:test';
import { LATIGO_FRONTAGE, LATIGO_LOTS, openingFrontPoint } from '../../../sim/world/latigo-opening.ts';
import { planLatigoInterior } from '../../../sim/world/latigo-interior.ts';
import { COFFEE_PARKING } from '../../../sim/world/street-furniture.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { grassMaskAt } from './lush-grass.ts';
import { draftLatigo, latigoFootprint } from './latigo-dressing.ts';
import { FACES } from './residence-draft.ts';

test('every roadside building has windows on its sides and back, inside the wall', () => {
  for (const lot of LATIGO_LOTS) {
    const on = latigoFootprint(lot), { windows } = draftLatigo(lot);
    for (const face of FACES) {
      if (face === 'front' && lot.use === 'coffee') continue;
      assert.ok(windows.some((window) => window.face === face), `${lot.use} has a blank ${face}`);
    }
    for (const { face, u, w, y, width, height } of windows) {
      const across = face === 'front' || face === 'back', along = across ? u : w;
      const [from, to] = across ? [on.u0, on.u1] : [on.back, on.front];
      assert.ok(along - width / 2 > from + 0.2 && along + width / 2 < to - 0.2, `${lot.use} ${face} window at ${along} runs past the corner`);
      assert.ok(y - height / 2 > 0.4 && y + height / 2 < LATIGO_FRONTAGE.slabY + lot.wallHeight - 0.2);
    }
  }
});

test('windows stay clear of the front doors', () => {
  for (const lot of LATIGO_LOTS) {
    const { doors } = planLatigoInterior(lot), { windows } = draftLatigo(lot);
    for (const door of doors) {
      const at = lot.z - door.z;
      for (const { face, u, width } of windows) {
        if (face === 'front') assert.ok(Math.abs(u - at) > (width + door.width) / 2 + 0.05, `${lot.use} window at ${u} covers the door at ${at}`);
      }
    }
  }
});

test('the cottage roof keeps to the outline its baked shadow was made from', () => {
  const lot = LATIGO_LOTS[2], { geometry } = draftLatigo(lot), box = geometry.boundingBox;
  assert.ok(box);
  assert.ok(Math.abs(box.max.x - lot.width / 2 - 0.24) < 0.01);
  const position = geometry.getAttribute('position');
  let ridge = 0;
  for (let i = 0; i < position.count; i++) if (Math.abs(position.getZ(i) + lot.depth / 2) < 0.01 && Math.abs(position.getX(i)) < 3) ridge = Math.max(ridge, position.getY(i));
  const baked = LATIGO_FRONTAGE.slabY + lot.wallHeight + lot.roofRise;
  assert.ok(ridge > baked && ridge < baked + 0.3);
});

test('no grass grows through the coffee shop parking pad', () => {
  const world = buildWorld(MALIBU), lot = LATIGO_LOTS[0], [u, , v, width, , depth] = COFFEE_PARKING.pad;
  for (let across = -0.5; across <= 0.5; across += 0.125) for (let along = -0.5; along <= 0.5; along += 0.125) {
    const { x, z } = openingFrontPoint(lot, u + width * across, v + depth * along);
    assert.equal(grassMaskAt(world, x, z).density, 0, `grass at ${x.toFixed(1)}, ${z.toFixed(1)}`);
  }
});
