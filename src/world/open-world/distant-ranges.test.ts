import assert from 'node:assert/strict';
import { test } from 'node:test';
import { townFogDensity } from '../../render/night-sky.ts';
import { crestElevation, DISTANT_RANGES, distantRangeGeometry, hazeShare, landShare, rangeVeil, RANGE_REACH } from './distant-ranges.ts';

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

test('each illuminated inland slope faces up and shares its normal across the inland seam', () => {
  const { segments, layers, rows } = DISTANT_RANGES;
  const mesh = distantRangeGeometry();
  const normal = mesh.getAttribute('normal');
  const position = mesh.getAttribute('position');
  const stride = segments + 1;
  for (let layer = 0; layer < layers.length; layer++) {
    let upward = 0, samples = 0;
    for (let row = 0; row <= rows; row++) {
      const start = (layer * (rows + 1) + row) * stride;
      for (const field of [position, normal]) {
        assert.ok(Math.abs(field.getX(start) - field.getX(start + segments)) < 1e-5);
        assert.ok(Math.abs(field.getY(start) - field.getY(start + segments)) < 1e-5);
        assert.ok(Math.abs(field.getZ(start) - field.getZ(start + segments)) < 1e-5);
      }
      for (let i = start + segments / 2; i < start + segments; i++) {
        const x = normal.getX(i), y = normal.getY(i), z = normal.getZ(i);
        assert.ok(y > 0 && Math.abs(Math.hypot(x, y, z) - 1) < 1e-5);
        upward += y;
        samples++;
      }
    }
    assert.ok(upward / samples > 0.65);
  }
  mesh.dispose();
});

test('the coastal foothills sometimes crest above the layer behind them', () => {
  const { segments, layers } = DISTANT_RANGES;
  for (let layer = 1; layer < layers.length; layer++) {
    const front = layers[layer - 1], back = layers[layer];
    assert.ok(front && back);
    let visible = 0, hidden = 0;
    for (let i = segments / 2; i < segments; i++) {
      const angle = i / segments * Math.PI * 2;
      if (crestElevation(angle, front) > crestElevation(angle, back)) hidden++;
      else visible++;
    }
    assert.ok(hidden > 0 && visible > 0);
  }
});

test('rain hides the ranges behind the same fog as the hills in front of them', () => {
  for (const sunset of [0, 1]) for (const day of [0, 0.5, 1]) {
    assert.equal(rangeVeil(townFogDensity({ day, rain: 0 }, sunset)), 0);
    assert.ok(rangeVeil(townFogDensity({ day, rain: 1 }, sunset)) > 0.99);
  }
});
