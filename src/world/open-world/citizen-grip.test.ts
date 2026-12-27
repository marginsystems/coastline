import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { loadCharacterAssetsFromDisk, parseCharacterGlb } from '../../../test/character-rig.ts';
import { ACCESSORY } from './citizen-accessories.ts';
import type { CitizenAccessory, CitizenLook } from './citizen-looks.ts';
import { createCrowd, prepareCast } from './civilian.ts';

const cast = prepareCast(await loadCharacterAssetsFromDisk(), await parseCharacterGlb('models/civilians.glb'));
const look: CitizenLook = {
  body: 'woman', age: 'elder', wardrobe: 'elder', stature: 1, shirt: 0xc9bba8, trousers: 0x6e665c, shoes: 0x2a2c30, hair: 0xdce0e6, stoop: 0.08, accessory: 'cane',
};

function scene(accessory: CitizenAccessory | null) {
  const group = new THREE.Group(), crowd = createCrowd(cast, group);
  const ped = { x: 2, y: 0.16, z: -4, yaw: 0.7, stride: 0, walking: true, waiting: false, look: { ...look, accessory }, accessory };
  const actor = crowd.next(21, 'woman');
  const pose = (stride: number, pace: number) => {
    actor.pose({ ...ped, stride, walking: pace > 0, waiting: pace === 0 }, 21, 'street', stride, pace, 0, 3, 1);
    group.updateMatrixWorld(true);
  };
  const find = (name: string) => {
    const object = actor.root.getObjectByName(name);
    assert.ok(object, name);
    return object;
  };
  return { crowd, pose, find, actor };
}

test('a cane touches the ground under a steady hand through the whole stride', () => {
  const { crowd, pose, find } = scene('cane');
  const tip = new THREE.Vector3(), grip = new THREE.Vector3(), hand = new THREE.Vector3();
  let planted = 0, lifted = 0;
  for (let i = 0; i < 40; i++) {
    pose(cast.stride * i / 40, 1);
    const cane = find('Citizen cane');
    cane.localToWorld(tip.set(0, -ACCESSORY.caneLength, 0));
    cane.getWorldPosition(grip);
    find('DEF-handR').getWorldPosition(hand);
    assert.ok(tip.y > 0.15 && tip.y < 0.36, `tip ${tip.y}`);
    assert.ok(hand.distanceTo(grip) < 0.14, `hand ${hand.distanceTo(grip)}`);
    if (tip.y < 0.185) planted++; else lifted++;
  }
  assert.ok(planted > 14 && lifted > 4, `${planted} ${lifted}`);
  crowd.dispose();
});

test('a coffee stays upright in the hand and arms do not fold around it', () => {
  const { crowd, pose, find } = scene('coffee');
  const up = new THREE.Vector3(), cup = new THREE.Vector3(), hand = new THREE.Vector3();
  for (let i = 0; i < 30; i++) {
    pose(i / 9, i % 2);
    const coffee = find('Citizen coffee');
    up.set(0, 1, 0).transformDirection(coffee.matrixWorld);
    assert.ok(up.y > 0.999);
    coffee.getWorldPosition(cup);
    find('DEF-handR').getWorldPosition(hand);
    assert.ok(cup.distanceTo(hand) < 0.12);
    assert.ok(cup.y > 1.05 && cup.y < 1.45, String(cup.y));
  }
  crowd.dispose();
});

test('a fallen citizen never holds a prop the way the last person on the same rig did', () => {
  const { crowd, pose, find, actor } = scene('cane');
  pose(0.2, 1);
  const next = { x: 0, y: 0, z: 0, yaw: 0, stride: 0, walking: false, waiting: true, look: { ...look, accessory: 'coffee' as const }, accessory: 'coffee' as const };
  const draw = (fallen: number): void => {
    actor.pose(next, 22, 'street', 1, 0, fallen, 3, 1);
    actor.root.updateMatrixWorld(true);
  };
  draw(0.8);
  const coffee = find('Citizen coffee');
  assert.equal(coffee.visible, false);
  draw(0);
  assert.equal(coffee.visible, true);
  draw(0.8);
  assert.equal(coffee.visible, true);
  assert.ok(coffee.getWorldPosition(new THREE.Vector3()).distanceTo(find('DEF-handR').getWorldPosition(new THREE.Vector3())) < 0.12);
  crowd.dispose();
});

test('one accessory shows at a time and a reused rig drops the old one', () => {
  const { crowd, pose, find, actor } = scene('cap');
  pose(0, 0);
  const cap = find('Citizen cap');
  assert.ok(cap.visible);
  actor.pose({ x: 0, y: 0, z: 0, yaw: 0, stride: 0, walking: false, waiting: true, look: { ...look, accessory: null }, accessory: null }, 21, 'street', 0, 0, 0, 3, 1);
  assert.ok(!cap.visible);
  crowd.dispose();
});

test('a dog owner holds the leash in the free hand and tells the dog where it is', () => {
  const group = new THREE.Group(), crowd = createCrowd(cast, group), actor = crowd.next(21, 'woman');
  const dog = { breed: 'lab', owner: 1, x: 0, y: 0, z: 0, yaw: 0, speed: 1, stride: 0, sit: 0, turnRate: 0, excitement: 0, bark: 0, seed: 1, hand: { x: 0, y: 0, z: 0 } } as const;
  const hand = new THREE.Vector3(), told = new THREE.Vector3();
  for (let i = 0; i < 20; i++) {
    actor.pose({ x: 2, y: 0.16, z: -4, yaw: 0.7, stride: i / 9, walking: true, waiting: false, look: { ...look, accessory: 'coffee' }, accessory: 'coffee', dog }, 21, 'street', i, 1, 0, 3, 1);
    group.updateMatrixWorld(true);
    actor.root.getObjectByName('DEF-handL')?.getWorldPosition(hand);
    actor.root.localToWorld(told.set(dog.hand.x, dog.hand.y, dog.hand.z));
    assert.ok(told.distanceTo(hand) < 0.12, String(told.distanceTo(hand)));
    assert.ok(dog.hand.x > 0.15 && dog.hand.y > 0.7 && dog.hand.y < 1.05, JSON.stringify(dog.hand));
  }
  const tug = { ...dog, x: 0.5, z: 1.55, tension: 1 };
  actor.pose({ x: 0, y: 0, z: 0, yaw: 0, stride: 0, walking: false, waiting: true, look: { ...look, accessory: null }, dog: tug }, 21, 'street', 21, 0, 0, 3, 1);
  group.updateMatrixWorld(true);
  const support = new THREE.Vector3();
  actor.root.getObjectByName('DEF-handR')?.getWorldPosition(support);
  actor.root.getObjectByName('DEF-handL')?.getWorldPosition(hand);
  assert.ok(support.distanceTo(hand) < 0.18, String(support.distanceTo(hand)));
  assert.ok(hand.y > 1 && hand.z > 0.3, hand.toArray().join(' '));
  crowd.dispose();
});
