import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pedestrianDetailEnd, pedestrianSides, selectNearCrowdIndices } from './pedestrian-view.ts';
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

test('selectNearCrowdIndices prioritizes closest pedestrians and enforces skinned driver and total budgets', () => {
  const entries = [
    { distanceSquared: 90, driving: true, wantNear: true },
    { distanceSquared: 10, driving: true, wantNear: true },
    { distanceSquared: 25, driving: true, wantNear: true },
    { distanceSquared: 16, driving: true, wantNear: true },
    { distanceSquared: 40, driving: true, wantNear: true },
    { distanceSquared: 12, driving: false, wantNear: true },
    { distanceSquared: 50, driving: false, wantNear: true },
    { distanceSquared: 5, driving: false, wantNear: false },
  ];
  const selected = selectNearCrowdIndices(entries, entries.length, 4, 2);
  assert.deepEqual(selected, [1, 5, 3, 6]);
});
