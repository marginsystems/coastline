import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createStormThunderTracker,
  createWorldPassByTracker,
  measureWorldDraft,
  WEATHER_AUDIO,
} from './weather-audio.ts';

test('measureWorldDraft detects slipstream directly behind same-direction Malibu traffic and ignores oncoming or slow cars', () => {
  const aheadSame = { x: 0.4, z: 12, yaw: 0, speed: 16 };
  const oncoming = { x: 0.2, z: 12, yaw: Math.PI, speed: 16 };
  const farLateral = { x: 4.0, z: 12, yaw: 0, speed: 16 };

  const draft = measureWorldDraft(0, 0, 0, 34, [aheadSame]);
  assert.ok(draft > 0.5, `expected strong slipstream draft, got ${draft}`);
  assert.equal(measureWorldDraft(0, 0, 0, 10, [aheadSame]), 0, 'too slow to draft');
  assert.equal(measureWorldDraft(0, 0, 0, 34, [oncoming]), 0, 'ignores oncoming traffic');
  assert.equal(measureWorldDraft(0, 0, 0, 34, [farLateral]), 0, 'ignores traffic outside lateral wake');
});

test('createWorldPassByTracker fires stereo pass-by once per pass and rearms after separation', () => {
  const tracker = createWorldPassByTracker();
  const oncoming = { x: -3.2, z: 1.5, yaw: Math.PI, speed: 18 };
  const first = tracker.step(true, 0, 0, 0, 30, 1, 0, [oncoming]);
  assert.ok(first);
  assert.equal(first.oncoming, true);
  assert.ok(first.pan < 0, 'car on left pans left');
  assert.ok(first.volume >= WEATHER_AUDIO.passByVolumeMin);

  const repeat = tracker.step(true, 0, 0, 0, 30, 1, 0, [oncoming]);
  assert.equal(repeat, null, 'does not re-trigger while still adjacent');

  oncoming.z = -30;
  tracker.step(true, 0, 0, 0, 30, 1, 0, [oncoming]);
  oncoming.z = 1.0;
  const second = tracker.step(true, 0, 0, 0, 30, 1, 0, [oncoming]);
  assert.ok(second, 'rearms after leaving separation radius');

  const dualTracker = createWorldPassByTracker();
  const nearCar = { x: -2.0, z: 1.0, yaw: Math.PI, speed: 20 };
  const widerCar = { x: 4.5, z: 1.0, yaw: Math.PI, speed: 20 };
  const loudest = dualTracker.step(true, 0, 0, 0, 30, 1, 0, [nearCar, widerCar]);
  assert.ok(loudest && loudest.pan < 0, 'emits loudest car first');
  const remaining = dualTracker.step(true, 0, 0, 0, 30, 1, 0, [nearCar, widerCar]);
  assert.ok(remaining && remaining.pan > 0, 'does not drop second simultaneous pass-by');
});

test('createStormThunderTracker stays quiet in clear weather and fires muffled thunder under shelter', () => {
  const tracker = createStormThunderTracker(() => 0.4);
  assert.equal(tracker.step(0.1, 0, 10), null);

  const open = tracker.step(0.95, 0, 6);
  assert.ok(open);
  assert.equal(open.sound, 'thunder-1');

  const shelteredTracker = createStormThunderTracker(() => 0.4);
  const sheltered = shelteredTracker.step(0.95, 1, 6);
  assert.ok(sheltered && sheltered.volume < open.volume);
});
