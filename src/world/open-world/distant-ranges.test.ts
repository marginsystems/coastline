import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crestElevation, DISTANT_RANGES, distantRangeGeometry, hazeShare, landShare, RANGE_REACH } from './distant-ranges.ts';

test('every range vertex stays inside the camera far plane', () => {
  const position = distantRangeGeometry().getAttribute('position');
  let farthest = 0;
  for (let i = 0; i < position.count; i++) farthest = Math.max(farthest, Math.hypot(position.getX(i), position.getY(i), position.getZ(i)));
  assert.ok(farthest < RANGE_REACH.far, `farthest vertex ${farthest.toFixed(0)} m`);
});

test('ridgelines are layered from near to far with rising skylines', () => {
  const samples = 720;
  const means = DISTANT_RANGES.layers.map((layer) => {
    let sum = 0, count = 0;
    for (let i = 0; i < samples; i++) {
      const angle = (i / samples) * Math.PI * 2;
      if (landShare(angle) < 1) continue;
      sum += crestElevation(angle, layer);
      count++;
    }
    return sum / count;
  });
  for (let i = 1; i < means.length; i++) assert.ok((means[i] ?? 0) > (means[i - 1] ?? 0), `layer ${i} skyline should rise above layer ${i - 1}`);
  const radii = DISTANT_RANGES.layers.map((layer) => layer.radius);
  assert.deepEqual([...radii].sort((a, b) => a - b), radii);
});

test('silhouettes carry detail finer than a few pixels', () => {
  const layer = DISTANT_RANGES.layers[0];
  const step = (Math.PI * 2) / DISTANT_RANGES.segments;
  let wiggle = 0;
  for (let i = 0; i < 400; i++) {
    const angle = -Math.PI / 2 + i * step;
    wiggle += Math.abs(crestElevation(angle + step, layer) - 2 * crestElevation(angle, layer) + crestElevation(angle - step, layer));
  }
  assert.ok(wiggle / 400 > 1e-5, 'crest second differences should not vanish');
});

test('aerial perspective thickens with distance and toward the foot', () => {
  const near = DISTANT_RANGES.layers[0].distance, far = DISTANT_RANGES.layers[3].distance;
  assert.ok(hazeShare(far, 1) > hazeShare(near, 1));
  assert.ok(hazeShare(near, 0) > hazeShare(near, 1));
  assert.ok(hazeShare(far, 0) < 1);
});

test('the sea side has no ranges', () => {
  assert.equal(landShare(Math.PI / 2), 0);
  assert.equal(landShare(-Math.PI / 2), 1);
});
