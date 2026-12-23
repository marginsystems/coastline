import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { CITY_LOT_LOOK, crossingStripes, markingGeometry, stallLines, withoutBeds } from './city-lots.ts';

const world = buildWorld(MALIBU);

test('markings carry their painted size, with room around them to fade in the distance', () => {
  const rects = world.cityLots.flatMap((lot) => [...stallLines(lot), ...crossingStripes(lot)]);
  const geometry = markingGeometry(rects), position = geometry.getAttribute('position'), span = geometry.getAttribute('aSpan');
  const corners = position.count / rects.length;
  assert.ok(Number.isInteger(corners));
  for (const [i, rect] of rects.entries()) {
    for (let k = i * corners; k < (i + 1) * corners; k++) {
      assert.ok(Math.abs(span.getZ(k) * 2 - (rect.maxX - rect.minX)) < 1e-3 && Math.abs(span.getW(k) * 2 - (rect.maxZ - rect.minZ)) < 1e-3);
      assert.ok(Math.abs(Math.abs(span.getX(k)) - span.getZ(k) - CITY_LOT_LOOK.lineFeather) < 1e-3);
      assert.ok(Math.abs(Math.abs(span.getY(k)) - span.getW(k) - CITY_LOT_LOOK.lineFeather) < 1e-3);
    }
  }
});

test('court paving leaves the planted beds open', () => {
  for (const lot of world.cityLots) {
    for (const { rect } of lot.paved) {
      for (const piece of withoutBeds(rect, lot.beds)) {
        for (const bed of lot.beds) assert.ok(piece.maxX <= bed.minX + 1e-6 || piece.minX >= bed.maxX - 1e-6 || piece.maxZ <= bed.minZ + 1e-6 || piece.minZ >= bed.maxZ - 1e-6);
      }
    }
  }
});
