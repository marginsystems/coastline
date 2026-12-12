import assert from 'node:assert/strict';
import test from 'node:test';
import { MALIBU } from '../../sim/world/malibu.ts';
import { buildWorld } from '../../sim/world/world.ts';
import { reflectionCells } from './street-reflections.ts';

test('the local glass atlas fits all Malibu facades without truncation', () => {
  const { texture, overflow } = reflectionCells(buildWorld(MALIBU).blocks);
  assert.equal(overflow, 0);
  assert.ok(texture.image.width <= 4096 && texture.image.height <= 4096);
  assert.ok(texture.image.data);
  assert.ok(texture.image.data.byteLength <= 4 * 1024 * 1024);
  texture.dispose();
});

test('a facade crossing zero appears on both sides of its street cell with adjacent style data', () => {
  const { texture } = reflectionCells([{ minX: -14, minZ: -14, maxX: 14, maxZ: 14, height: 17, tone: 0.25, kind: 'tower' }]);
  const { data, width, height } = texture.image;
  assert.ok(data);
  for (const row of [2, height - 3]) {
    const offset = (row * width + Math.floor(width / 7) * 3) * 4;
    assert.deepEqual(Array.from(data.slice(offset, offset + 8)), [-14, -14, 14, 14, 17, 0.25, 1, 1]);
    assert.equal(data[offset + 12], 0);
  }
  texture.dispose();
});
