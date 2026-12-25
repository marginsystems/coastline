import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { HOUSE_PLANS } from '../../../sim/world/neighborhoods.ts';
import { RESIDENCE_INTERIOR } from '../../../sim/world/residence-interiors.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { buildResidenceInteriorViews } from './residence-interior-views.ts';
import { STREET_SIDE } from './street-side.ts';

const world = buildWorld(MALIBU), views = buildResidenceInteriorViews(world);

function batches(): THREE.InstancedMesh[] {
  const found: THREE.InstancedMesh[] = [];
  views.group.traverse((node) => { if (node instanceof THREE.InstancedMesh && node.name.startsWith('Residence interior')) found.push(node); });
  return found;
}

test('no neighbourhood holds more furniture than its batches can draw', () => {
  for (const { lot } of world.residenceInteriors.lots) {
    for (const [dx, dz] of [[0, 0], [24, 0], [-24, 0], [0, 24], [0, -24]] as const) {
      views.update(lot.x + dx, lot.z + dz);
      for (const batch of batches()) assert.ok(batch.count < batch.instanceMatrix.count, `${batch.name} is full at ${lot.x + dx}, ${lot.z + dz}`);
    }
  }
});

test('joined rooms share one unbroken floor', () => {
  const matrix = new THREE.Matrix4(), size = new THREE.Vector3(), place = new THREE.Vector3(), turn = new THREE.Quaternion(), point = new THREE.Vector3();
  for (const style of ['cottage', 'spanish', 'duplex'] as const) {
    const entry = world.residenceInteriors.lots.find(({ lot }) => lot.style === style);
    const wing = HOUSE_PLANS[style].masses.find(({ part }) => part === 'wing');
    assert.ok(entry && wing);
    const { lot } = entry;
    views.update(lot.x, lot.z);
    const matte = batches().find(({ name }) => name === 'Residence interior matte');
    assert.ok(matte);
    const covered = (u: number, w: number): boolean => {
      const side = u * (lot.mirrored ? -1 : 1) * lot.scale, deep = w * lot.scale;
      const x = lot.x + side * Math.cos(lot.yaw) + deep * Math.sin(lot.yaw), z = lot.z - side * Math.sin(lot.yaw) + deep * Math.cos(lot.yaw);
      for (let i = 0; i < matte.count; i++) {
        matte.getMatrixAt(i, matrix);
        matrix.decompose(place, turn, size);
        if (size.y > 0.07 || Math.abs(place.y - RESIDENCE_INTERIOR.floorY) > 0.01) continue;
        point.set(x, place.y, z).sub(place).applyQuaternion(turn.invert());
        if (Math.abs(point.x) <= size.x / 2 + 1e-6 && Math.abs(point.z) <= size.z / 2 + 1e-6) return true;
      }
      return false;
    };
    for (let step = -0.3; step <= 0.3; step += 0.05) {
      const [u, w] = style === 'duplex' ? [wing.u0 + step, (wing.back + wing.front) / 2] : [(wing.u0 + wing.u1) / 2, wing.back + step];
      assert.ok(covered(u, w), `${style} floor is open at ${step.toFixed(2)}`);
    }
  }
});

test('front and garage doors look out to the street, room doors do not', () => {
  const { lot } = world.residenceInteriors.lots.find(({ garageDoorTag, interiorDoorTags }) => garageDoorTag && interiorDoorTags.length > 0) ?? { lot: null };
  assert.ok(lot);
  views.update(lot.x, lot.z);
  const doors = views.group.getObjectByName('Residence door bodies'), matrix = new THREE.Matrix4(), place = new THREE.Vector3();
  assert.ok(doors instanceof THREE.InstancedMesh && doors.count > 3);
  const side = doors.geometry.getAttribute(STREET_SIDE.attribute), seen = new Set<string>();
  for (let i = 0; i < doors.count; i++) {
    doors.getMatrixAt(i, matrix);
    place.setFromMatrixPosition(matrix);
    const def = world.doors.defs.find(({ x, z, y, height }) => Math.hypot(x - place.x, z - place.z) < 1e-3 && Math.abs(y + height / 2 - place.y) < 1e-3);
    assert.ok(def?.tag);
    const outside = !def.tag.startsWith('res-int'), want = outside ? [Math.sin(def.yaw), Math.cos(def.yaw)] : [0, 0];
    assert.ok(Math.hypot(side.getX(i) - (want[0] ?? 0), side.getY(i) - (want[1] ?? 0)) < 1e-6, def.tag);
    seen.add(def.tag.split(':')[0] ?? '');
  }
  assert.deepEqual([...seen].sort(), ['res-front', 'res-garage', 'res-int']);
});
