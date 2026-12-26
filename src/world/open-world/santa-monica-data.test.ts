import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Vector3 } from 'three';
import { PANORAMA } from '../../render/sky-panorama.ts';
import { decodeMountainSurface, type RangeGrid } from './santa-monica-data.ts';

function survey(overrides: Partial<RangeGrid> = {}): ArrayBuffer {
  const grid: RangeGrid = {
    version: 1, width: 2, height: 1, angle: 0.1, radii: [2000, 2420], quantum: 0.5,
    origin: [0, 0], skyScale: 1, bounceScale: 1, samples: 128, bounces: 4, blender: '4.5',
    skyHash: 'a'.repeat(64), sourceHash: 'b'.repeat(64), ...overrides,
  };
  const header = new TextEncoder().encode(JSON.stringify(grid));
  const low = [39, 80, 80, 80, 80, 144, 7, 7, 7, 7, 144, 7, 7, 7, 7];
  const high = [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0];
  const planes = [10, 11, 20, 21, 30, 31, 40, 41, 50, 51];
  const bytes = Uint8Array.from([0, 0, 0, 0, ...header, ...low, ...high, ...planes]);
  new DataView(bytes.buffer).setUint32(0, header.length, true);
  return bytes.buffer;
}

test('signed two-axis residuals recover metre elevations and upward triangles in bake UV order', () => {
  const { positions, uv, strips, indices } = decodeMountainSurface(survey());
  assert.deepEqual([...positions.filter((_, i) => i % 3 === 1)], [-10, 30, 70, 190, 222, 254]);
  assert.deepEqual([...uv], [0, 0, 0.5, 0, 1, 0, 0, 1, 0.5, 1, 1, 1]);
  assert.deepEqual(strips, [12]);
  assert.deepEqual([...indices], [0, 1, 3, 1, 4, 3, 1, 2, 4, 2, 5, 4]);
  const point = (i: number): Vector3 => new Vector3().fromArray(positions, i * 3);
  assert.ok(point(0).x < 0 && point(2).x > 0);
  assert.equal(point(4).z, -2420);
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = indices.subarray(i, i + 3);
    assert.ok(a !== undefined && b !== undefined && c !== undefined);
    assert.ok(point(b).sub(point(a)).cross(point(c).sub(point(a))).y > 0);
  }
});

test('world XZ normals use one-sided corner slopes and centred slopes inside a facet', () => {
  const { normal } = decodeMountainSurface(survey());
  assert.equal(normal.length, 5 * 3 * 2);
  function check(i: number, bearing: number, across: number, outward: number): void {
    const n = new Vector3(-across, 1, outward).normalize().applyAxisAngle(new Vector3(0, 1, 0), -bearing);
    assert.deepEqual([...normal.subarray(i * 2, i * 2 + 2)], [Math.round(128 + 127 * n.x), Math.round(128 + 127 * n.z)]);
  }
  check(0, -0.1, 20 / 100, 100 / 200);
  check(6, -0.05, 36 / 220, 196 / 420);
  check(14, 0.1, 16 / 121, 92 / 220);
});

test('each texel receives east and west horizons, east and west bounce, and separate skylight', () => {
  const { sunlight, skylight } = decodeMountainSurface(survey());
  assert.deepEqual([...sunlight], [10, 20, 30, 40, 11, 21, 31, 41]);
  assert.deepEqual([...skylight], [50, 51]);
});

test('invalid grids, incomplete planes and impossible heights fail before upload', () => {
  const data = survey();
  assert.throws(() => decodeMountainSurface(data.slice(0, 3)), /header/);
  assert.throws(() => decodeMountainSurface(data.slice(0, 20)), /header/);
  assert.throws(() => decodeMountainSurface(data.slice(0, -1)), /dimensions/);
  for (const invalid of [{ width: 0 }, { height: 1.5 }, { version: 2 }, { quantum: 0 }, { angle: 4 }]) {
    assert.throws(() => decodeMountainSurface(survey(invalid)), /grid/);
  }
  assert.throws(() => decodeMountainSurface(survey({ radii: [2200, 2200] })), /grid/);
  const highPlane = 4 + new DataView(data).getUint32(0, true) + 5 * 3;
  new Uint8Array(data)[highPlane] = 255;
  assert.throws(() => decodeMountainSurface(data), /elevation/);
});

test('the shipped USGS relief and directional bakes match Malibu and the deployed sky', () => {
  const file = gunzipSync(readFileSync('public/models/scenery/santa-monica.bin'));
  const { grid, positions, strips, indices, sunlight, skylight } = decodeMountainSurface(Uint8Array.from(file).buffer);
  const { width, height } = grid;
  assert.deepEqual([width, height, grid.quantum], [1280, 240, 0.5]);
  assert.deepEqual(grid.radii, [2200, 16400]);
  assert.deepEqual(grid.origin, [-118.708, 34.022]);
  assert.ok(Math.abs(grid.angle - 115 * Math.PI / 180) < 1e-8);
  assert.equal(grid.sourceHash, '28fb065b1f33a57bee117377c65558e004488b97d5c61ec4f13c763b9b837afb');
  assert.equal(grid.skyHash, createHash('sha256').update(readFileSync('public/' + PANORAMA.path)).digest('hex'));
  assert.ok(grid.samples > 0 && grid.bounces > 0);
  assert.equal(indices.length, width * height * 6);
  let offset = 0;
  for (const count of strips) {
    assert.equal(indices[offset], offset / (height * 6));
    offset += count;
  }
  assert.equal(offset, indices.length);
  const skyline = new Float32Array(width + 1);
  for (let i = 0; i < positions.length; i += 3) {
    const col = (i / 3) % (width + 1);
    const slope = (positions[i + 1] ?? 0) / Math.hypot(positions[i] ?? 0, positions[i + 2] ?? 0);
    skyline[col] = Math.max(skyline[col] ?? 0, slope);
  }
  assert.equal(skyline[0], 0);
  assert.equal(skyline[width], 0);
  assert.ok(skyline.filter((slope) => slope > 0.04).length > width / 4);
  assert.ok(new Set(skyline.map((slope) => Math.round(slope * 1000))).size > 40);
  const channels = [0, 1, 2, 3].map((c) => sunlight.filter((_, i) => i % 4 === c));
  for (const channel of [...channels, skylight]) {
    assert.equal(channel.length, width * height);
    assert.ok(new Set(channel).size > 10);
  }
  assert.notDeepEqual(channels[0], channels[1]);
  assert.notDeepEqual(channels[2], channels[3]);
});
