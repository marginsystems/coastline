import assert from 'node:assert/strict';
import { test } from 'node:test';
import { vergePanel } from './verge-fence.ts';

test('each loose verge panel carries support to the ground near both ends and the pins align with the supports', () => {
  const { planks, pins } = vergePanel();
  planks.computeBoundingBox();
  const bounds = planks.boundingBox;
  assert.ok(bounds);
  assert.ok(Math.abs(bounds.max.y - 0.94) < 0.001);
  assert.ok(Math.abs(bounds.max.z - 1.44) < 0.001);
  const wood = planks.getAttribute('position'), fasteners = pins.getAttribute('position');
  for (const side of [-1, 1]) {
    let ground = 0, bolts = 0;
    for (let i = 0; i < wood.count; i++) {
      if (wood.getZ(i) * side > 1.2 && Math.abs(wood.getY(i)) < 0.001) ground++;
    }
    for (let i = 0; i < fasteners.count; i++) {
      if (fasteners.getZ(i) * side > 1.2 && fasteners.getX(i) > 0.056) bolts++;
    }
    assert.ok(ground >= 4 && bolts > 10);
  }
  planks.dispose();
  pins.dispose();
});
