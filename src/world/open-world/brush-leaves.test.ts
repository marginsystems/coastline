import assert from 'node:assert/strict';
import test from 'node:test';
import { leafMap, leafPixels } from './brush-leaves.ts';

test('leaf tufts cover the whole tone range and repeat without a seam', () => {
  const size = 64, pixels = leafPixels(size), tone = (i: number, j: number): number => pixels[((j + size) % size * size + (i + size) % size) * 4] ?? 0;
  let seam = 0, inside = 0, low = 255, high = 0;
  for (let j = 0; j < size; j++) {
    seam += Math.abs(tone(0, j) - tone(-1, j));
    inside += Math.abs(tone(size / 2, j) - tone(size / 2 - 1, j));
    for (let i = 0; i < size; i++) { low = Math.min(low, tone(i, j)); high = Math.max(high, tone(i, j)); }
  }
  assert.ok(seam < inside * 1.8, `${seam} against ${inside}`);
  assert.ok(low < 5 && high > 250);
});

test('one leaf texture is shared', () => {
  assert.equal(leafMap(), leafMap());
});
