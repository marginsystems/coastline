import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bed, cabinet, chair, drawers, fridge, kitchen, plant, sofa, table, television, type Facing, type Spot } from './furniture-pieces.ts';
import type { FurniturePut } from './interior-put.ts';

interface Placed { readonly bucket: string; readonly u: number; readonly y: number; readonly w: number; readonly size: readonly [number, number, number] }

function build(draw: (put: FurniturePut, spot: Spot) => void, facing: Facing): Placed[] {
  const placed: Placed[] = [];
  draw((bucket, u, y, w, sx, sy, sz) => { placed.push({ bucket, u, y, w, size: [sx, sy, sz] }); }, { u: 0, w: 0, floor: 0, facing });
  return placed;
}

const PIECES: readonly (readonly [string, number, number, (put: FurniturePut, spot: Spot) => void])[] = [
  ['sofa', 2.25, 0.84, (put, spot) => sofa(put, spot, 2.25, 0.84, 1, 2)],
  ['table', 1.65, 0.95, (put, spot) => table(put, spot, 1.65, 0.95, 0.77, 1)],
  ['chair', 0.44, 0.42, (put, spot) => chair(put, spot, 1, 2)],
  ['bed', 2.06, 2.32, (put, spot) => bed(put, spot, 2, 2.2, 1, 2)],
  ['cabinet', 1.6, 0.64, (put, spot) => cabinet(put, spot, 1.6, 0.64, 0.86, 1)],
  ['drawers', 1.45, 0.48, (put, spot) => drawers(put, spot, 1.45, 0.48, 0.88, 3, 1)],
  ['television', 1.65, 0.44, (put, spot) => television(put, spot, 1.32, 1.65, 1)],
  ['kitchen', 2.86, 0.74, (put, spot) => kitchen(put, spot, 2.8, 1, true)],
  ['fridge', 0.82, 0.78, (put, spot) => fridge(put, spot, 0.82, 0.78, 1.9)],
  ['plant', 0.8, 0.8, plant],
];

test('every piece stands on the floor inside its footprint, whichever way it faces', () => {
  for (const [name, width, depth, draw] of PIECES) {
    for (const facing of [1, -1] as const) {
      const placed = build(draw, facing);
      assert.ok(placed.length >= 5, name);
      const lowest = Math.min(...placed.map(({ y, size }) => y - size[1] / 2));
      assert.ok(lowest > -0.02 && lowest < 0.03, `${name} floats at ${lowest}`);
      for (const { u, w, size } of placed) {
        assert.ok(size.every((side) => side > 0.015), `${name} has a part too thin to draw`);
        assert.ok(Math.abs(u) + (size[2] < 0.02 ? 0 : size[0] / 2) <= width / 2 + 0.09, `${name} is too wide`);
        assert.ok(Math.abs(w) + size[2] / 2 <= depth / 2 + 0.09, `${name} is too deep`);
      }
    }
  }
});

test('backs stay behind and doors, drawers and handles stay in front, whichever way a piece faces', () => {
  for (const facing of [1, -1] as const) {
    for (const [name, , depth, draw] of PIECES) {
      if (name === 'plant' || name === 'table') continue;
      const placed = build(draw, facing);
      if (name === 'sofa' || name === 'chair' || name === 'bed') {
        const highest = placed.reduce((top, part) => part.y + part.size[1] / 2 > top.y + top.size[1] / 2 ? part : top);
        assert.ok(highest.w * facing < -depth * 0.2, `${name} has its back in front`);
        continue;
      }
      const handles = placed.filter(({ bucket, size }) => bucket === 'metal' && Math.min(...size) < 0.025 && size[2] <= 0.03);
      assert.ok(handles.length > 0, name);
      assert.ok(handles.some(({ w }) => w * facing > depth / 2 - 0.05), `${name} opens the wrong way`);
      assert.ok(placed.every(({ w, size }) => -w * facing + size[2] / 2 <= depth / 2 + 0.01), `${name} sticks out behind`);
    }
  }
});
