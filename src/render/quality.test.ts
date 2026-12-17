import assert from 'node:assert/strict';
import { test } from 'node:test';
import { budgetedPixelRatio, FULL_QUALITY, NATIVE_PIXEL_BUDGET } from './quality.ts';

test('the single graphics setting keeps Rainline crisp within the responsive Retina pixel budget', () => {
  assert.equal(FULL_QUALITY.msaaSamples, 2);
  assert.equal(FULL_QUALITY.morphologicalAA, true);
  assert.equal(FULL_QUALITY.ambientOcclusion, true);
  assert.equal(FULL_QUALITY.bloom, true);
  assert.equal(FULL_QUALITY.shadowMapSize, 2048);
  assert.equal(FULL_QUALITY.grassDensity, 1);
  assert.ok(FULL_QUALITY.hillOakMetres > 0);
  assert.ok(FULL_QUALITY.coastalAirSteps > 0);
  assert.equal(FULL_QUALITY.pixelBudget, NATIVE_PIXEL_BUDGET);
});

test('a retina laptop window stays inside the pixel budget instead of rendering 6M+ pixels', () => {
  const ratio = budgetedPixelRatio(FULL_QUALITY, 2, 1728, 915);
  assert.ok(ratio >= 1.125 && ratio <= 1.5);
  assert.ok(1728 * 915 * ratio * ratio <= NATIVE_PIXEL_BUDGET);
});

test('a 4K window stays inside the native pixel budget', () => {
  const ratio = budgetedPixelRatio(FULL_QUALITY, 2, 3840, 2160);
  assert.ok(3840 * 2160 * ratio * ratio <= NATIVE_PIXEL_BUDGET);
});
