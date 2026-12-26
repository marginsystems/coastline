import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { WARD } from '../../../sim/world/hospital.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { buildHospitals, draftFront, frontGlass, HOSPITAL_FRONT } from './hospitals.ts';

function triangles(geometry: THREE.BufferGeometry): THREE.Box3[] {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry, position = flat.getAttribute('position'), found: THREE.Box3[] = [];
  for (let i = 0; i < position.count; i += 3) found.push(new THREE.Box3().setFromPoints([0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(position, i + k))));
  return found;
}

test('the doorway stays open and nothing stands out at head height', () => {
  const door = new THREE.Box3(new THREE.Vector3(-WARD.opening + 0.02, 0.2, -1), new THREE.Vector3(WARD.opening - 0.02, 2.6, 3));
  const street = new THREE.Box3(new THREE.Vector3(-9, 0.7, 0.2), new THREE.Vector3(9, 2.6, 5));
  for (const box of triangles(draftFront())) {
    assert.ok(!box.intersectsBox(door), 'something closes the doorway');
    if (box.min.y > HOSPITAL_FRONT.planter.high + HOSPITAL_FRONT.planter.leaves + 0.01) assert.ok(!box.intersectsBox(street), 'something sticks out at head height');
  }
});

test('the canopy is where players stand on it', () => {
  const tops = triangles(draftFront()).filter((box) => box.max.z > 1.9 && box.max.y - box.min.y < 1e-6).map((box) => box.max.y);
  assert.ok(Math.abs(Math.max(...tops) - (WARD.floor + WARD.canopyY + WARD.canopyThickness / 2)) < 1e-6);
});

test('the windows fill the wall beside the doors', () => {
  const panes = new THREE.Box3().setFromBufferAttribute(new THREE.BufferAttribute(Float32Array.from(frontGlass().getAttribute('position').array), 3));
  const { sill, pier, head } = HOSPITAL_FRONT;
  assert.ok(Math.abs(panes.max.x - (WARD.width / 2 - pier.width)) < 1e-6);
  assert.ok(Math.abs(panes.min.y - sill.high - sill.cap) < 1e-6 && Math.abs(panes.max.y - head.low) < 1e-6);
});

test('a front is only drawn when it is near enough to see', () => {
  const world = buildWorld(MALIBU), hospitals = buildHospitals(world), [ward] = world.hospitals.values();
  assert.ok(ward);
  const place = hospitals.group.getObjectByName(`${ward.name} Hospital`);
  hospitals.update(ward.x, ward.z + HOSPITAL_FRONT.visible - 1, 0);
  assert.equal(place?.visible, true);
  hospitals.update(ward.x, ward.z + HOSPITAL_FRONT.visible + 1, 0);
  assert.equal(place?.visible, false);
});
