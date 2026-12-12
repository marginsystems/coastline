import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { CarDamage, DAMAGE, worldToCarLocal } from './car-damage.ts';

test('worldToCarLocal maps world impact coordinates into coupe local space across headings', () => {
  const straight = worldToCarLocal(10, 20, 0, 10.85, 21.5);
  assert.ok(Math.abs(straight.x - 0.85) < 1e-6);
  assert.ok(Math.abs(straight.z - 1.5) < 1e-6);

  const turned = worldToCarLocal(0, 0, Math.PI / 2, 2.0, -0.85);
  assert.ok(Math.abs(turned.x - 0.85) < 1e-6);
  assert.ok(Math.abs(turned.z - 2.0) < 1e-6);
});

test('CarDamage.bulletHit creates localized panel creases, respects maxDent, and repairs smoothly', () => {
  const geom = new THREE.BoxGeometry(DAMAGE.halfWidth * 2, 1.0, DAMAGE.halfLength * 2, 8, 2, 16);
  const mesh = new THREE.Mesh(geom);
  const dmg = new CarDamage(mesh);
  const pos = geom.getAttribute('position') as THREE.BufferAttribute;
  const rest = Float32Array.from(pos.array);

  const touched = dmg.bulletHit(DAMAGE.halfWidth, 0.2, 42);
  assert.equal(touched, true);
  assert.equal(dmg.bulletHit(0, 0, 0), false);
  assert.equal(dmg.bulletHit(Number.NaN, 0, 25), false);

  let maxNearDisp = 0;
  let maxFarDisp = 0;
  for (let i = 0; i < pos.count; i++) {
    const o = i * 3;
    const rx = rest[o] ?? 0;
    const ry = rest[o + 1] ?? 0;
    const rz = rest[o + 2] ?? 0;
    const disp = Math.hypot((pos.array[o] ?? 0) - rx, (pos.array[o + 1] ?? 0) - ry, (pos.array[o + 2] ?? 0) - rz);
    const reach = Math.hypot(rx - DAMAGE.halfWidth, rz - 0.2);
    if (reach < DAMAGE.bulletRadius * 0.5) maxNearDisp = Math.max(maxNearDisp, disp);
    else if (reach > DAMAGE.bulletRadius + 0.1) maxFarDisp = Math.max(maxFarDisp, disp);
    assert.ok(disp <= DAMAGE.maxDent + 1e-5);
  }
  assert.ok(maxNearDisp > 0.005, `expected visible panel crease near bullet hit, got ${maxNearDisp}`);
  assert.equal(maxFarDisp, 0, 'vertices outside bulletRadius should stay untouched');

  for (let i = 0; i < 30; i++) dmg.bulletHit(DAMAGE.halfWidth, 0.2, 100);
  for (let i = 0; i < pos.count; i++) {
    const o = i * 3;
    const disp = Math.hypot(
      (pos.array[o] ?? 0) - (rest[o] ?? 0),
      (pos.array[o + 1] ?? 0) - (rest[o + 1] ?? 0),
      (pos.array[o + 2] ?? 0) - (rest[o + 2] ?? 0),
    );
    assert.ok(disp <= DAMAGE.maxDent + 1e-5, `repeated gunfire must stay within maxDent, got ${disp}`);
  }

  dmg.repair();
  for (let step = 0; step < 120; step++) dmg.update(1 / 60);
  for (let i = 0; i < pos.array.length; i++) {
    assert.ok(Math.abs((pos.array[i] ?? 0) - (rest[i] ?? 0)) < 1e-6);
  }
});
