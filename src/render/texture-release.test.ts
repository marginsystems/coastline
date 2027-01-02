import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import {
  cancelTextureRelease,
  releaseAfterUpload,
  releaseSceneCompressedTextures,
  releaseSharedMipmapsAfterUpload,
} from './texture-release.ts';

test('releaseAfterUpload nulls DataTexture and DataArrayTexture pixel buffers once while preserving dimensions', () => {
  const flat = new THREE.DataTexture(new Uint8Array(16), 2, 2);
  let previousCalls = 0;
  flat.onUpdate = () => { previousCalls += 1; };
  releaseAfterUpload(flat);
  assert.ok(flat.image.data instanceof Uint8Array);
  flat.onUpdate?.(flat);
  assert.equal(flat.image.data, null);
  assert.equal(flat.image.width, 2);
  assert.equal(flat.image.height, 2);
  assert.equal(previousCalls, 1);
  flat.onUpdate?.(flat);
  assert.equal(previousCalls, 2);

  const volume = new THREE.DataArrayTexture(new Uint8Array(32), 2, 2, 2);
  releaseAfterUpload(volume);
  volume.onUpdate?.(volume);
  assert.equal(volume.image.data, null);
  assert.equal(volume.image.width, 2);
  assert.equal(volume.image.height, 2);
  assert.equal(volume.image.depth, 2);
  assert.equal(volume.onUpdate, null);
});

test('releaseSharedMipmapsAfterUpload waits until every texture in stale uploads before freeing shared mipmap data', () => {
  const mipmaps = [
    { data: new Uint8Array(16), width: 4, height: 4 },
    { data: new Uint8Array(4), width: 2, height: 2 },
  ];
  const held = new THREE.CompressedTexture(mipmaps, 4, 4);
  const cloneA = held.clone();
  const cloneB = held.clone();
  cloneA.mipmaps = mipmaps;
  cloneB.mipmaps = mipmaps;

  releaseSharedMipmapsAfterUpload([held, cloneA, cloneB]);
  held.onUpdate?.(held);
  assert.ok(mipmaps[0]?.data instanceof Uint8Array);
  assert.ok(mipmaps[1]?.data instanceof Uint8Array);
  cloneA.onUpdate?.(cloneA);
  assert.ok(mipmaps[0]?.data instanceof Uint8Array);
  cloneB.onUpdate?.(cloneB);
  assert.equal(mipmaps[0]?.data, null);
  assert.equal(mipmaps[1]?.data, null);
  assert.equal(mipmaps[0]?.width, 4);
  assert.equal(mipmaps[1]?.height, 2);
});

test('releaseSharedMipmapsAfterUpload releases when WebGLRenderer initTexture deduplicates matching cache keys and waits for distinct keys', () => {
  const mipmaps = [{ data: new Uint8Array(16), width: 4, height: 4 }];
  const held = new THREE.CompressedTexture(mipmaps, 4, 4);
  held.wrapS = held.wrapT = THREE.RepeatWrapping;
  const sameKeyClone = held.clone();
  sameKeyClone.mipmaps = mipmaps;
  const diffKeyClone = held.clone();
  diffKeyClone.mipmaps = mipmaps;
  diffKeyClone.colorSpace = THREE.SRGBColorSpace;

  const uploadedCacheKeys = new Set<string>();
  let uploadCount = 0;
  const renderer = {
    initTexture(texture: THREE.Texture) {
      const key = `${texture.wrapS}:${texture.wrapT}:${texture.colorSpace}`;
      if (uploadedCacheKeys.has(key)) return;
      uploadedCacheKeys.add(key);
      uploadCount += 1;
      assert.ok(mipmaps[0]?.data instanceof Uint8Array);
      texture.onUpdate?.(texture);
    },
  };

  releaseSharedMipmapsAfterUpload([held, sameKeyClone, diffKeyClone], renderer);
  assert.equal(uploadCount, 2);
  assert.equal(mipmaps[0]?.data, null);
  assert.equal(held.onUpdate, null);
  assert.equal(sameKeyClone.onUpdate, null);
  assert.equal(diffKeyClone.onUpdate, null);
});

test('releaseSceneCompressedTextures handles single and shared GLB compressed textures cleanly', () => {
  const uniqueMip = [{ data: new Uint8Array(8), width: 2, height: 2 }];
  const uniqueTex = new THREE.CompressedTexture(uniqueMip, 2, 2);
  const sharedMip = [{ data: new Uint8Array(8), width: 2, height: 2 }];
  const sharedA = new THREE.CompressedTexture(sharedMip, 2, 2);
  const sharedB = new THREE.CompressedTexture(sharedMip, 2, 2);
  sharedB.colorSpace = THREE.SRGBColorSpace;

  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: uniqueTex, normalMap: sharedA })));
  root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: sharedB })));

  releaseSceneCompressedTextures(root);
  uniqueTex.onUpdate?.(uniqueTex);
  assert.equal(uniqueMip[0]?.data, null);

  sharedA.onUpdate?.(sharedA);
  assert.ok(sharedMip[0]?.data instanceof Uint8Array);
  sharedB.onUpdate?.(sharedB);
  assert.equal(sharedMip[0]?.data, null);
});

test('cancelTextureRelease disarms a pending one-shot release before replacement', () => {
  const tex = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  releaseAfterUpload(tex);
  cancelTextureRelease(tex);
  assert.equal(tex.onUpdate, null);
  assert.ok(tex.image.data instanceof Uint8Array);
});
