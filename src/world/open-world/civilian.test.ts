import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { loadCharacterAssetsFromDisk, parseCharacterGlb } from '../../../test/character-rig.ts';
import { createCrowd, prepareCast } from './civilian.ts';

test('residents keep faces, hair and grounded shoes while walking and resting, and reuse their rig when they return', async () => {
  const cast = prepareCast(await loadCharacterAssetsFromDisk(), await parseCharacterGlb('models/civilians.glb'));
  const group = new THREE.Group(), crowd = createCrowd(cast, group);
  const ped = { x: 6, y: 0.17, z: -3, yaw: 0.6, stride: 0, walking: true, waiting: false };
  const position = new THREE.Vector3();
  const residents = [22, 23].map((seed) => {
    const actor = crowd.next(seed), root = actor.root;
    const shoes = root.getObjectByName('Footwear');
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
      hand.getWorldPosition(position);
      movement.push(position.x * Math.sin(ped.yaw) + position.z * Math.cos(ped.yaw));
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

test('a traffic driver sits behind the wheel of a turned car with both hands on it', async () => {
  const cast = prepareCast(await loadCharacterAssetsFromDisk(), await parseCharacterGlb('models/civilians.glb'));
  const group = new THREE.Group(), crowd = createCrowd(cast, group);
  const car = { x: 14, y: 0.1, z: -9, yaw: 1.3, stride: 0, walking: false, waiting: false };
  for (const seed of [22, 23]) {
    const actor = crowd.next(seed);
    for (let i = 0; i < 20; i++) actor.pose(car, seed, 'driver', i / 20, 0, 0, 3, 1.04);
    group.updateMatrixWorld(true);
    const local = (name: string) => {
      const joint = actor.root.getObjectByName('DEF-' + name);
      assert.ok(joint);
      return joint.getWorldPosition(new THREE.Vector3()).sub(new THREE.Vector3(car.x, car.y, car.z)).applyAxisAngle(new THREE.Vector3(0, 1, 0), -car.yaw);
    };
    assert.ok(local('hips').distanceTo(new THREE.Vector3(0.38, 0.51, 0.065)) < 0.06, String(local('hips').toArray()));
    assert.ok(local('handL').distanceTo(new THREE.Vector3(0.495, 0.775, 0.305)) < 0.08, String(local('handL').toArray()));
    assert.ok(local('handR').distanceTo(new THREE.Vector3(0.185, 0.775, 0.305)) < 0.08, String(local('handR').toArray()));
    assert.ok(local('footL').y > 0.28 && local('footR').y > 0.28);
    assert.ok(local('head').y < 1.2, String(local('head').y));
  }
  crowd.dispose();
});

test('fallback cast poses a driving and evicted street civilian without throwing when civilians.glb is unavailable', async () => {
  const cast = prepareCast(await loadCharacterAssetsFromDisk(), null);
  const group = new THREE.Group(), crowd = createCrowd(cast, group);
  const pose = { x: 4, y: 0, z: -2, yaw: 0.4, stride: 0, walking: false, waiting: false };
  const actor = crowd.next(14);
  actor.pose(pose, 14, 'driver', 0.2, 0, 0, 4, 1);
  actor.pose({ ...pose, walking: true, stride: 0.6 }, 14, 'street', 0.5, 1, 0, 4, 1);
  assert.equal(actor.root.visible, true);
  crowd.dispose();
});

test('createCrowd preserves seed-to-rig identity when another pedestrian is inserted earlier in the frame', async () => {
  const cast = prepareCast(await loadCharacterAssetsFromDisk(), null);
  const group = new THREE.Group(), crowd = createCrowd(cast, group);
  const a1 = crowd.next(100);
  const b1 = crowd.next(102);
  crowd.finish();
  crowd.begin();
  const c2 = crowd.next(104);
  const b2 = crowd.next(102);
  const a2 = crowd.next(100);
  crowd.finish();
  assert.equal(a2, a1);
  assert.equal(b2, b1);
  assert.notEqual(c2, a1);
  assert.notEqual(c2, b1);
  crowd.dispose();
});

test('a rehearsed crowd keeps a hidden man and woman ready and hands them out first', async () => {
  const cast = prepareCast(await loadCharacterAssetsFromDisk(), await parseCharacterGlb('models/civilians.glb'));
  const group = new THREE.Group(), crowd = createCrowd(cast, group);
  crowd.rehearse();
  const ready = [...group.children];
  assert.equal(ready.length, 2);
  assert.ok(ready.every((root) => !root.visible));
  crowd.begin();
  const people = [crowd.next(22, 'man'), crowd.next(23, 'woman')];
  assert.deepEqual(people.map(({ root }) => root), ready);
  crowd.dispose();
});

test('eyes and brows never cast a shadow, on the street or behind the wheel', async () => {
  const cast = prepareCast(await loadCharacterAssetsFromDisk(), await parseCharacterGlb('models/civilians.glb'));
  const crowd = createCrowd(cast, new THREE.Group());
  const actor = crowd.next(22), ped = { x: 0, y: 0, z: 0, yaw: 0, stride: 0, walking: false, waiting: true };
  const casts = (name: string): boolean | undefined => actor.root.getObjectByName(name)?.castShadow;
  for (const style of ['driver', 'street'] as const) {
    actor.pose(ped, 22, style, 1, 0, 0, 3, 1);
    assert.equal(casts('Eyes'), false);
    assert.equal(casts('Eyebrows'), false);
    assert.equal(casts('Head'), style === 'street');
  }
  crowd.dispose();
});
