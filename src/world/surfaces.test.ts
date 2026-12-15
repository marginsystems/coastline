import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { SURFACE_NAMES, SURFACES, UNROUGH_SURFACES, surfaceFiles, withRetries } from './surfaces.ts';

const KTX2_MAGIC = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb];
const file = (name: string, kind: string): string => `public/${SURFACES.directory}/${name}_${kind}.ktx2`;

test('every surface ships its colour and normal maps', () => {
  for (const name of SURFACE_NAMES) {
    for (const kind of ['diff', 'nor_gl']) assert.ok(existsSync(file(name, kind)), `${file(name, kind)} is missing`);
  }
});

test('a surface has a roughness map exactly when it is not listed as unrough', () => {
  const unrough = new Set<string>(UNROUGH_SURFACES);
  for (const name of SURFACE_NAMES) assert.equal(existsSync(file(name, 'rough')), !unrough.has(name), `${name} roughness map`);
});

test('the preload covers every surface map in the build and nothing else', () => {
  const shipped = readdirSync(`public/${SURFACES.directory}`).filter(name => /_(diff|nor_gl|rough)\.ktx2$/.test(name)).map(name => `${SURFACES.directory}/${name}`).sort();
  assert.deepEqual([...surfaceFiles()].sort(), shipped);
});

test('surface maps ship only as 2K KTX2 with a full mip chain', () => {
  const leftover = readdirSync(`public/${SURFACES.directory}`).filter(name => /_(diff|nor_gl|rough)\.(jpg|png|webp)$/.test(name));
  assert.deepEqual(leftover, []);
  for (const url of surfaceFiles()) {
    const bytes = readFileSync(`public/${url}`);
    assert.deepEqual([...bytes.subarray(0, 8)], KTX2_MAGIC, `${url} is not KTX2`);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    assert.equal(view.getUint32(20, true), 2048, `${url} width`);
    assert.equal(view.getUint32(24, true), 2048, `${url} height`);
    assert.equal(view.getUint32(40, true), 12, `${url} mip levels`);
  }
});

test('a surface load retries with a growing delay, then gives up', async () => {
  const waits: number[] = [];
  let calls = 0;
  const flaky = (): Promise<string> => ++calls < 3 ? Promise.reject(new Error('cold edge')) : Promise.resolve('map');
  assert.equal(await withRetries(flaky, 3, 100, async ms => { waits.push(ms); }), 'map');
  assert.deepEqual(waits, [100, 200]);
  calls = -10;
  await assert.rejects(withRetries(flaky, 2, 100, async () => undefined), /cold edge/);
});
