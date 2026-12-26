import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { paintFlakes, paintRain } from './car-finish-maps.ts';

const SIZE = { edge: 1024, pixels: 1024 * 1024 } as const;

test('the shipped finish has two reproducible RGBA layers', () => {
  const pixels = gunzipSync(readFileSync('public/textures/car-finish.bin'));
  const stride = SIZE.pixels * 4;
  assert.equal(pixels.length, 2 * stride);
  assert.ok(pixels.subarray(0, stride).equals(paintFlakes()));
  assert.ok(pixels.subarray(stride).equals(paintRain()));
});

test('the shipped paint tile reproduces neutral normals, varied roughness and tint', () => {
  const data = paintFlakes();
  for (const [channel, centre] of [128, 128, 128, 210].entries()) {
    let sum = 0;
    let deviation = 0;
    for (let i = channel; i < data.length; i += 4) {
      const value = data.readUInt8(i);
      sum += value;
      deviation += Math.abs(value - centre);
    }
    assert.ok(Math.abs(sum / SIZE.pixels - centre) < 2);
    assert.ok(deviation / SIZE.pixels > 8);
  }
});

test('the shipped rain tile keeps dry texels flat and bends reflections both ways', () => {
  const data = paintRain();
  let coverage = 0;
  let dryErrors = 0;
  let directions = 0;
  for (let i = 0; i < data.length; i += 4) {
    const x = data.readUInt8(i) - 128;
    const y = data.readUInt8(i + 1) - 128;
    const wet = data.readUInt8(i + 2);
    coverage += wet / 255;
    if (!wet && (x || y)) dryErrors++;
    if (x > 75) directions |= 1;
    if (x < -75) directions |= 2;
    if (y > 75) directions |= 4;
    if (y < -75) directions |= 8;
  }
  assert.equal(dryErrors, 0);
  assert.equal(directions, 15);
  assert.ok(coverage / SIZE.pixels > 0.12 && coverage / SIZE.pixels < 0.25);
});
