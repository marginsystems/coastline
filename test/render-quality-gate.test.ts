import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DYNAMIC_GOVERNOR, DYNAMIC_LEVELS, DynamicScaleGovernor } from '../src/render/dynamic-scale.ts';
import { budgetedPixelRatio, FULL_QUALITY, MIN_PIXEL_RATIO, NATIVE_PIXEL_BUDGET } from '../src/render/quality.ts';
import { RENDER } from '../src/render/stage.ts';

const RETINA_VIEWPORT = { width: 1728, height: 918, dpr: 2 } as const;

test('Retina displays keep full native pixel ratio and never collapse into sub-Retina budgets', () => {
  assert.ok(NATIVE_PIXEL_BUDGET >= 9_000_000, `NATIVE_PIXEL_BUDGET (${NATIVE_PIXEL_BUDGET}) must allow full Retina rendering`);
  assert.ok(MIN_PIXEL_RATIO >= 0.6, `MIN_PIXEL_RATIO (${MIN_PIXEL_RATIO}) must stay >= 0.6`);
  const ratio = budgetedPixelRatio(FULL_QUALITY, RETINA_VIEWPORT.dpr, RETINA_VIEWPORT.width, RETINA_VIEWPORT.height);
  assert.equal(ratio, 2, '1728x918 @ 2x Retina must render at 2.0x (3456x1836)');
  assert.equal(Math.floor(RETINA_VIEWPORT.width * ratio), 3456);
  assert.equal(Math.floor(RETINA_VIEWPORT.height * ratio), 1836);
});

test('FULL_QUALITY preserves 4x hardware MSAA, GTAO, bloom, shadows, and coastal air', () => {
  assert.ok(FULL_QUALITY.msaaSamples >= 4, `FULL_QUALITY.msaaSamples (${FULL_QUALITY.msaaSamples}) must stay >= 4`);
  assert.equal(FULL_QUALITY.ambientOcclusion, true);
  assert.equal(FULL_QUALITY.bloom, true);
  assert.ok(FULL_QUALITY.shadowMapSize >= 2048);
  assert.ok(FULL_QUALITY.coastalAirSteps >= 8);
  assert.equal(FULL_QUALITY.grassDensity, 1);
  assert.ok(RENDER.aoIntensity >= 0.9);
  assert.ok(RENDER.bloomStrength > 0);
  assert.ok(RENDER.exposure >= 1.0);
});

test('dynamic scaling never disables MSAA or AO, never introduces shadow stride lag, and never collapses Retina below 2560x1350', () => {
  assert.ok(DYNAMIC_GOVERNOR.minPixels >= 1_920 * 1_080, `minPixels (${DYNAMIC_GOVERNOR.minPixels}) must never drop to 720p`);
  for (const [index, level] of DYNAMIC_LEVELS.entries()) {
    assert.ok(level.msaaSamples >= 4, `DYNAMIC_LEVELS[${index}].msaaSamples (${level.msaaSamples}) must stay >= 4`);
    assert.equal(level.ambientOcclusion, true, `DYNAMIC_LEVELS[${index}].ambientOcclusion must stay enabled`);
    assert.equal(level.shadowStride, 1, `DYNAMIC_LEVELS[${index}].shadowStride (${level.shadowStride}) must stay 1`);
    assert.ok(level.coastalAirSteps >= 4, `DYNAMIC_LEVELS[${index}].coastalAirSteps (${level.coastalAirSteps}) must stay >= 4`);
    assert.ok(level.scale >= 0.75, `DYNAMIC_LEVELS[${index}].scale (${level.scale}) must stay >= 0.75`);
    assert.ok(level.grassDensity >= 0.55, `DYNAMIC_LEVELS[${index}].grassDensity (${level.grassDensity}) must stay >= 0.55`);
    assert.ok(level.treeDetailMetres >= 70, `DYNAMIC_LEVELS[${index}].treeDetailMetres (${level.treeDetailMetres}) must stay >= 70`);
    assert.ok(level.townDetailMetres >= 115, `DYNAMIC_LEVELS[${index}].townDetailMetres (${level.townDetailMetres}) must stay >= 115`);
  }

  const nativeRatio = budgetedPixelRatio(FULL_QUALITY, RETINA_VIEWPORT.dpr, RETINA_VIEWPORT.width, RETINA_VIEWPORT.height);
  const nativeWidth = Math.round(RETINA_VIEWPORT.width * nativeRatio);
  const nativeHeight = Math.round(RETINA_VIEWPORT.height * nativeRatio);
  const nativePixels = nativeWidth * nativeHeight;

  const governor = new DynamicScaleGovernor();
  for (let i = 0; i < 2000; i++) governor.observe(40, nativePixels);
  const deepest = governor.effectiveFor(nativePixels);
  const drawnWidth = Math.floor(RETINA_VIEWPORT.width * nativeRatio * deepest.scale);
  const drawnHeight = Math.floor(RETINA_VIEWPORT.height * nativeRatio * deepest.scale);

  assert.ok(drawnWidth >= 2560, `deepest Retina drawnWidth (${drawnWidth}) collapsed below 2560`);
  assert.ok(drawnHeight >= 1350, `deepest Retina drawnHeight (${drawnHeight}) collapsed below 1350`);
  assert.ok(drawnWidth * drawnHeight >= 2560 * 1350, `deepest Retina pixels (${drawnWidth * drawnHeight}) collapsed below 2560x1350`);
  assert.ok(deepest.msaaSamples >= 4);
  assert.equal(deepest.ambientOcclusion, true);
  assert.equal(deepest.shadowStride, 1);
});

test('stage places SMAA strictly after OutputPass and keeps 4x MSAA fallback', () => {
  const source = readFileSync('src/render/stage.ts', 'utf8');
  assert.ok(source.includes('createMorphologyAntialias()'), 'stage.ts must build SMAA via createMorphologyAntialias()');
  assert.ok(source.includes('morphologyInsertIndex(composer.passes, output)'), 'stage.ts must insert SMAA via morphologyInsertIndex after OutputPass');
  assert.equal(source.includes('composer.insertPass(morphology, composer.passes.indexOf(output))'), false, 'stage.ts must never insert SMAA before OutputPass in linear HDR');
  assert.equal(/dynamicLevel:\s*DynamicLevel\s*=\s*DYNAMIC_LEVELS\[0\]\s*\?\?\s*\{[^}]*msaaSamples:\s*[012]\b/.test(source), false, 'stage.ts fallback dynamicLevel must keep 4x MSAA');
});
