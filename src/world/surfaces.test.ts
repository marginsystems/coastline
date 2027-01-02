import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { textureUploadCacheKey } from '../render/texture-release.ts';
import { joinKtx2, KTX2, levelSpans } from './ktx2-parts.ts';
import {
  alignSurfaceSampler,
  replaceImage,
  resetSurfacesForTest,
  seedSurfaceScanForTest,
  sharpenOrder,
  sharpenScan,
  sharpUrl,
  SURFACE_NAMES,
  SURFACES,
  tiledTexture,
  UNROUGH_SURFACES,
  surfaceFiles,
  withRetries,
} from './surfaces.ts';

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

test('compressedScans align sampler cache keys with tiledTexture and clone without bumping source version', (t) => {
  resetSurfacesForTest();
  t.after(() => resetSurfacesForTest());
  const url = `${SURFACES.directory}/asphalt_diff.ktx2`;
  const held = new THREE.CompressedTexture([{ data: new Uint8Array(16), width: 4, height: 4 }], 4, 4);
  const initialized: THREE.Texture[] = [];
  seedSurfaceScanForTest(url, held, undefined, { initTexture(tex) { initialized.push(tex); } });
  const versionBefore = held.source.version;
  const tiledA = tiledTexture(url, true, 2, 3);
  const tiledB = tiledTexture(url, true, 5, 7);
  assert.equal(held.source.version, versionBefore);
  assert.equal(textureUploadCacheKey(tiledA), textureUploadCacheKey(held));
  assert.equal(textureUploadCacheKey(tiledB), textureUploadCacheKey(held));
  assert.equal(initialized.length, 3);
  assert.equal(alignSurfaceSampler(new THREE.CompressedTexture([], 1, 1), `${SURFACES.directory}/asphalt_nor_gl.ktx2`).colorSpace, THREE.NoColorSpace);
});

test('sharpenScan releases shared 2K mipmaps only after every texture in stale uploads and late clones reuse the uploaded GPU entry', async (t) => {
  resetSurfacesForTest();
  t.after(() => resetSurfacesForTest());
  const url = `${SURFACES.directory}/asphalt_diff.ktx2`;
  const smallBytes = readFileSync(`public/${url}`);
  const sharpBytes = readFileSync(`public/${sharpUrl(url)}`);
  t.mock.method(globalThis, 'fetch', async () => new Response(Uint8Array.from(sharpBytes)));

  const held = new THREE.CompressedTexture([{ data: new Uint8Array(16), width: 4, height: 4 }], 4, 4);
  seedSurfaceScanForTest(url, held, smallBytes);
  const cloneA = tiledTexture(url, true, 2, 2);
  const cloneB = tiledTexture(url, true, 4, 4);
  assert.ok(cloneA instanceof THREE.CompressedTexture && cloneB instanceof THREE.CompressedTexture);

  const wholeMips = [{ data: new Uint8Array(64), width: 8, height: 8 }];
  const whole = new THREE.CompressedTexture(wholeMips, 8, 8);
  const initialized: THREE.Texture[] = [];
  await sharpenScan(url, async () => whole, {
    initTexture(texture: THREE.Texture) {
      initialized.push(texture);
    },
  });

  assert.equal(initialized.length, 3);
  assert.ok(wholeMips[0]?.data instanceof Uint8Array);
  held.onUpdate?.(held);
  assert.ok(wholeMips[0]?.data instanceof Uint8Array);
  cloneA.onUpdate?.(cloneA);
  assert.ok(wholeMips[0]?.data instanceof Uint8Array);
  cloneB.onUpdate?.(cloneB);
  assert.equal(wholeMips[0]?.data, null);

  resetSurfacesForTest();
  const uploadedSources = new Map<unknown, { version: number; keys: Set<string> }>();
  let gpuUploads = 0;
  const webglLikeRenderer = {
    initTexture(texture: THREE.Texture) {
      const key = textureUploadCacheKey(texture);
      let entry = uploadedSources.get(texture.source);
      if (!entry) {
        entry = { version: -1, keys: new Set() };
        uploadedSources.set(texture.source, entry);
      }
      const forceUpload = !entry.keys.has(key);
      entry.keys.add(key);
      if (texture.source.version !== entry.version || forceUpload) {
        if (texture instanceof THREE.CompressedTexture) {
          for (const mip of texture.mipmaps) {
            assert.ok(mip.data instanceof Uint8Array, 'GPU upload must never read null mipmap data');
          }
        }
        gpuUploads += 1;
        entry.version = texture.source.version;
        texture.onUpdate?.(texture);
      }
    },
  };
  const held2 = new THREE.CompressedTexture([{ data: new Uint8Array(16), width: 4, height: 4 }], 4, 4);
  seedSurfaceScanForTest(url, held2, smallBytes, webglLikeRenderer);
  assert.equal(gpuUploads, 1);
  const earlyClone = tiledTexture(url, true, 3, 3);
  assert.equal(gpuUploads, 1);
  const whole2Mips = [{ data: new Uint8Array(64), width: 8, height: 8 }];
  await sharpenScan(url, async () => new THREE.CompressedTexture(whole2Mips, 8, 8), webglLikeRenderer);
  assert.equal(gpuUploads, 2);
  assert.equal(whole2Mips[0]?.data, null);
  const lateClone = tiledTexture(url, true, 9, 9);
  assert.equal(gpuUploads, 2);
  assert.equal(lateClone.source, earlyClone.source);
  assert.equal(textureUploadCacheKey(lateClone), textureUploadCacheKey(held2));
});
