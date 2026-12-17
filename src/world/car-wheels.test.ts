import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { extractCarWheels } from './car-wheels.ts';

test('extractCarWheels preserves named wheel nodes when present', () => {
  const scene = new THREE.Group();
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  const fl = new THREE.Group();
  fl.name = 'WheelFL';
  fl.position.set(-0.82, 0.34, 1.3);
  const spin = new THREE.Group();
  spin.name = 'WheelFL_Spin';
  fl.add(spin);
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.0, 4.2));
  body.name = 'Body';
  scene.add(fl, body);

  const wheels = extractCarWheels(scene, root, chassis);
  assert.equal(wheels.length, 1);
  assert.equal(wheels[0]?.front, true);
  assert.equal(wheels[0]?.spin, spin);
  assert.equal(chassis.children.includes(body), true);
});

test('extractCarWheels splits baked Tyre meshes into 4 independent turning wheel rigs', () => {
  const scene = new THREE.Group();
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  const corners = [[-0.82, 0.33, 1.35], [0.82, 0.33, 1.35], [-0.82, 0.33, -1.35], [0.82, 0.33, -1.35]] as const;
  const geos = corners.map(([x, y, z]) => new THREE.CylinderGeometry(0.33, 0.33, 0.24, 8).rotateZ(Math.PI * 0.5).translate(x, y, z));
  const merged = mergeGeometries(geos);
  const tyreMat = new THREE.MeshStandardMaterial({ name: 'Tyre' });
  const tyres = new THREE.Mesh(merged, tyreMat);
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.0, 4.6), new THREE.MeshStandardMaterial({ name: 'Body' }));
  scene.add(tyres, body);

  const wheels = extractCarWheels(scene, root, chassis);
  assert.equal(wheels.length, 4);
  assert.equal(wheels.filter((w) => w.front).length, 2);
  assert.equal(wheels.filter((w) => !w.front).length, 2);
  for (const w of wheels) {
    assert.ok(Math.abs(w.restY - 0.33) < 0.05);
    assert.ok(Math.abs(Math.abs(w.pivot.position.x) - 0.82) < 0.05);
    assert.ok(Math.abs(Math.abs(w.pivot.position.z) - 1.35) < 0.05);
  }
});
