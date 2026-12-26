import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeStreetProbes, type ProbeGrid } from './street-probe-data.ts';

const GRID: ProbeGrid = {
  version: 1, width: 5, depth: 5, spacing: 2, coarse: 2, origin: [-4, -4],
  heights: [0.38, 1.72, 4.2, 8.4], count: 35, masked: 1,
  ranges: [[1, 1, 1], [1, 1, 1]], floorRange: 85,
  openSky: [0, 0.5, 0, 0.1, 0.5, 0.6, 0.7],
  samples: 128, bounces: 4, sun: [1, 0, 0], skyHash: '', sceneHash: '',
};

function sampleFile(options: Partial<ProbeGrid> = {}) {
  const header = new TextEncoder().encode(JSON.stringify({ ...GRID, ...options }));
  const cells = GRID.width * GRID.depth;
  const bytes = new Uint8Array(4 + header.length + cells * 2 + GRID.count * 14);
  new DataView(bytes.buffer).setUint32(0, header.length, true);
  bytes.set(header, 4);
  const mask = bytes.subarray(header.length + 4, header.length + 4 + cells);
  for (let z = 0; z < GRID.depth; z += GRID.coarse) {
    for (let x = 0; x < GRID.width; x += GRID.coarse) mask[z * GRID.width + x] = 15;
  }
  mask[12] = 30;
  bytes[header.length + 4 + cells + 6] = 21;
  let at = header.length + 4 + 2 * cells;
  for (const count of [8, 9, 9, 9]) {
    for (const solar of [false, true]) {
      const channels = solar ? [255, 128, 128, 0, 32, 192, -48] : [128, 128, 128, 96, 0, 96, 0];
      for (const code of channels) {
        bytes[at] = code;
        at += count;
      }
    }
  }
  return { mask, bytes };
}

test('the two light sources retain their direction, energy, ambient and color across four probe heights', () => {
  const { grid, data } = decodeStreetProbes(sampleFile().bytes.buffer);
  assert.deepEqual(grid, GRID);
  assert.equal(data.length, 25 * 4 * 16);
  const pixel = (layer: number, cell: number) => Array.from(data.subarray((layer * 25 + cell) * 4, (layer * 25 + cell + 1) * 4));
  for (let layer = 0; layer < 16; layer += 4) {
    assert.deepEqual(pixel(layer, 0), [128, 128, 128, 96]);
    assert.deepEqual(pixel(layer + 1, 24), [96, 96, 96, 255]);
    assert.deepEqual(pixel(layer + 2, 24), [255, 128, 128, 0]);
    assert.deepEqual(pixel(layer + 3, 0), [224, 192, 144, 0]);
    assert.equal(pixel(layer + 3, 6)[3], 21);
  }
  assert.deepEqual(pixel(1, 12), [0, 0, 0, 0]);
  assert.deepEqual(pixel(0, 12), [128, 128, 128, 0]);
  assert.deepEqual(pixel(1, 6), [72, 72, 72, 191]);
  assert.deepEqual(pixel(1, 7), [48, 48, 48, 128]);
  assert.deepEqual(pixel(5, 6), [96, 96, 96, 255]);
  assert.deepEqual(pixel(5, 12), [96, 96, 96, 255]);
});

test('a corrupt bake cannot allocate an oversized texture or move light across missing cells', () => {
  assert.throws(() => decodeStreetProbes(new ArrayBuffer(1)), /Truncated/);
  assert.throws(() => decodeStreetProbes(sampleFile({ width: 4097 }).bytes.buffer), /grid/);
  assert.throws(() => decodeStreetProbes(sampleFile({ heights: [1, 2, 3, 3] }).bytes.buffer), /grid/);
  assert.throws(() => decodeStreetProbes(sampleFile({ ranges: [[1, 0, 2], [1, 1, 1]] }).bytes.buffer), /grid/);
  assert.throws(() => decodeStreetProbes(sampleFile().bytes.buffer.slice(0, -1)), /dimensions/);
  const bad = sampleFile();
  bad.mask[12] = 31;
  assert.throws(() => decodeStreetProbes(bad.bytes.buffer), /intersects a solid/);
  const missing = sampleFile();
  missing.mask[0] = 0;
  assert.throws(() => decodeStreetProbes(missing.bytes.buffer), /count mismatch/);
  missing.mask[1] = 15;
  assert.throws(() => decodeStreetProbes(missing.bytes.buffer), /anchor/);
});
