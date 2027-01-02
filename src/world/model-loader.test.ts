import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FileLoader, type WebGLRenderer } from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import {
  bindTextureTranscoder,
  disposeIdleTranscoder,
  fetchModelEarly,
  hasActiveTranscoder,
  holdTextureTranscoder,
  ktx2WorkerLimit,
  loadModel,
  MODEL_TEXTURES,
  modelLoader,
  resetTranscoderForTest,
  warmTextureTranscoder,
} from './model-loader.ts';

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? sources(join(dir, entry.name)) : entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [join(dir, entry.name)] : []);
}

test('models load only through the loader that decodes KTX2 textures', () => {
  const direct = [...sources('src'), ...sources('tools')].filter(file => file !== join('src', 'world', 'model-loader.ts') && readFileSync(file, 'utf8').includes('new GLTFLoader('));
  assert.deepEqual(direct, []);
});

test('a model with KTX2 textures refuses to load until the renderer binds the transcoder', async () => {
  const data = readFileSync(join('public', 'models', 'scenery', 'delineator.glb'));
  await assert.rejects(modelLoader().parseAsync(Uint8Array.from(data).buffer, ''), /KTX2/);
});

test('texture decoding shares the early Basis downloads and can retry a failed preload', async (t) => {
  const loader = new KTX2Loader();
  const requests: string[] = [];
  let online = false;
  t.mock.method(FileLoader.prototype, 'loadAsync', async (url: string) => {
    requests.push(url);
    if (!url.endsWith('.wasm')) return '';
    if (!online) throw new Error('cold edge');
    return new ArrayBuffer(1);
  });
  warmTextureTranscoder(loader);
  const first = loader.transcoderPending;
  assert.ok(first);
  assert.equal(requests.length, 2);
  assert.equal(loader.init(), first);
  await assert.rejects(first, /cold edge/);
  assert.equal(loader.transcoderPending, null);
  online = true;
  const retry = loader.init();
  warmTextureTranscoder(loader);
  assert.equal(loader.init(), retry);
  await retry;
  assert.deepEqual(requests.slice(2), requests.slice(0, 2));
  loader.dispose();
});

test('a model fetched early is downloaded once, and a failed early download is tried again', async (t) => {
  const file = readFileSync(join('public', 'models', 'scenery', 'delineator.glb')), asked: string[] = [];
  let online = true;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    asked.push(url);
    return online ? new Response(Uint8Array.from(file)) : new Response(null, { status: 503 });
  });
  await Promise.all([fetchModelEarly('models/early.glb'), fetchModelEarly('models/early.glb')]);
  await assert.rejects(loadModel('models/early.glb'), /KTX2/);
  assert.deepEqual(asked, ['models/early.glb']);
  online = false;
  assert.equal(await fetchModelEarly('models/late.glb'), null);
  await assert.rejects(loadModel('models/late.glb'), (error: Error) => !/KTX2/.test(error.message));
});

test('ktx2WorkerLimit caps workers to 2 on constrained or mobile devices and keeps 4 on desktop', () => {
  assert.equal(ktx2WorkerLimit({ deviceMemory: 16, hardwareConcurrency: 8, userAgent: 'Mozilla/5.0 Macintosh', coarsePointer: false }), MODEL_TEXTURES.workerLimit);
  assert.equal(ktx2WorkerLimit({ deviceMemory: 4, hardwareConcurrency: 8, userAgent: 'Mozilla/5.0 Macintosh', coarsePointer: false }), MODEL_TEXTURES.constrainedWorkerLimit);
  assert.equal(ktx2WorkerLimit({ deviceMemory: 8, hardwareConcurrency: 4, userAgent: 'Mozilla/5.0 Macintosh', coarsePointer: false }), MODEL_TEXTURES.constrainedWorkerLimit);
  assert.equal(ktx2WorkerLimit({ deviceMemory: 8, hardwareConcurrency: 8, userAgent: 'Mozilla/5.0 Android Mobile', coarsePointer: false }), MODEL_TEXTURES.constrainedWorkerLimit);
  assert.equal(ktx2WorkerLimit({ deviceMemory: 8, hardwareConcurrency: 8, userAgent: 'Mozilla/5.0', coarsePointer: true }), MODEL_TEXTURES.constrainedWorkerLimit);
});

test('idle KTX2Loader disposes only when unheld and re-creates lazily when a later model needs transcoding', (t) => {
  resetTranscoderForTest();
  t.after(() => resetTranscoderForTest());
  const fakeRenderer = {
    extensions: { has: () => false, get: () => null },
  } as unknown as WebGLRenderer;

  const first = bindTextureTranscoder(fakeRenderer);
  assert.equal(hasActiveTranscoder(), true);
  const release = holdTextureTranscoder();
  assert.equal(disposeIdleTranscoder(), false);
  assert.equal(hasActiveTranscoder(), true);

  release();
  assert.equal(disposeIdleTranscoder(), true);
  assert.equal(hasActiveTranscoder(), false);

  const recreated = bindTextureTranscoder(fakeRenderer);
  assert.notEqual(recreated, first);
  assert.equal(hasActiveTranscoder(), true);
});
