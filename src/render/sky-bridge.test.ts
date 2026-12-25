import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { bridgeSky, SKY_BRIDGE, skyShares } from './sky-bridge.ts';

const STEPS = Array.from({ length: 101 }, (_, i) => i / 100);

function skyLight(daylight: number): { readonly up: number; readonly down: number } {
  const { night, day } = skyShares(daylight), fill = new THREE.HemisphereLight(0x000000, 0x000000, 0.7);
  bridgeSky(fill, daylight);
  return {
    up: fill.color.g * fill.intensity + night * SKY_BRIDGE.night.sky[1] + day * SKY_BRIDGE.day.sky[1],
    down: fill.groundColor.g * fill.intensity + night * SKY_BRIDGE.night.ground[1] + day * SKY_BRIDGE.day.ground[1],
  };
}

test('only one sky map is in use at any moment, and the swap happens while neither shows', () => {
  for (const daylight of STEPS) {
    const { night, day, gap } = skyShares(daylight);
    assert.equal(Math.min(night, day), 0, `daylight ${daylight}`);
    assert.ok(Math.abs(night + day + gap - 1) < 1e-9);
  }
  assert.deepEqual(skyShares(SKY_BRIDGE.dayIn[0]), { night: 0, day: 0, gap: 1 });
});

test('dawn never gets darker than the night before it', () => {
  const night = skyLight(0);
  for (const daylight of STEPS) {
    const { up, down } = skyLight(daylight);
    assert.ok(up >= night.up - 1e-6, `sky at ${daylight}: ${up}`);
    assert.ok(down >= night.down - 1e-6, `ground at ${daylight}: ${down}`);
  }
});

test('the light from above only grows as the sun comes up, without a jump', () => {
  let before = skyLight(0).up;
  for (const daylight of STEPS) {
    const { up } = skyLight(daylight);
    assert.ok(up >= before - 1e-6 && up - before < 0.03, `daylight ${daylight}: ${before} to ${up}`);
    before = up;
  }
});

test('full night and full day keep the plain sky light as it is', () => {
  for (const daylight of [0, 0.2, 0.9, 1]) {
    const fill = new THREE.HemisphereLight(0x7488aa, 0x2e2c36, 0.78), { color, groundColor } = fill.clone();
    bridgeSky(fill, daylight);
    assert.deepEqual([fill.color, fill.groundColor], [color, groundColor]);
  }
});
