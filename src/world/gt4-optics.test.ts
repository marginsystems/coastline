import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { carbonWeave, finishOptics, gt4Projectors } from './gt4-optics.ts';

test('front lamps share one headlight material and sit symmetrically inside the GT4 nose', () => {
  const lights = gt4Projectors();
  assert.ok(lights.material instanceof THREE.MeshStandardMaterial);
  assert.equal(lights.material.name, 'Headlight');
  lights.geometry.computeBoundingBox();
  const bounds = lights.geometry.boundingBox;
  assert.ok(bounds && bounds.min.z > 1.6 && bounds.max.z < 1.86);
  assert.ok(bounds.min.y > .58 && bounds.max.y < .7);
  assert.ok(bounds.max.x > .78 && Math.abs(bounds.min.x + bounds.max.x) < .001);
  lights.geometry.dispose();
  lights.material.dispose();
});

test('carbon weave averages down at distance and preserves existing maps', () => {
  const map = carbonWeave();
  assert.equal(map.generateMipmaps, true);
  assert.equal(map.minFilter, THREE.LinearMipmapLinearFilter);
  const material = new THREE.MeshPhysicalMaterial({ name: 'Carbon', map });
  finishOptics(material);
  assert.equal(material.map, map);
  material.dispose();
  map.dispose();
});

test('dielectric glass keeps tint and transmission controls independent of the caliper finish', () => {
  const glass = new THREE.MeshPhysicalMaterial({ name: 'Glass', metalness: .1, opacity: .46, clearcoat: 1 });
  const caliper = new THREE.MeshPhysicalMaterial({ name: 'Caliper' });
  finishOptics(glass);
  finishOptics(caliper);
  assert.equal(glass.metalness, 0);
  assert.equal(glass.opacity, .46);
  assert.ok(glass.clearcoat < .5);
  assert.ok(caliper.metalness > glass.metalness);
  assert.ok(caliper.color.r > caliper.color.b);
});
