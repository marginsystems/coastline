import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import type { CitizenDog } from './citizen-dogs.ts';
import { DOG_BREEDS, type DogBreed } from './dog-mesh.ts';
import { buildDogView, DOG_VIEW, leashPoint, leashSag } from './dog-view.ts';

const dog = (owner: number, breed: DogBreed, x = 0.6): CitizenDog => ({
  breed, owner, x, y: 0, z: 0.4, yaw: 0, speed: 0, stride: 0, sit: 0, turnRate: 0, excitement: 0.4, bark: 0, seed: owner, hand: { x: 0.3, y: 0.86, z: 0.2 },
});
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 200);
camera.position.set(0, 1.5, 8);
camera.updateMatrixWorld(true);
const shown = (group: THREE.Group) => group.children.filter((child) => child instanceof THREE.SkinnedMesh && child.visible);

test('a slack leash hangs, a taut one is straight, and neither goes through the ground', () => {
  assert.ok(leashSag(0.8, 1.95) > leashSag(1.6, 1.95));
  assert.equal(leashSag(2.5, 1.95), 0);
  const from = new THREE.Vector3(0, 0.9, 0), to = new THREE.Vector3(0.6, 0.3, 0.3), out = new THREE.Vector3();
  const sag = leashSag(from.distanceTo(to), 1.95);
  let lowest = 1;
  for (let i = 0; i <= 20; i++) lowest = Math.min(lowest, leashPoint(from, to, i / 20, sag, 0.035, out).y);
  assert.ok(lowest >= 0.035 && lowest < 0.3, String(lowest));
  assert.deepEqual(leashPoint(from, to, 0, sag, 0.035, out).toArray(), from.toArray());
  assert.ok(leashPoint(from, to, 1, sag, 0.035, out).distanceTo(to) < 1e-9);
});

test('dogs draw as one mesh each with one mesh for every leash, and pooled rigs are reused', () => {
  const view = buildDogView(), contacts: number[][] = [];
  const frame = (list: readonly CitizenDog[], distance = 6) => {
    view.begin(camera);
    for (const each of list) view.add({ x: 0, y: 0, z: 0, yaw: 0, dog: each }, distance, 90);
    view.finish(1, (...contact) => contacts.push(contact));
  };
  frame([dog(1, 'lab'), dog(2, 'corgi'), dog(3, 'lab', 1)]);
  assert.equal(shown(view.group).length, 3);
  assert.equal(contacts.length, 3);
  const leash = view.group.getObjectByName('Coastline dog leashes');
  assert.ok(leash?.visible && leash instanceof THREE.Mesh);
  assert.equal(leash.geometry.drawRange.count, 3 * DOG_VIEW.leashSteps * DOG_VIEW.leashSides * 6);
  const before = view.group.children.length;
  frame([dog(3, 'lab', 1), dog(4, 'corgi')]);
  assert.equal(shown(view.group).length, 2);
  assert.equal(view.group.children.length, before);
  frame([dog(1, 'lab')], DOG_VIEW.leashReach + 1);
  assert.equal(leash.visible, false);
  frame([dog(1, 'lab')], DOG_VIEW.reach + 1);
  assert.equal(shown(view.group).length, 0);
  view.dispose();
});

test('a crowd of dogs is capped to the nearest ones', () => {
  const view = buildDogView();
  view.begin(camera);
  for (let i = 0; i < DOG_VIEW.most + 6; i++) view.add({ x: 0, y: 0, z: 0, yaw: 0, dog: dog(i, 'terrier') }, 30 - i, 90);
  view.finish(1);
  assert.equal(shown(view.group).length, DOG_VIEW.most);
  view.dispose();
});

test('warming the view compiles one sample and leaves nothing on screen', async () => {
  const prepared: THREE.Object3D[] = [];
  const view = buildDogView(async (object) => { prepared.push(object); });
  await view.warm();
  view.begin(camera);
  view.finish(0);
  assert.equal(prepared.length, 1);
  assert.equal(shown(view.group).length, 0);
  view.dispose();
});

test('a dog met while the view is still warming is on screen', async () => {
  let finish = (): void => undefined;
  const view = buildDogView(() => new Promise<void>((resolve) => { finish = resolve; }));
  const warming = view.warm();
  view.begin(camera);
  DOG_BREEDS.forEach((breed, i) => view.add({ x: 0, y: 0, z: 0, yaw: 0, dog: dog(i, breed) }, 5, 90));
  view.finish(1);
  assert.equal(shown(view.group).length, DOG_BREEDS.length);
  finish();
  await warming;
  assert.equal(shown(view.group).length, DOG_BREEDS.length);
  view.dispose();
});
