import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyDynamicToTier, DYNAMIC_LEVELS, DynamicScaleGovernor } from './dynamic-scale.ts';
import { FULL_QUALITY } from './quality.ts';

const RETINA_PIXELS = 3456 * 1836;
const HD_PIXELS = 1280 * 720;

test('dynamic governor waits through warmup before stepping down detail and scale while keeping MSAA, shadows, and coastal air intact', () => {
  const gov = new DynamicScaleGovernor();
  for (let i = 0; i < 80; i++) {
    const res = gov.observe(32, RETINA_PIXELS);
    assert.equal(res.changed, false);
    assert.equal(res.level, 0);
  }
  let steppedToLevel1 = false;
  for (let i = 0; i < 160; i++) {
    const res = gov.observe(32, RETINA_PIXELS);
    if (res.changed && res.level === 1) {
      steppedToLevel1 = true;
      assert.equal(res.scale, 1);
      assert.equal(res.msaaSamples, 4);
      assert.equal(res.shadowStride, 1);
      assert.ok(res.grassDensity < 1);
      break;
    }
  }
  assert.equal(steppedToLevel1, true);
  let steppedToLevel2 = false;
  for (let i = 0; i < 240; i++) {
    const res = gov.observe(32, RETINA_PIXELS);
    if (res.changed && res.level === 2) {
      steppedToLevel2 = true;
      assert.equal(res.scale, DYNAMIC_LEVELS[2]?.scale);
      assert.equal(res.msaaSamples, 4);
      assert.equal(res.shadowStride, 1);
      break;
    }
  }
  assert.equal(steppedToLevel2, true);
  for (const level of DYNAMIC_LEVELS) {
    assert.equal(level.msaaSamples, 4);
    assert.equal(level.shadowStride, 1);
    assert.equal(level.ambientOcclusion, true);
    assert.ok(level.coastalAirSteps >= 4);
    assert.ok(level.scale >= 0.75);
  }
});

test('dynamic governor preserves native pixel scale on 720p displays while keeping shadows smooth and recovers cleanly', () => {
  const gov = new DynamicScaleGovernor();
  for (let i = 0; i < 650; i++) gov.observe(34, HD_PIXELS);
  const low = gov.effectiveFor(HD_PIXELS);
  assert.equal(low.scale, 1);
  assert.equal(low.shadowStride, 1);
  assert.ok(low.grassDensity < 0.7);
  const adapted = applyDynamicToTier(FULL_QUALITY, low);
  assert.equal(adapted.grassDensity, low.grassDensity);
  assert.equal(adapted.shadowMapSize, FULL_QUALITY.shadowMapSize);
  assert.ok(adapted.coastalAirSteps >= 4);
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
