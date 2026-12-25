import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { showWhenPrepared } from './loaded-scenery.ts';

test('loaded scenery stays out of the scene until it is prepared', async () => {
  const group = new THREE.Group(), loaded = new THREE.Group(), first = new THREE.Mesh(), second = new THREE.Mesh();
  loaded.add(first, second);
  let finish = (): void => undefined;
  const shown = showWhenPrepared(group, loaded, () => new Promise<void>((resolve) => { finish = resolve; }));
  await Promise.resolve();
  assert.equal(group.children.length, 0);
  finish();
  await shown;
  assert.deepEqual(group.children, [first, second]);
});

test('loaded scenery is still shown when preparing it fails or is not asked for', async (t) => {
  t.mock.method(console, 'error', () => undefined);
  for (const prepare of [undefined, () => Promise.reject(new Error('no shader'))]) {
    const group = new THREE.Group(), loaded = new THREE.Group();
    loaded.add(new THREE.Mesh());
    await showWhenPrepared(group, loaded, prepare);
    assert.equal(group.children.length, 1);
  }
});
