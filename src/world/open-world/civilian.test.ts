import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { loadCharacterAssetsFromDisk, parseCharacterGlb } from '../../../test/character-rig.ts';
import { createCrowd, prepareCast } from './civilian.ts';

test('residents keep faces, hair and grounded boots while walking and resting, and reuse their rig when they return', async () => {
  const cast = prepareCast(await loadCharacterAssetsFromDisk(), await parseCharacterGlb('models/civilians.glb'));
  const group = new THREE.Group(), crowd = createCrowd(cast, group);
  const ped = { x: 6, y: 0.17, z: -3, yaw: 0.6, stride: 0, walking: true, waiting: false };
  const position = new THREE.Vector3();
  const residents = [22, 23].map((seed) => {
    const actor = crowd.next(seed), root = actor.root;
    const shoes = root.getObjectByName('Peasant_Feet');
    assert.ok(shoes instanceof THREE.SkinnedMesh);
    const hand = root.getObjectByName('DEF-handL');
    assert.ok(hand);
    const movement: number[] = [], blinks: number[] = [];
    const face = root.getObjectByName('Head'), eyes = root.getObjectByName('Eyes');
    assert.ok(face instanceof THREE.SkinnedMesh && eyes instanceof THREE.SkinnedMesh);
    assert.ok(face.morphTargetDictionary?.['Blink'] === 0);
    assert.ok(eyes.morphTargetDictionary?.['Glance'] === 0);
    assert.ok(eyes.morphTargetDictionary?.['Blink'] === 1);
    for (let i = 0; i < 30; i++) {
      ped.stride = cast.stride * i / 30;
      actor.pose(ped, seed, 'street', i / 30, 1, 0, 3, 1);
      group.updateMatrixWorld(true);
      blinks.push(face.morphTargetInfluences?.[0] ?? 0);
      movement.push(hand.getWorldPosition(position).z);
      let lowest = Infinity;
      for (let j = 0; j < shoes.geometry.getAttribute('position').count; j++) {
        lowest = Math.min(lowest, shoes.getVertexPosition(j, position).applyMatrix4(shoes.matrixWorld).y - ped.y);
      }
      assert.ok(lowest >= -0.002 && lowest < 0.015, String(lowest));
    }
    for (let i = 30; i < 210; i++) {
      actor.pose(ped, seed, 'street', i / 30, 1, 0, 3, 1);
      blinks.push(face.morphTargetInfluences?.[0] ?? 0);
    }
    assert.ok(Math.max(...blinks) > 0.98 && Math.min(...blinks) === 0);
    assert.ok(Math.max(...movement) - Math.min(...movement) > 0.15);
    for (const name of ['Eyes', 'Eyebrows', 'Head']) assert.ok(root.getObjectByName(name) instanceof THREE.SkinnedMesh);
    const names: string[] = [];
    root.traverseVisible((part) => { if (part.name.startsWith('Hair_')) names.push(part.name); });
    assert.ok(names.length);
    actor.pose(ped, seed, 'seated', 1, 0, 0, 3, 1);
    group.updateMatrixWorld(true);
    const hip = root.getObjectByName('DEF-hips');
    assert.ok(hip && hip.getWorldPosition(position).y < ped.y + 0.2);
    return actor;
  });
  crowd.finish();
  crowd.begin();
  crowd.finish();
  assert.ok(residents.every((actor) => !actor.root.visible));
  crowd.begin();
  assert.equal(crowd.next(22), residents[0]);
  crowd.dispose();
  assert.equal(group.children.length, 0);
});
