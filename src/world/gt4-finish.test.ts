import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { gt4LightGuide, tuneGt4Material } from './gt4-finish.ts';

test('rear light guide spans both lenses and stays seated in the bezel', () => {
  const guide = gt4LightGuide();
  const bezel = gt4LightGuide(true);
  const face = guide.getAttribute('position');
  const seat = bezel.getAttribute('position');
  assert.equal(face.count, seat.count);
  for (let i = 0; i < face.count; i++) {
    assert.ok(face.getZ(i) < seat.getZ(i));
    assert.ok(face.getY(i) > .70 && face.getY(i) < .81);
  }
  guide.computeBoundingBox();
  const box = guide.boundingBox;
  assert.ok(box && box.min.x < -.93 && box.max.x > .93);
  assert.ok(Math.abs(box.max.x + box.min.x) < .001);
  guide.dispose();
  bezel.dispose();
});

test('GT4 trim and glass preserve the paint and brake controls', () => {
  const trim = new THREE.MeshPhysicalMaterial({ name: 'Carbon', clearcoat: 1 });
  const paint = new THREE.MeshPhysicalMaterial({ name: 'Paint', clearcoat: .78 });
  const glass = new THREE.MeshPhysicalMaterial({ name: 'Glass', opacity: .6 });
  const dimmed = new THREE.Color(1, .028, .008);
  const lens = new THREE.MeshPhysicalMaterial({ name: 'Taillight', emissive: dimmed, emissiveIntensity: 0 });
  for (const material of [trim, paint, glass, lens]) tuneGt4Material(material);
  assert.equal(trim.clearcoat, 0);
  assert.ok(trim.specularIntensity < glass.specularIntensity);
  assert.equal(paint.clearcoat, .78);
  assert.equal(glass.opacity, .6);
  assert.equal(lens.emissiveIntensity, 0);
  assert.ok(lens.emissive.equals(dimmed));
});
