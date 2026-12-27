import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { decodePanorama, decodePanoramaRgbe, PANORAMA_RGBE } from './panorama-rgbe.ts';

test('incomplete RGBE planes and damaged compressed streams cannot become textures', async () => {
  assert.throws(() => decodePanoramaRgbe(new Uint8Array(256)), /Invalid packed sky dimensions/);
  await assert.rejects(decodePanorama({ source: new Blob(['invalid']), packed: true }));
});

test('the gzip fallback rejects both a wrong size and a short result in a full-sized buffer', async (t) => {
  const native = Object.getOwnPropertyDescriptor(globalThis, 'DecompressionStream');
  assert.ok(native);
  t.after(() => { Object.defineProperty(globalThis, 'DecompressionStream', native); });
  Reflect.deleteProperty(globalThis, 'DecompressionStream');
  const data = gzipSync(new Uint8Array(256));
  const load = () => decodePanorama({ source: new Blob([data]), packed: true });
  await assert.rejects(load(), /Invalid packed sky trailer/);
  data.writeUInt32LE(PANORAMA_RGBE.width * PANORAMA_RGBE.height * 4, data.length - 4);
  await assert.rejects(load(), /Invalid packed sky dimensions/);
});

test('the source panorama path also accepts flat Radiance images in development', async () => {
  const header = '#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 1\n';
  const source = new Blob([header, new Uint8Array([32, 44, 64, 128])]);
  const image = await decodePanorama({ source, packed: false });
  assert.equal(image.width, 1);
  assert.equal(image.height, 1);
  assert.equal(image.data.length, 4);
});
