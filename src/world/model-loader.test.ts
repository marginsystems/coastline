import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchModelEarly, loadModel, modelLoader } from './model-loader.ts';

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
