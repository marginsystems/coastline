import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createCharacterSurface } from '../../character/character-surface.ts';
import { interpolateStreetPose } from './emergency.ts';

test('CharacterSurface.resync preserves cop uniform dark navy and black materials across updates', () => {
  const group = new THREE.Group();
  const makePart = (name: string, matName: string) => {
    const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ name: matName, color: 0xffffff }));
    mesh.name = name;
    group.add(mesh);
    return mesh;
  };
  const shirt = makePart('Shirt', 'Shirting');
  const trousers = makePart('Trousers', 'Denim');
  const boots = makePart('Footwear', 'Leather');
  const surface = createCharacterSurface(group);

  (shirt.material as THREE.MeshStandardMaterial).color.setHex(0x132637);
  (trousers.material as THREE.MeshStandardMaterial).color.setHex(0x0c1624);
  (boots.material as THREE.MeshStandardMaterial).color.setHex(0x100e0e);
  surface.resync();
  surface.update(0, 1 / 60, true);
  surface.update(0.3, 0.5, false);
  surface.update(0, 1.0, true);

  assert.equal((shirt.material as THREE.MeshStandardMaterial).color.getHex(), 0x132637);
  assert.equal((trousers.material as THREE.MeshStandardMaterial).color.getHex(), 0x0c1624);
  assert.equal((boots.material as THREE.MeshStandardMaterial).color.getHex(), 0x100e0e);
});

test('interpolateStreetPose blends position, pitch, roll, and shortest-arc yaw smoothly across alpha', () => {
  const prev = { x: 10, y: 0.2, z: -20, yaw: Math.PI - 0.1, pitch: -0.04, roll: 0.08 };
  const curr = { x: 14, y: 0.4, z: -12, yaw: -Math.PI + 0.1, pitch: 0.04, roll: -0.08 };
  const mid = interpolateStreetPose(prev, curr, 0.5);
  assert.ok(Math.abs(mid.x - 12) < 1e-6);
  assert.ok(Math.abs(mid.y - 0.3) < 1e-6);
  assert.ok(Math.abs(mid.z - -16) < 1e-6);
  assert.ok(Math.abs(Math.abs(mid.yaw) - Math.PI) < 1e-6);
  assert.ok(Math.abs(mid.pitch) < 1e-6);
  assert.ok(Math.abs(mid.roll) < 1e-6);
  const start = interpolateStreetPose(prev, curr, -0.5);
  assert.equal(start.x, prev.x);
  const end = interpolateStreetPose(prev, curr, 1.5);
  assert.equal(end.x, curr.x);
});
