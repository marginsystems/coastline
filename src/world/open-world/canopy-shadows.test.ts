import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { limitCanopyShadows, shadowDistance } from './canopy-shadows.ts';
import { TOWN_SUN } from '../../../sim/world/town-weather.ts';

test('light plane ordering follows a square footprint and ignores motion along the sun ray', () => {
  const sun = new THREE.Vector3(...TOWN_SUN);
  const side = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), sun).normalize();
  const up = new THREE.Vector3().crossVectors(sun, side);
  const corner = side.clone().multiplyScalar(9).addScaledVector(up, 9).addScaledVector(sun, 92);
  assert.ok(Math.abs(shadowDistance(corner.x, corner.y, corner.z) - 9) < 1e-5);
  assert.ok(shadowDistance(side.x * 11, side.y * 11, side.z * 11) > 10);
});

test('shadow draw keeps wind, corners and unsorted placements and restores count for reflections', () => {
  const geometry = new THREE.BoxGeometry(0.02, 0.02, 0.02);
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), 4);
  mesh.position.set(100, 0, -5);
  mesh.rotation.y = Math.PI;
  mesh.updateMatrixWorld();
  const light = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 30);
  mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(25, 0, 0));
  mesh.setMatrixAt(1, new THREE.Matrix4().makeTranslation(9, 9, 0));
  mesh.setMatrixAt(2, new THREE.Matrix4().makeScale(2, 2, 2).setPosition(11.1, 0, 0));
  mesh.setMatrixAt(3, new THREE.Matrix4().makeTranslation(12, 0, 0));
  limitCanopyShadows(mesh, 'palm');
  const during = (x: number, count: number) => {
    light.position.x = x;
    light.updateMatrixWorld();
    Reflect.apply(mesh.onBeforeShadow, mesh, [null, mesh, null, light]);
    assert.equal(mesh.count, count);
    Reflect.apply(mesh.onAfterShadow, mesh, []);
    assert.equal(mesh.count, 4);
  };
  during(100, 3);
  during(98, 4);
  during(101, 2);
  during(120, 0);
  during(100, 3);
});
