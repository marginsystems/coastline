import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mulberry32 } from '../../sim/rng.ts';
import { rankEven, SEA_MAP, seaMap, seaMapPixels, seaSlopes } from './sea-map.ts';

const size = 128, pixels = seaMapPixels(size);
const channel = (at: number): Float32Array => Float32Array.from({ length: size * size }, (_, k) => pixels[k * 4 + at] ?? 0);

function likeness(field: Float32Array, di: number, dj: number): number {
  const mean = field.reduce((sum, v) => sum + v, 0) / field.length;
  let shared = 0, own = 0;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const a = (field[j * size + i] ?? 0) - mean, b = (field[((j + dj + size) % size) * size + (i + di + size) % size] ?? 0) - mean;
    shared += a * b;
    own += a * a;
  }
  return shared / own;
}

test('the foam web is random in every direction, with no stripes', () => {
  const web = channel(2);
  for (let angle = 0; angle < Math.PI; angle += Math.PI / 16) for (const reach of [16, 24, 40]) {
    const like = likeness(web, Math.round(Math.cos(angle) * reach), Math.round(Math.sin(angle) * reach));
    assert.ok(Math.abs(like) < 0.2, `${like.toFixed(2)} at ${reach} texels, ${angle.toFixed(2)} rad`);
  }
});

test('the map tiles: the step over the edge is no larger than the steps inside', () => {
  for (const at of [0, 1, 2, 3]) {
    const field = channel(at), step = (i: number): number => {
      let sum = 0;
      for (let j = 0; j < size; j++) sum += Math.abs((field[j * size + (i + 1) % size] ?? 0) - (field[j * size + i] ?? 0));
      return sum / size;
    };
    const inside = Array.from({ length: size - 1 }, (_, i) => step(i));
    assert.ok(step(size - 1) <= Math.max(...inside) * 1.05, `channel ${at}`);
  }
});

test('waves lean both ways and as steeply as asked', () => {
  const { x, z } = seaSlopes(mulberry32(5), size), mean = (field: Float32Array): number => field.reduce((sum, v) => sum + v, 0) / field.length;
  assert.ok(Math.abs(mean(x)) < 0.01 && Math.abs(mean(z)) < 0.01);
  assert.ok(Math.abs(Math.sqrt(mean(x.map((v) => v * v)) + mean(z.map((v) => v * v))) - SEA_MAP.slopeSpread) < 1e-3);
});

test('evened out, any share of the web covers the same share of the sea', () => {
  const even = rankEven(Float32Array.from({ length: 5000 }, (_, i) => (i / 5000) ** 3));
  for (const cover of [0.1, 0.35, 0.8]) assert.ok(Math.abs(even.filter((v) => v > 1 - cover).length / even.length - cover) < 0.03);
});

test('every sea shares one map, however often a world is built', () => {
  assert.equal(seaMap(), seaMap());
});
