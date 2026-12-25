import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { buildWorld } from '../../../sim/world/world.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { planShopStreet } from '../../../sim/world/shopfronts.ts';
import { SHOP_TYPES } from '../../../sim/world/shop-catalog.ts';
import { buildNeonStreet, fasciaTop, NEON_STREET, NEON_WORDS, neonAirDensity, neonTone, planNeonBlades } from './neon-street.ts';

Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => null }) } });
const units = planShopStreet(buildWorld(MALIBU)).units;

test('every trade has a short neon word', () => {
  for (const type of SHOP_TYPES) assert.match(NEON_WORDS[type], /^[A-Z]{2,8}$/);
});

test('blade signs hang above the fascia and below the roof', () => {
  const blades = planNeonBlades(units);
  assert.ok(blades.length > units.length * 0.15, `${blades.length} of ${units.length}`);
  for (const blade of blades) {
    assert.ok(blade.y - blade.height / 2 >= fasciaTop(blade.unit) + NEON_STREET.blade.rise - 1e-6);
    assert.ok(blade.y + blade.height / 2 <= blade.unit.face.block.height);
  }
});

test('neon words never hang in front of each other', () => {
  const blades = planNeonBlades(units);
  assert.ok(blades.length > 550, `${blades.length} signs left`);
  for (const [i, a] of blades.entries()) for (const b of blades.slice(i + 1)) {
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= NEON_STREET.blade.apart, `${NEON_WORDS[a.unit.type]} and ${NEON_WORDS[b.unit.type]}`);
  }
});

test('every sign hangs on its own wall, held by arms that reach it', () => {
  const street = buildNeonStreet(units), signs = planNeonBlades(units);
  const matrix = new THREE.Matrix4(), corner = new THREE.Vector3();
  const [cabinets, arms] = ['Malibu neon cabinets', 'Malibu neon sign arms'].map((name) => street.group.getObjectByName(name));
  assert.ok(cabinets instanceof THREE.InstancedMesh && arms instanceof THREE.InstancedMesh);
  assert.ok(cabinets.visible && arms.visible && cabinets.count === signs.length && arms.count === signs.length * 2);
  arms.geometry.computeBoundingBox();
  const box = arms.geometry.boundingBox ?? new THREE.Box3();
  for (const [index, { unit: { face }, along, y, height }] of signs.entries()) {
    assert.ok(Math.abs(along) <= face.span / 2 - 0.3);
    const outward = (at: THREE.Vector3): number => (at.x - face.x) * Math.sin(face.yaw) + (at.z - face.z) * Math.cos(face.yaw);
    cabinets.getMatrixAt(index, matrix);
    const inner = outward(corner.set(0.5, 0, 0).applyMatrix4(matrix));
    assert.ok(inner > 0.3 && inner < 0.6, `cabinet starts ${inner.toFixed(2)} m from the wall`);
    for (const end of [0, 1]) {
      arms.getMatrixAt(index * 2 + end, matrix);
      assert.ok(Math.abs(outward(corner.set(0, 0, box.min.z).applyMatrix4(matrix))) < 1e-6);
      assert.ok(outward(corner.set(0, 0, box.max.z).applyMatrix4(matrix)) > inner + 0.02);
      assert.ok(Math.abs(corner.y - y) < height / 2 - 0.2);
    }
  }
  street.dispose();
});

test('the street mixes every tone', () => {
  assert.equal(new Set(units.map((unit) => neonTone(unit))).size, NEON_STREET.tones.length);
});

test('a neon sign never fades out before the wall it hangs on, and shines through rain', () => {
  for (const fog of [0.0004, 0.0008, 0.0034, 0.00587]) assert.ok(neonAirDensity(fog) < fog);
  assert.equal(neonAirDensity(0.00587), NEON_STREET.air.haze);
});
