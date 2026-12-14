import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import type { DogBreed, DogCompanion } from '../../../sim/world/npc-roster.ts';
import { createDogView } from './npc-dogs.ts';

test('createDogView pools all five breeds, builds sagging leashes, and cleans up visibility and resources', () => {
  const view = createDogView();
  const breeds: readonly DogBreed[] = ['golden', 'husky', 'corgi', 'lab', 'terrier'];
  const hand = new THREE.Vector3(0.4, 0.92, 0.15);
  view.begin();
  breeds.forEach((breed, idx) => {
    const dog: DogCompanion = {
      breed, seed: 100 + idx, leashSide: 1,
      x: 1, y: 0.16, z: 1, yaw: 0.3, speed: 1.2, turnRate: 0.4, stride: 1.5, wagPhase: 2, sitting: 0, barkUntil: -1,
    };
    view.add(dog, hand, 2, 16, 100);
  });
  view.finish();
  assert.equal(view.group.children.length, breeds.length * 2);
  assert.ok(view.group.children.every((child) => child.visible));
  view.begin();
  view.finish();
  assert.ok(view.group.children.every((child) => !child.visible));
  view.dispose();
  assert.equal(view.group.children.length, 0);
});
