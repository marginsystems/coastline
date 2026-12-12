import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_SETTINGS, formatFovOffset, formatRenderScale, formatSensitivity, parseSettings, stepFovOffset, stepRenderScale, stepSensitivity } from './game-settings.ts';

test('missing or broken stored settings fall back to defaults', () => {
  assert.deepEqual(parseSettings(null), DEFAULT_SETTINGS);
  assert.deepEqual(parseSettings('not json'), DEFAULT_SETTINGS);
  assert.deepEqual(parseSettings('[1,2]'), { ...DEFAULT_SETTINGS });
});

test('stored settings are clamped and snapped to their steps', () => {
  const parsed = parseSettings(JSON.stringify({ fovOffset: 97, sensitivity: 1.33, cameraShake: false, motionEffects: 'yes', showFps: false }));
  assert.equal(parsed.fovOffset, 20);
  assert.equal(parsed.sensitivity, 1.4);
  assert.equal(parsed.cameraShake, false);
  assert.equal(parsed.motionEffects, true);
  assert.equal(parsed.showFps, false);
});

test('steppers stop at their limits', () => {
  assert.equal(stepFovOffset(20, 1), 20);
  assert.equal(stepFovOffset(-10, -1), -10);
  assert.equal(stepFovOffset(0, 1), 5);
  assert.equal(stepSensitivity(1, 1), 1.2);
  assert.equal(stepSensitivity(0.4, -1), 0.4);
});

test('labels read as settings, not raw numbers', () => {
  assert.equal(formatFovOffset(0), 'Default');
  assert.equal(formatFovOffset(10), '+10°');
  assert.equal(formatFovOffset(-5), '-5°');
  assert.equal(formatSensitivity(1.2), '1.2×');
});

test('render scale preserves full resolution for older settings and saves the selected step', () => {
  assert.equal(parseSettings('{"fovOffset":5}').renderScale, 1);
  assert.equal(parseSettings('{"renderScale":0.74}').renderScale, 0.75);
  assert.equal(parseSettings('{"renderScale":"0.5"}').renderScale, 1);
  assert.equal(stepRenderScale(1, -1), 0.75);
  assert.equal(stepRenderScale(0.75, -1), 0.5);
  assert.equal(stepRenderScale(0.5, -1), 0.5);
  assert.equal(stepRenderScale(1, 1), 1);
  assert.equal(formatRenderScale(0.75), '75%');
});
