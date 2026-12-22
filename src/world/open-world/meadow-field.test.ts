import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reliefAt } from '../../../sim/world/relief.ts';
import { meadowField } from './meadow-field.ts';

const coast = Array.from({ length: 690 }, (_, i) => ({ x: -2080 + i * 6, z: 520 + 30 * Math.sin(i / 20) }));
const field = meadowField(-2600, coast), index = field.getIndex(), position = field.getAttribute('position');

function eachTriangle(use: (corners: readonly (readonly [number, number])[]) => void): void {
  assert.ok(index);
  for (let i = 0; i < index.count; i += 3) use([0, 1, 2].map((k) => {
    const at = index.getX(i + k);
    return [position.getX(at), position.getZ(at)] as const;
  }));
}

test('the meadow lies on the hills under the streets instead of cutting through them', () => {
  let worst = 0;
  eachTriangle((corners) => {
    for (const [u, v, w] of [[1 / 3, 1 / 3, 1 / 3], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5]] as const) {
      let x = 0, z = 0, drawn = 0;
      corners.forEach(([cx, cz], k) => {
        const share = [u, v, w][k] ?? 0;
        x += cx * share;
        z += cz * share;
        drawn += reliefAt(cx, cz) * share;
      });
      worst = Math.max(worst, Math.abs(drawn - reliefAt(x, z)));
    }
  });
  assert.ok(worst < 0.035, `the meadow leaves the land by ${worst} m`);
});

test('the meadow covers the whole land once and stays light', () => {
  let area = 0, expected = 0;
  eachTriangle(([a, b, c]) => {
    assert.ok(a && b && c);
    const signed = ((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1])) / 2;
    assert.ok(signed > 0);
    area += signed;
  });
  for (let i = 0; i + 1 < coast.length; i++) expected += 6 * (((coast[i]?.z ?? 0) + (coast[i + 1]?.z ?? 0)) / 2 + 2600);
  assert.ok(Math.abs(area / expected - 1) < 1e-6);
  assert.ok((index?.count ?? 0) / 3 < 80_000);
});
