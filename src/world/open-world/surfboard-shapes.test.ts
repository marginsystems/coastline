import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SIDEWALK } from '../../../sim/world/street-dimensions.ts';
import { SURF_RACK_PROPS } from '../../../sim/world/malibu-surf-props.ts';
import { boardRow, surfboardGeometry } from './surfboard-shapes.ts';

test('Low Tide has distinct sets of boards supported inside the rack', () => {
  assert.notEqual(boardRow(-13.55, 168.02), boardRow(-13.55, 162.02));
  const geo = surfboardGeometry();
  geo.computeBoundingBox();
  const b = geo.boundingBox;
  assert.ok(b && b.min.y > 0 && b.max.y <= SIDEWALK.rackHeight);
  assert.ok(Math.max(-b.min.x, b.max.x) < SURF_RACK_PROPS.halfWidth);
  assert.ok(Math.max(-b.min.z, b.max.z) < SURF_RACK_PROPS.halfDepth);
});

test('both printed faces read left to right and share smooth, watertight rails', () => {
  const g = surfboardGeometry();
  const pos = g.getAttribute('position'), uv = g.getAttribute('uv'), normal = g.getAttribute('normal');
  const rails = new Map<string, number>();
  let seams = 0, front = 0, back = 0;
  for (let i = 0; i < pos.count; i++) {
    const key = [pos.getX(i), pos.getY(i), pos.getZ(i)].join(',');
    const other = rails.get(key);
    if (other !== undefined && Math.abs(uv.getX(other) - uv.getX(i)) > 0.3) {
      assert.equal(normal.getX(i), normal.getX(other));
      assert.equal(normal.getY(i), normal.getY(other));
      assert.equal(normal.getZ(i), normal.getZ(other));
      seams++;
    }
    rails.set(key, i);
    if (!i || Math.abs(normal.getZ(i)) < 0.8 || normal.getZ(i) * normal.getZ(i - 1) <= 0) continue;
    if (pos.getY(i) !== pos.getY(i - 1) || pos.getX(i) === pos.getX(i - 1)) continue;
    const d = (pos.getX(i) - pos.getX(i - 1)) * (uv.getX(i) - uv.getX(i - 1));
    assert.ok(d * normal.getZ(i) > 0);
    if (normal.getZ(i) > 0) front++;
    else back++;
  }
  assert.ok(front > 300 && back > 300 && seams > 140);
  assert.ok(g.index && g.index.count / 3 < 2600);
});
