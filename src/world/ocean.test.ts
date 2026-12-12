import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from '../../sim/world/malibu.ts';
import { shoreAt } from '../../sim/world/world.ts';
import { OCEAN, swellMesh } from './ocean.ts';

test('the moving surf uses the sand vertices, with consistent winding to the horizon', () => {
  const coast = [];
  for (let x = MALIBU.bounds.minX - 600; x <= MALIBU.bounds.maxX + 600; x += 6) {
    coast.push({ x, z: shoreAt(MALIBU, x) });
  }
  const centre = 5000;
  const mesh = swellMesh(9000, centre, coast);
  const p = mesh.getAttribute('position'), depth = mesh.getAttribute('aShoreDistance');
  const index = mesh.getIndex();
  assert.ok(index && index.array instanceof Uint16Array);
  const rows = p.count / (coast.length + 2);
  assert.ok(Number.isInteger(rows));
  assert.equal(index.count, 6 * (coast.length + 1) * (rows - 1));
  for (const [column, { x, z }] of coast.entries()) {
    const first = (column + 1) * rows;
    assert.equal(depth.getX(first + 1), 0);
    for (let j = first; j < first + rows; j++) {
      assert.equal(p.getX(j), x);
      assert.ok(Math.abs(p.getZ(j) + centre - z - depth.getX(j)) < 0.001);
      if (j > first) assert.ok(p.getZ(j) > p.getZ(j - 1));
    }
    assert.equal(p.getZ(first + rows - 1), 4500);
  }
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
    const up = (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a));
    assert.ok(up > 0);
  }
  assert.ok(OCEAN.waveHeight * 1.11 + OCEAN.windHeight < OCEAN.padding);
  mesh.dispose();
});
