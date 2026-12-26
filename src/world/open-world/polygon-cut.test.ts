import assert from 'node:assert/strict';
import test from 'node:test';
import { cutAway, earlierOverlaps, fanned, ringArea, ringBounds, type Spot } from './polygon-cut.ts';

const square = (x: number, z: number, size: number): Spot[] => [[x, z], [x + size, z], [x + size, z + size], [x, z + size]];
const total = (rings: readonly Spot[][]): number => rings.reduce((sum, ring) => sum + ringArea(ring), 0);

test('overlapping lawns clip in placement order even when the sweep runs in reverse', () => {
  const bounds = [square(4, 0, 3), square(-2, 0, 3), square(7, 0, 2), square(4, 5, 2), square(0, 0, 5)].map(ringBounds);
  assert.deepEqual(earlierOverlaps(bounds), [[], [], [], [], [0, 1]]);
  assert.deepEqual(earlierOverlaps([...bounds, bounds[4] ?? ringBounds([])], 5), [[], [], [], [], [], [0, 1, 4]]);
});

test('cutting a hole leaves exactly the rest, whichever way the hole winds', () => {
  for (const hole of [square(1, 1, 1), square(1, 1, 1).reverse()]) {
    const rest = cutAway(square(0, 0, 4), hole);
    assert.ok(Math.abs(total(rest) - 15) < 1e-9);
    assert.ok(Math.abs(total(rest.flatMap((ring) => cutAway(ring, hole))) - 15) < 1e-9);
  }
});

test('a hole elsewhere changes nothing and a hole over everything leaves nothing', () => {
  assert.deepEqual(cutAway(square(0, 0, 2), square(9, 9, 2)), [square(0, 0, 2)]);
  assert.deepEqual(cutAway(square(1, 1, 1), square(0, 0, 4)), []);
});

test('a fan covers the ring and skips triangles with no width', () => {
  const ring: Spot[] = [[0, 0], [1, 0], [2, 0], [2, 2], [0, 2]], fan = fanned(ring);
  assert.equal(fan.length, 2);
  assert.equal(total(fan), 4);
});
