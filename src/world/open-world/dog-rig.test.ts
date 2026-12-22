import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { DOG_BREEDS, DOG_JOINTS, DOG_SHAPES, dogPlan } from './dog-mesh.ts';
import { createDogRig, dogDuty, dogFootStep, dogGeometry, dogStride } from './dog-rig.ts';

const still = { x: 3, y: 0.16, z: -2, yaw: 0.8, speed: 0, stride: 0, sit: 0, turnRate: 0, excitement: 0.5, bark: 0, seed: 11 };

test('every breed is one small skinned mesh with sound weights and colours', () => {
  for (const breed of DOG_BREEDS) {
    const geometry = dogGeometry(breed), position = geometry.getAttribute('position'), weight = geometry.getAttribute('skinWeight'), bone = geometry.getAttribute('skinIndex');
    assert.ok((geometry.index?.count ?? 0) / 3 < 6000, breed);
    const box = new THREE.Box3().setFromBufferAttribute(position instanceof THREE.BufferAttribute ? position : new THREE.BufferAttribute(new Float32Array(), 3));
    assert.ok(box.min.y > -0.012 && box.min.y < 0.03, `${breed} ${box.min.y}`);
    assert.ok(box.max.y > DOG_SHAPES[breed].tall && box.max.y < DOG_SHAPES[breed].tall * 1.9, `${breed} ${box.max.y}`);
    for (let i = 0; i < position.count; i++) {
      assert.ok(Math.abs(weight.getX(i) + weight.getY(i) - 1) < 1e-6);
      assert.ok(bone.getX(i) >= 0 && bone.getX(i) < DOG_JOINTS.length && bone.getY(i) < DOG_JOINTS.length);
      assert.ok(Number.isFinite(position.getX(i) + geometry.getAttribute('normal').getX(i)));
    }
  }
});

test('a paw on the ground moves back exactly as fast as the dog moves forward', () => {
  for (const breed of DOG_BREEDS) {
    for (const speed of [1.5, 3.8]) {
      const stride = dogStride(breed, speed), duty = dogDuty(speed);
      for (let phase = 0.02; phase + 0.02 < duty; phase += 0.02) {
        const now = dogFootStep(phase, stride, duty, 0.05, 1), next = dogFootStep(phase + 0.01, stride, duty, 0.05, 1);
        assert.equal(now.lift, 0);
        assert.ok(Math.abs(now.z - next.z - stride * 0.01) < 1e-9);
      }
      assert.ok(Math.abs(dogFootStep(0.9999, stride, duty, 0.05, 1).z - dogFootStep(0, stride, duty, 0.05, 1).z) < 0.01);
    }
  }
});

test('planted paws stay on the ground through walk, trot and sitting down', () => {
  for (const breed of DOG_BREEDS) {
    const rig = createDogRig(breed, dogGeometry(breed), new THREE.MeshStandardMaterial()), plan = dogPlan(DOG_SHAPES[breed]);
    const paws = (['forePawL', 'forePawR', 'hindPawL', 'hindPawR'] as const).map((name) => {
      const bone = rig.mesh.getObjectByName(name), leg = name.startsWith('fore') ? plan.fore : plan.hind;
      assert.ok(bone);
      return { bone, sole: new THREE.Vector3(0, leg.foot[1] - leg.ankle[1], leg.foot[2] - leg.ankle[2]) };
    });
    const at = new THREE.Vector3();
    for (const pose of [still, { ...still, speed: 0.9 }, { ...still, speed: 1.6 }, { ...still, sit: 0.5 }, { ...still, sit: 1 }]) {
      for (let stride = 0; stride < 1; stride += 0.1) {
        rig.pose({ ...pose, stride }, 2);
        const heights = paws.map(({ bone, sole }) => bone.localToWorld(at.copy(sole)).y - still.y);
        const ground = heights.filter((height) => Math.abs(height) < 0.02).length;
        assert.ok(ground >= 2, `${breed} speed ${pose.speed} sit ${pose.sit} stride ${stride.toFixed(1)}: ${heights.map((h) => h.toFixed(3)).join(' ')}`);
        assert.ok(Math.min(...heights) > -0.02, `${breed} sinks ${Math.min(...heights)}`);
      }
    }
    rig.dispose();
  }
});

test('the collar follows the head and barking opens the jaw', () => {
  const rig = createDogRig('lab', dogGeometry('lab'), new THREE.MeshStandardMaterial()), collar = new THREE.Vector3();
  rig.pose(still, 1);
  rig.collar(collar);
  assert.ok(collar.y > still.y + 0.35 && collar.distanceTo(new THREE.Vector3(still.x, still.y, still.z)) < 0.95);
  const jaw = rig.mesh.getObjectByName('jaw');
  assert.ok(jaw);
  let quiet = 0, loud = 0;
  for (let t = 0; t < 1; t += 0.02) {
    rig.pose(still, t);
    quiet = Math.max(quiet, jaw.rotation.x);
    rig.pose({ ...still, bark: 1 }, t);
    loud = Math.max(loud, jaw.rotation.x);
  }
  assert.ok(loud > quiet + 0.2);
});
