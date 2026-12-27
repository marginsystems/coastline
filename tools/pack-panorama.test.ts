import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { access, cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { decodePanorama } from '../src/render/panorama-rgbe.ts';
import { PANORAMA } from '../src/render/sky-panorama.ts';
import { packBuiltPanorama, packPanorama } from './pack-panorama.ts';

test('the built 4K sky matches all half-float channels in the original using both gzip paths', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'coastline-sky-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await cp('public/hdr', join(folder, 'hdr'), { recursive: true });
  await packBuiltPanorama(folder);
  await assert.rejects(access(join(folder, PANORAMA.path)), { code: 'ENOENT' });
  const original = await readFile('public/' + PANORAMA.path);
  const packed = await readFile(join(folder, PANORAMA.packed));
  assert.ok(packed.length < original.length / 2);
  const manifest = JSON.parse(await readFile(join(folder, 'hdr/sky.json'), 'utf8'));
  assert.equal('hdr/' + manifest.runtime.file, PANORAMA.packed);
  assert.equal(manifest.runtime.sha256, createHash('sha256').update(packed).digest('hex'));
  const expected = new HDRLoader().parse(new Uint8Array(original).buffer);
  assert.ok(expected.data instanceof Uint16Array);
  const reference = Buffer.from(expected.data.buffer, expected.data.byteOffset, expected.data.byteLength);
  const native = Object.getOwnPropertyDescriptor(globalThis, 'DecompressionStream');
  assert.ok(native);
  t.after(() => { Object.defineProperty(globalThis, 'DecompressionStream', native); });
  const source = new Blob([packed]);
  for (const fallback of [false, true]) {
    if (fallback) Reflect.deleteProperty(globalThis, 'DecompressionStream');
    const pixels = await decodePanorama({ source, packed: true });
    assert.equal(pixels.width, expected.width);
    assert.equal(pixels.height, expected.height);
    assert.equal(pixels.data.length, 4096 * 2048 * 4);
    assert.ok(Buffer.from(pixels.data.buffer).equals(reference));
  }
});

test('the build refuses to modify the source folder or pack unsupported scanlines', async () => {
  await assert.rejects(packBuiltPanorama('public'), /separate output/);
  const header = new TextEncoder().encode('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2048 +X 4096\n');
  for (const invalid of [[0], [255], [2, 42], [255, 1, 0]]) {
    const truncated = new Uint8Array([...header, 2, 2, 16, 0, ...invalid]);
    assert.throws(() => packPanorama(truncated), /Invalid 4K RGBE/);
  }
  assert.throws(() => packPanorama(new Uint8Array(12)), /Invalid 4K RGBE/);
});
