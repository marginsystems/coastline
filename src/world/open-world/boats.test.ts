import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BOAT, cabinCruiser, sailingSloop } from './boats.ts';

const models = [['cabin cruiser', cabinCruiser, BOAT.cruiser], ['sloop', sailingSloop, BOAT.sloop]] as const;

test('both boats float: keel under water, rail above it, and every vertex is a number', () => {
  for (const [name, build, hull] of models) {
    const model = build(), position = model.getAttribute('position');
    for (const value of position.array) assert.ok(Number.isFinite(value), name);
    for (const value of model.getAttribute('normal').array) assert.ok(Number.isFinite(value), name);
    model.computeBoundingBox();
    const box = model.boundingBox;
    assert.ok(box);
    assert.ok(box.min.y < -0.3 && box.min.y > -0.6, `${name} draws ${box.min.y}`);
    assert.ok(hull.stern > 0.5 && box.max.z - box.min.z > hull.length, name);
    assert.ok(position.count / 3 < 6000, `${name} has ${position.count / 3} triangles`);
    model.dispose();
  }
});

test('the hull has no holes: looking down, every spot inside the rail is covered', () => {
  for (const [name, build, hull] of models) {
    const mesh = new THREE.Mesh(build(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
    for (let z = -0.46; z <= 0.2; z += 0.043) for (const across of [-0.3, -0.13, 0.02, 0.17, 0.31]) {
      ray.set(new THREE.Vector3(across * hull.beam, 30, z * hull.length), down);
      const hit = ray.intersectObject(mesh)[0];
      assert.ok(hit && hit.point.y > BOAT.cockpitFloor - 0.01, `${name} is open at ${across}, ${z}`);
    }
    mesh.geometry.dispose();
  }
});

test('the bow is sharp and the hull is widest near the middle', () => {
  const model = cabinCruiser(), position = model.getAttribute('position'), widest = (from: number, to: number): number => {
    let most = 0;
    for (let i = 0; i < position.count; i++) if (position.getZ(i) >= from && position.getZ(i) <= to && position.getY(i) < 1.2) most = Math.max(most, Math.abs(position.getX(i)));
    return most;
  };
  assert.ok(widest(-1, 1) > BOAT.cruiser.beam * 0.48);
  assert.ok(widest(5, 6) < 0.3);
  model.dispose();
});
