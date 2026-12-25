import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { joinKtx2, KTX2, levelSpans } from './ktx2-parts.ts';
import { replaceImage, sharpenOrder, sharpUrl, SURFACE_NAMES, SURFACES, UNROUGH_SURFACES, surfaceFiles, withRetries } from './surfaces.ts';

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

test('every surface map starts at 1K and its sharp part completes a 2K file with a full mip chain', () => {
  const leftover = readdirSync(`public/${SURFACES.directory}`).filter(name => /_(diff|nor_gl|rough)\.(jpg|png|webp)$/.test(name));
  assert.deepEqual(leftover, []);
  for (const url of surfaceFiles()) {
    const small = readFileSync(`public/${url}`), whole = joinKtx2(small, readFileSync(`public/${sharpUrl(url)}`));
    for (const [bytes, side, levels] of [[small, 1024, 11], [whole, 2048, 12]] as const) {
      assert.deepEqual([...bytes.subarray(0, 8)], KTX2_MAGIC, `${url} is not KTX2`);
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), spans = [...levelSpans(bytes)].reverse();
      assert.deepEqual([view.getUint32(KTX2.width, true), view.getUint32(KTX2.height, true), spans.length], [side, side, levels], url);
      const end = spans.reduce((at, { offset, length }) => {
        assert.equal(offset, at, `${url} has a hole between its levels`);
        return offset + length;
      }, spans[0]?.offset ?? 0);
      assert.equal(end, bytes.length, url);
    }
  }
});

test('the sharp parts cover every surface map once, street surfaces first', () => {
  const shipped = readdirSync(`public/${SURFACES.sharpDirectory}`).map(name => `${SURFACES.sharpDirectory}/${name}`).sort();
  assert.deepEqual(surfaceFiles().map(sharpUrl).sort(), shipped);
  assert.deepEqual([...sharpenOrder()].sort(), [...surfaceFiles()].sort());
  assert.deepEqual(sharpenOrder().slice(0, 3), surfaceFiles().filter(url => url.includes('/asphalt_')));
});

test('a sharper image replaces the picture of a texture and keeps how it is laid', () => {
  const image = (side: number): THREE.CompressedTexture => new THREE.CompressedTexture([{ data: new Uint8Array(8), width: side, height: side }], side, side);
  const laid = image(1024), whole = image(2048);
  laid.repeat.set(3, 2);
  laid.wrapS = THREE.RepeatWrapping;
  laid.colorSpace = THREE.SRGBColorSpace;
  const before = laid.version;
  replaceImage(laid, whole);
  assert.equal(laid.source, whole.source);
  assert.equal(laid.mipmaps[0]?.width, 2048);
  assert.ok(laid.version > before);
  assert.deepEqual([laid.repeat.x, laid.repeat.y, laid.wrapS, laid.colorSpace], [3, 2, THREE.RepeatWrapping, THREE.SRGBColorSpace]);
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
