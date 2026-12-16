import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { attachNpcAccessories } from './npc-accessories.ts';

test('attachNpcAccessories toggles each accessory cleanly and disposes all attachments', () => {
  const head = new THREE.Bone();
  const chest = new THREE.Bone();
  const hand = new THREE.Bone();
  const kit = attachNpcAccessories(head, chest, hand);
  const countVisible = () =>
    [...head.children, ...chest.children, ...hand.children].filter((child) => child.visible).length;
  assert.equal(countVisible(), 0);
  for (const kind of ['sunglasses', 'cap', 'sunhat', 'backpack', 'hivis', 'coffee', 'cane'] as const) {
    kit.set(kind, 'woman');
    assert.equal(countVisible(), 1, `expected exactly one visible accessory for ${kind}`);
  }
  kit.set('none', 'man');
  assert.equal(countVisible(), 0);
  kit.dispose();
  assert.equal(head.children.length + chest.children.length + hand.children.length, 0);
});
