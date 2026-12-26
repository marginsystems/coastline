import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GROCERY_STORE, planStore } from '../../../sim/world/grocery-store.ts';
import { aisleCentres, linings } from './grocery-interior.ts';

test('every inside wall of the market is lined and the glass and doorway stay clear', () => {
  const store = planStore(), spans = linings(store), { floor, glass } = store;
  const covered = (x: number, y: number, z: number): boolean =>
    spans.some(([x0, x1, y0, y1, z0, z1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && z >= z0 && z <= z1);
  for (const y of [0.5, 3, 7]) {
    for (let x = floor.minX + 0.5; x < floor.maxX; x += 1) {
      assert.ok(covered(x, y, floor.minZ + 0.01), `bare back wall at ${x}, ${y}`);
      const open = x > glass.minX && x < glass.maxX && y < GROCERY_STORE.glass.height;
      assert.equal(covered(x, y, floor.maxZ - 0.01), !open, `front wall at ${x}, ${y}`);
    }
    for (let z = floor.minZ + 0.5; z < floor.maxZ; z += 1) {
      assert.ok(covered(floor.minX + 0.01, y, z) && covered(floor.maxX - 0.01, y, z), `bare side wall at ${z}, ${y}`);
    }
  }
});

test('each market aisle sign hangs between two shelf rows', () => {
  const { fromX, step, count, width } = GROCERY_STORE.shelving, centres = aisleCentres();
  assert.equal(centres.length, count - 1);
  centres.forEach((x, i) => {
    assert.ok(x > fromX + i * step + width / 2 && x < fromX + (i + 1) * step - width / 2);
  });
});
