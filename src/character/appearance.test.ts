import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { loadCharacterAssetsFromDisk } from '../../test/character-rig.ts';
import { dressPlayer } from './appearance.ts';
import { createEyelids } from './eyelids.ts';

function part(root: THREE.Object3D, name: string) {
  const mesh = root.getObjectByName(name);
  assert.ok(mesh instanceof THREE.SkinnedMesh && mesh.material instanceof THREE.MeshStandardMaterial, name);
  return mesh;
}

test('each actor shares one skeleton across garments and has independent expressions and tint', async () => {
  const assets = await loadCharacterAssetsFromDisk();
  const first = assets.instance(), other = assets.instance();
  dressPlayer(first, 1);
  dressPlayer(other, 32, 0x487893);
  const face = part(first, 'Head'), peer = part(other, 'Head');
  assert.equal(face.geometry, peer.geometry);
  assert.notEqual(face.skeleton, peer.skeleton);
  assert.notEqual(face.material, peer.material);
  assert.notEqual(part(first, 'Shirt').material.color.getHex(), part(other, 'Shirt').material.color.getHex());
  for (const name of ['Hands', 'Eyes', 'Eyebrows', 'Footwear', 'Shirt', 'Trousers']) {
    assert.equal(part(first, name).skeleton, face.skeleton);
  }
  const identity = peer.morphTargetInfluences?.slice(1);
  createEyelids(other)(1, 0.75);
  assert.equal(face.morphTargetInfluences?.[0], 0);
  assert.equal(peer.morphTargetInfluences?.[0], 1);
  assert.deepEqual(peer.morphTargetInfluences?.slice(1), identity);
  assert.notDeepEqual(identity, face.morphTargetInfluences?.slice(1));
  assert.deepEqual(part(other, 'Eyes').morphTargetInfluences, [0.75, 1]);
});

test('returning characters keep their face and a single hairstyle', async () => {
  const actor = (await loadCharacterAssetsFromDisk()).instance();
  const identify = (id: number) => {
    dressPlayer(actor, id);
    const styles: string[] = [];
    actor.traverseVisible((mesh) => { if (mesh.name.startsWith('Hair_')) styles.push(mesh.name); });
    assert.equal(styles.length, 1);
    const head = part(actor, 'Head');
    assert.equal(head.material.color.getHex(), part(actor, 'Hands').material.color.getHex());
    return JSON.stringify([styles, head.material.color.getHex(), head.morphTargetInfluences]);
  };
  const original = identify(1);
  dressPlayer(actor, 27, 0x6c3249);
  const tint = part(actor, 'Shirt').material.color.getHex();
  dressPlayer(actor, 27, 0x6c3249);
  assert.equal(part(actor, 'Shirt').material.color.getHex(), tint);
  assert.equal(identify(1), original);
  assert.equal(part(actor, 'Shirt').material.color.getHex(), 0xffffff);
  const identities = Array.from({ length: 16 }, (_, i) => identify(i + 2));
  assert.equal(new Set(identities).size, identities.length);
  for (const [i, identity] of identities.entries()) assert.equal(identify(i + 2), identity);
});
