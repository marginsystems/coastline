import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeEngineVolume, engineToneGain, MIX, musicDuckGain } from './audio.ts';

test('computeEngineVolume silences engine on foot while keeping garage idle and full driving output', () => {
  assert.equal(
    computeEngineVolume({ racing: false, throttle: 0, rpm: 0, engineScale: 0 }),
    0,
  );
  assert.equal(
    computeEngineVolume({ racing: true, throttle: 1, rpm: 1, engineScale: 0 }),
    0,
  );

  const garageIdle = computeEngineVolume({ racing: false, throttle: 0, rpm: 0, engineScale: 1 });
  assert.ok(Math.abs(garageIdle - MIX.engine * MIX.lobbyEngine) < 1e-6);

  const defaultIdle = computeEngineVolume({ racing: false, throttle: 0, rpm: 0 });
  assert.ok(Math.abs(defaultIdle - MIX.engine * MIX.lobbyEngine) < 1e-6);

  const cruising = computeEngineVolume({ racing: true, throttle: 0.5, rpm: 0.5, engineScale: 1 });
  const redline = computeEngineVolume({ racing: true, throttle: 1, rpm: 1, engineScale: 1 });
  assert.ok(cruising > garageIdle && redline > cruising);
  assert.ok(Math.abs(redline - MIX.engine) < 1e-6);

  assert.ok(musicDuckGain(true, 1) >= MIX.music * MIX.minMusicShare - 1e-6);
  assert.ok(engineToneGain(1, true, true, 1) > engineToneGain(0, false, false, 0));
});
