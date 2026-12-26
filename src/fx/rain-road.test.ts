import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRoad } from '../../sim/world/roads.ts';
import type { RoofHeightGrid } from '../../sim/world/roof-cover.ts';
import { stampRainRoads } from './rain-road.ts';

function grid(): RoofHeightGrid {
  const size = 16;
  const data = new Uint8Array(size * size * 4);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { minX: -16, minZ: -16, spanX: 32, spanZ: 32, size, maxHeight: 160, data };
}

const street = buildRoad({
  id: 'street', name: 'Street', kind: 'street', closed: false, halfWidth: 4, points: [[0, -15], [0, 15]],
});

test('rain impacts stay on asphalt subcells, inside open ends and off piers', () => {
  const roof = grid();
  const pier = buildRoad({
    id: 'pier', name: 'Pier', kind: 'pier', closed: false, halfWidth: 4, points: [[10, -15], [10, 15]],
  });
  const stamped = stampRainRoads(roof, [street, pier]);
  const bits = (x: number, z: number) => stamped[(z * roof.size + x) * 4 + 2];
  assert.equal(bits(8, 8), 0xff);
  assert.equal(bits(9, 8), 0b00110011);
  assert.equal(bits(6, 8), 0b11001100);
  assert.equal(bits(10, 8), 0);
  assert.equal(bits(13, 8), 0);
  assert.equal(bits(8, 0), 0);
  assert.equal(bits(8, 15), 0);
  assert.deepEqual(roof.data, grid().data);
});

test('the rain mask preserves roof height bytes and blocks impacts under both low and tall roofs', () => {
  const roof = grid();
  const at = (8 * roof.size + 8) * 4;
  roof.data[at] = 30;
  roof.data[at + 5] = 180;
  const stamped = stampRainRoads(roof, [street]);
  assert.deepEqual([...stamped.slice(at, at + 8)], [30, 0, 0, 255, 0, 180, 0, 255]);
  assert.equal(stamped[at - 2], 255);
});
