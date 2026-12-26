import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_SETTINGS, formatFovOffset, formatLighting, formatRenderScale, formatSensitivity, formatWeather, parseSettings, serializeSettings, stepFovOffset, stepLighting, stepRenderScale, stepSensitivity, stepWeather } from './game-settings.ts';

test('missing or broken stored settings fall back to defaults', () => {
  assert.deepEqual(parseSettings(null), DEFAULT_SETTINGS);
  assert.deepEqual(parseSettings('not json'), DEFAULT_SETTINGS);
  assert.deepEqual(parseSettings('[1,2]'), { ...DEFAULT_SETTINGS });
});

test('stored settings are clamped and snapped to their steps', () => {
  const parsed = parseSettings(JSON.stringify({ version: 3, fovOffset: 97, sensitivity: 1.33, cameraShake: false, motionEffects: 'yes', showFps: false, weather: 'clear', lighting: 'sunset' }));
  assert.equal(parsed.fovOffset, 20);
  assert.equal(parsed.sensitivity, 1.4);
  assert.equal(parsed.cameraShake, false);
  assert.equal(parsed.motionEffects, true);
  assert.equal(parsed.showFps, false);
  assert.equal(parsed.weather, 'clear');
  assert.equal(parsed.lighting, 'sunset');
});

test('a new player starts in the live day/night cycle', () => {
  assert.equal(DEFAULT_SETTINGS.lighting, 'cycle');
  assert.equal(DEFAULT_SETTINGS.weather, 'dynamic');
});

test('speed units default to km/h for old or malformed saves and round-trip independently of other preferences', () => {
  assert.equal(DEFAULT_SETTINGS.speedUnit, 'km/h');
  const saved = { version: 3, lighting: 'sunset', weather: 'clear', showFps: false };
  const metric = { ...DEFAULT_SETTINGS, lighting: 'sunset', weather: 'clear', showFps: false } as const;
  assert.deepEqual(parseSettings(JSON.stringify(saved)), metric);
  for (const speedUnit of ['knots', 1, null]) {
    assert.deepEqual(parseSettings(JSON.stringify({ ...saved, speedUnit })), metric);
  }
  const imperial = parseSettings(serializeSettings({ ...metric, speedUnit: 'mph' }));
  assert.deepEqual(imperial, { ...metric, speedUnit: 'mph' });
  assert.deepEqual(parseSettings(serializeSettings({ ...imperial, speedUnit: 'km/h' })), metric);
});

test('settings saved before the live cycle move to it once, then keep the player choice', () => {
  const old = parseSettings(JSON.stringify({ version: 2, fovOffset: 5, weather: 'rain', lighting: 'night' }));
  assert.equal(old.lighting, 'cycle');
  assert.equal(old.weather, 'dynamic');
  assert.equal(old.fovOffset, 5);
  const chosen = parseSettings(serializeSettings({ ...old, weather: 'clear', lighting: 'afternoon' }));
  assert.equal(chosen.lighting, 'afternoon');
  assert.equal(chosen.weather, 'clear');
  assert.equal(chosen.fovOffset, 5);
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
  assert.equal(formatWeather('dynamic'), 'Dynamic');
  assert.equal(formatWeather('rain'), 'Coastal Rain');
  assert.equal(formatLighting('cycle'), 'Day / Night Cycle');
  assert.equal(formatLighting('afternoon'), 'Golden Hour');
  assert.equal(formatLighting('sunset'), 'Malibu Sunset');
  assert.equal(formatLighting('night'), 'Neon Night');
});

test('weather and lighting modes cycle cleanly and preserve defaults for older stored settings', () => {
  assert.equal(parseSettings('{"fovOffset":5}').weather, 'dynamic');
  assert.equal(parseSettings('{"version":3,"weather":"invalid","lighting":"noon"}').lighting, 'cycle');
  assert.equal(stepWeather('dynamic', 1), 'clear');
  assert.equal(stepWeather('clear', 1), 'rain');
  assert.equal(stepWeather('rain', 1), 'dynamic');
  assert.equal(stepLighting('cycle', 1), 'afternoon');
  assert.equal(stepLighting('afternoon', 1), 'sunset');
  assert.equal(stepLighting('sunset', 1), 'night');
  assert.equal(stepLighting('night', 1), 'cycle');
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
  assert.equal(parseSettings('{"fovOffset":5}').autoScale, true);
  assert.equal(parseSettings('{"autoScale":false}').autoScale, false);
});
