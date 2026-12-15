import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { modelLoader } from './model-loader.ts';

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
