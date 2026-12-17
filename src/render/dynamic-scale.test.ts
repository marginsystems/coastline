import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyDynamicToTier, DYNAMIC_LEVELS, DynamicScaleGovernor } from './dynamic-scale.ts';
import { FULL_QUALITY } from './quality.ts';

const RETINA_PIXELS = 3456 * 1836;
const HD_PIXELS = 1280 * 720;

test('dynamic governor waits through warmup then steps down shadow cadence, detail, AO, MSAA, and scale', () => {
  const gov = new DynamicScaleGovernor();
  for (let i = 0; i < 30; i++) {
    const res = gov.observe(32, RETINA_PIXELS);
    assert.equal(res.changed, false);
    assert.equal(res.level, 0);
  }
  let steppedToLevel1 = false;
  for (let i = 0; i < 120; i++) {
    const res = gov.observe(32, RETINA_PIXELS);
    if (res.changed && res.level === 1) {
      steppedToLevel1 = true;
      assert.equal(res.scale, 1);
      assert.equal(res.msaaSamples, 2);
      assert.equal(res.shadowStride, 2);
      assert.ok(res.grassDensity < 1);
      break;
    }
  }
  assert.equal(steppedToLevel1, true);
  let steppedToLevel2 = false;
  for (let i = 0; i < 160; i++) {
    const res = gov.observe(32, RETINA_PIXELS);
    if (res.changed && res.level === 2) {
      steppedToLevel2 = true;
      assert.equal(res.scale, DYNAMIC_LEVELS[2]?.scale);
      assert.equal(res.msaaSamples, 2);
      break;
    }
  }
  assert.equal(steppedToLevel2, true);
  for (let i = 0; i < 400; i++) gov.observe(36, RETINA_PIXELS);
  const deepest = gov.effectiveFor(RETINA_PIXELS);
  assert.equal(deepest.ambientOcclusion, false);
  assert.equal(deepest.msaaSamples, 0);
  assert.ok(deepest.shadowStride >= 3);
  assert.ok(deepest.scale <= 0.72);
});

test('dynamic governor preserves native pixel scale on 720p displays while reducing shadow and geometry load and recovers cleanly', () => {
  const gov = new DynamicScaleGovernor();
  for (let i = 0; i < 650; i++) gov.observe(34, HD_PIXELS);
  const low = gov.effectiveFor(HD_PIXELS);
  assert.equal(low.scale, 1);
  assert.ok(low.shadowStride >= 2);
  assert.ok(low.grassDensity < 0.5);
  const adapted = applyDynamicToTier(FULL_QUALITY, low);
  assert.equal(adapted.grassDensity, low.grassDensity);
  assert.equal(adapted.shadowMapSize, FULL_QUALITY.shadowMapSize);
  const before = gov.activeLevel;
  assert.ok(before > 0);
  for (let i = 0; i < 900; i++) gov.observe(12, HD_PIXELS);
  assert.ok(gov.activeLevel < before);
});

test('disabling dynamic governor restores full quality and ignores frame spikes', () => {
  const gov = new DynamicScaleGovernor();
  for (let i = 0; i < 200; i++) gov.observe(700, RETINA_PIXELS);
  assert.equal(gov.activeLevel, 0);
  for (let i = 0; i < 320; i++) gov.observe(32, RETINA_PIXELS);
  assert.ok(gov.activeLevel > 0);
  assert.equal(gov.setEnabled(false), true);
  assert.equal(gov.activeLevel, 0);
  assert.deepEqual(gov.effectiveFor(RETINA_PIXELS), DYNAMIC_LEVELS[0]);
});
