import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeEngineVolume, computeRainLoops, computeSurfaceLoops, computeWindLoop, engineToneGain, MIX, musicDuckGain } from './audio.ts';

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

test('computeWindLoop stays silent on foot, scales with speed/boost/airborne, and softens under shelter', () => {
  const onFoot = computeWindLoop({ racing: false, speed: 50, boosting: true, airborne: true, shelter: 0 });
  assert.equal(onFoot.volume, 0);

  const cruise = computeWindLoop({ racing: true, speed: 30, boosting: false, airborne: false, shelter: 0 });
  const fast = computeWindLoop({ racing: true, speed: 60, boosting: false, airborne: false, shelter: 0 });
  const boosted = computeWindLoop({ racing: true, speed: 60, boosting: true, airborne: false, shelter: 0 });
  const jumping = computeWindLoop({ racing: true, speed: 60, boosting: false, airborne: true, shelter: 0 });
  const sheltered = computeWindLoop({ racing: true, speed: 60, boosting: false, airborne: false, shelter: 1 });

  assert.ok(cruise.volume > 0 && fast.volume > cruise.volume);
  assert.ok(boosted.volume > fast.volume && boosted.rate > fast.rate);
  assert.ok(jumping.volume > fast.volume);
  assert.ok(sheltered.volume < fast.volume && sheltered.volume > 0);
});

test('computeRainLoops and computeSurfaceLoops respond to shelter, residual road wetness, and brake lockup', () => {
  const dry = computeRainLoops(0, 0);
  assert.deepEqual(dry, { light: 0, heavy: 0 });

  const openStorm = computeRainLoops(0.9, 0);
  const shelteredStorm = computeRainLoops(0.9, 1);
  assert.ok(openStorm.light > 0 && openStorm.heavy > 0);
  assert.ok(shelteredStorm.light < openStorm.light && shelteredStorm.light > 0);
  assert.ok(shelteredStorm.heavy < openStorm.heavy && shelteredStorm.heavy > 0);

  const wetAfterRain = computeSurfaceLoops(
    { racing: true, airborne: false, drifting: false, onRoad: true, slip: 0, speed: 32, rain: 0, wetness: 0.7 },
    true,
  );
  assert.ok(wetAfterRain.roadWet > 0);
  assert.equal(wetAfterRain.skid, 0);

  const dryDrift = computeSurfaceLoops(
    { racing: true, airborne: false, drifting: true, onRoad: true, slip: 0.65, speed: 30, rain: 0, wetness: 0 },
    true,
  );
  const wetDrift = computeSurfaceLoops(
    { racing: true, airborne: false, drifting: true, onRoad: true, slip: 0.65, speed: 30, rain: 0, wetness: 1 },
    true,
  );
  assert.ok(wetDrift.skid < dryDrift.skid && wetDrift.skidDeep < dryDrift.skidDeep);

  const hardBrake = computeSurfaceLoops(
    { racing: true, airborne: false, drifting: false, onRoad: true, slip: 0.02, speed: 24, rain: 0, braking: true },
    true,
  );
  const slowBrake = computeSurfaceLoops(
    { racing: true, airborne: false, drifting: false, onRoad: true, slip: 0.02, speed: 6, rain: 0, braking: true },
    true,
  );
  assert.ok(hardBrake.skid > 0);
  assert.equal(hardBrake.skidDeep, 0);
  assert.equal(slowBrake.skid, 0);
});
