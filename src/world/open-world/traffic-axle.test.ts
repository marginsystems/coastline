import assert from 'node:assert/strict';
import { test } from 'node:test';
import { measureTrafficAxle } from './traffic-axle.ts';

const corners = [
  { cx: -0.75, cz: 1.25, front: true },
  { cx: 0.75, cz: 1.25, front: true },
  { cx: -0.875, cz: -1.5, front: false },
  { cx: 0.875, cz: -1.5, front: false },
];

test('fleet contacts use signed model coordinates and weight each tyre equally across mesh splits', () => {
  const expected = { halfTrack: 0.8125, rear: -1.5, front: 1.25 };
  assert.deepEqual(measureTrafficAxle(corners), expected);
  assert.deepEqual(measureTrafficAxle([
    ...corners,
    { cx: 0.8125, cz: -1.625, front: false },
    { cx: 0.9375, cz: -1.375, front: false },
  ]), expected);
});

test('a wheel-less or incomplete model cannot provide traffic contact centres', () => {
  assert.equal(measureTrafficAxle([]), undefined);
  const incomplete = corners.slice(0, 3);
  assert.equal(measureTrafficAxle(incomplete), undefined);
  for (const [cx, cz] of [[0, -1], [0.7, 0], [0.7, 1], [NaN, -1], [0.7, -Infinity]] as const) {
    assert.equal(measureTrafficAxle([...incomplete, { cx, cz, front: false }]), undefined);
  }
});
