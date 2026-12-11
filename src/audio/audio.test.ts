import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeEngineVolume, computeSurfaceLoops, engineToneGain, MIX, musicDuckGain } from './audio.ts';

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

test('computeSurfaceLoops silences tire skid, wet road, and off-road gravel loops while airborne', () => {
  const groundDrift = computeSurfaceLoops(
    { racing: true, airborne: false, drifting: true, onRoad: true, slip: 0.7, speed: 35, rain: 0.8 },
    true,
  );
  assert.ok(groundDrift.skid > 0 && groundDrift.skidDeep > 0 && groundDrift.roadWet > 0);
  assert.equal(groundDrift.gravel, 0);

  const groundSand = computeSurfaceLoops(
    { racing: true, airborne: false, drifting: false, onRoad: false, slip: 0, speed: 24, rain: 0 },
    true,
  );
  assert.ok(groundSand.gravel > 0);

  const airOverSand = computeSurfaceLoops(
    { racing: true, airborne: true, drifting: true, onRoad: false, slip: 0.8, speed: 40, rain: 1 },
    true,
  );
  assert.deepEqual(airOverSand, { skid: 0, skidDeep: 0, roadWet: 0, gravel: 0 });

  const airOverRoad = computeSurfaceLoops(
    { racing: true, airborne: true, drifting: true, onRoad: true, slip: 0.8, speed: 40, rain: 1 },
    true,
  );
  assert.deepEqual(airOverRoad, { skid: 0, skidDeep: 0, roadWet: 0, gravel: 0 });
});
