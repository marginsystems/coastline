import assert from 'node:assert/strict';
import test from 'node:test';
import { SURF_RACK_PROPS } from '../../../sim/world/malibu-surf-props.ts';
import { cedarStand } from './cedar-stand.ts';
import { surfboardGeometry } from './surfboard-shapes.ts';

test('cedar stand sits on its feet with all three tails on the bottom rail inside one collision footprint', () => {
  const rack = cedarStand();
  const boards = surfboardGeometry();
  rack.computeBoundingBox();
  const b = rack.boundingBox;
  assert.ok(b && Math.abs(b.min.y) < 1e-6);
  assert.ok(Math.max(-b.min.x, b.max.x) <= SURF_RACK_PROPS.halfWidth);
  assert.ok(Math.max(-b.min.z, b.max.z) <= SURF_RACK_PROPS.halfDepth);
  const feet = rack.getAttribute('position'), p = boards.getAttribute('position');
  assert.ok(feet.count / 3 < 1024);
  const seats = new Set<number>();
  for (let i = 0; i < feet.count; i++) {
    if (Math.abs(feet.getY(i) - 0.069) < 1e-5 && Math.abs(feet.getZ(i) - 0.105) < 0.08) seats.add(feet.getX(i));
  }
  assert.ok(Math.min(...seats) < -0.8 && Math.max(...seats) > 0.8);
  for (const x of [-0.56, 0, 0.56]) {
    let tail = Infinity;
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(p.getX(i) - x) < 0.01 && Math.abs(p.getZ(i) - 0.105) < 0.07) tail = Math.min(tail, p.getY(i));
    }
    assert.ok(Math.abs(tail - 0.069) < 1e-5);
  }
});
