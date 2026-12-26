import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FittingBucket } from './interior-put.ts';
import { roundShade, withRoundShades } from './home-pieces.ts';

test('a square lamp becomes a six-sided shade, and small screens stay as they are', () => {
  const placed: { readonly bucket: FittingBucket; readonly yaw: number; readonly depth: number }[] = [];
  const put = withRoundShades((bucket, _u, _y, _w, _width, _height, depth, _colour, extra) => placed.push({ bucket, yaw: typeof extra === 'object' ? extra.yaw ?? 0 : 0, depth }));
  put('lamps', 0, 1, 0, 0.3, 0.2, 0.3, 0xffffff);
  assert.equal(new Set(placed.map(({ yaw }) => yaw)).size, 3);
  assert.ok(placed.every(({ bucket, depth }) => bucket === 'lamps' && Math.abs(depth - 0.3 / Math.sqrt(3)) < 1e-3));
  placed.length = 0;
  put('lamps', 0, 1, 0, 0.16, 0.05, 0.012, 0xffffff);
  put('joinery', 0, 1, 0, 0.3, 0.2, 0.3, 0xffffff);
  assert.equal(placed.length, 2);
  roundShade(put, 0, 1, 0, 0.1, 0.1);
  assert.equal(placed.length, 5);
});
