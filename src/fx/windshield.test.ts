import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { spawnVehicles } from '../../sim/vehicles.ts';
import { createWorld } from '../../sim/world.ts';
import { createWindshieldBurst } from './windshield.ts';

test('glass starts on the pitched forward pane, disperses with travel and clears the pool', () => {
  const scene = new THREE.Scene();
  const world = createWorld();
  const [v] = spawnVehicles(world.map.vehicleSpawns.slice(0, 1), world);
  assert.ok(v);
  const glass = createWindshieldBurst(scene, () => 0);
  const mesh = scene.getObjectByName('Windshield fragments');
  assert.ok(mesh instanceof THREE.InstancedMesh && !mesh.visible);
  const matrix = new THREE.Matrix4(), point = new THREE.Vector3();
  for (const angle of [Math.PI / 2, -Math.PI / 2]) {
    Object.assign(v.car, { x: 0, z: 0, yaw: angle });
    glass.burst(v);
    glass.update(0, 0);
    assert.ok(mesh.visible && mesh.count > 100);
    const extent = () => {
      const bounds = new THREE.Box3();
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        bounds.expandByPoint(point.setFromMatrixPosition(matrix));
      }
      return bounds;
    };
    const pane = extent();
    assert.ok(angle > 0 ? pane.min.x > 0 : pane.max.x < 0);
    glass.update(0.2);
    assert.ok(extent().getSize(point).z > pane.max.z - pane.min.z);
    glass.update(2);
    assert.equal(mesh.visible, false);
    assert.equal(mesh.count, 0);
  }
});
