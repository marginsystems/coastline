import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localCharacterUrl, NO_LOCAL_ASSETS, parseLocalManifest } from './local-assets.ts';

test('parseLocalManifest parses safe character and motion overlay names and ignores invalid paths', () => {
  assert.deepEqual(parseLocalManifest(null), NO_LOCAL_ASSETS);
  const parsed = parseLocalManifest({
    sounds: ['engine'],
    cast: ['driver'],
    motion: 'motion-local',
    character: 'character-crypto',
  });
  assert.equal(parsed.motion, 'motion-local');
  assert.equal(parsed.character, 'character-crypto');
  assert.ok(localCharacterUrl('character-crypto').endsWith('/models/character-crypto.glb'));

  const rejected = parseLocalManifest({
    sounds: ['../bad'],
    cast: ['bad/path'],
    motion: '../evil',
    character: '../character-crypto',
  });
  assert.deepEqual(rejected, NO_LOCAL_ASSETS);
});
