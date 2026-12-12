import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pedestrianDetailEnd, pedestrianSides } from './pedestrian-view.ts';
import { pedestrianMaterial } from './pedestrian-material.ts';

test('exactly one opaque pedestrian body is present through each detail boundary', () => {
  const material = pedestrianMaterial();
  assert.ok(!material.transparent && material.depthWrite && material.opacity === 1);
  for (const detail of [40, 90]) {
    const end = pedestrianDetailEnd(detail);
    for (const distance of [0, end - 1, end, end + 1]) {
      const { near, far } = pedestrianSides(distance, end);
      assert.equal(near, distance < end);
      assert.notEqual(near, far);
    }
  }
});
