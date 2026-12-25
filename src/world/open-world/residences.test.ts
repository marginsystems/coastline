import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { HOUSE_STYLES } from '../../../sim/world/neighborhoods.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
const element = (): object => ({ style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, setAttribute: () => undefined });
Object.assign(globalThis, { document: { createElement: element, createElementNS: element }, self: globalThis });
process.on('unhandledRejection', () => undefined);
Object.assign(console, { warn: () => undefined });
const { buildResidences, RESIDENCES } = await import('./residences.ts');
const { residenceGeometry } = await import('./residence-models.ts');
const { isBuildingSunSource } = await import('../../render/building-sun.ts');

const world = buildWorld(MALIBU), residences = buildResidences(world);

const spotOf = (x: number, z: number): string => `${Math.fround(x).toFixed(1)},${Math.fround(z).toFixed(1)}`;

function houseSpots(wanted: (mesh: THREE.InstancedMesh) => boolean): string[] {
  const pose = new THREE.Matrix4(), spots: string[] = [];
  for (const mesh of residences.houses.children) {
    assert.ok(mesh instanceof THREE.InstancedMesh);
    if (!wanted(mesh)) continue;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, pose);
      spots.push(spotOf(pose.elements[12] ?? 0, pose.elements[14] ?? 0));
    }
  }
  return spots;
}

test('every lot gets exactly one drawn house, standing where the collision walls are', () => {
  for (const view of [null, [1097, -180], [0, 300], [-900, 100], [1097, -180]] as const) {
    if (view) residences.update(view[0], view[1]);
    const spots = new Set<string>(), drawn = houseSpots(() => true);
    for (const spot of drawn) spots.add(spot);
    assert.equal(drawn.length, world.houseLots.length);
    assert.equal(spots.size, world.houseLots.length);
    for (const { x, z } of world.houseLots) assert.ok(spots.has(spotOf(x, z)));
  }
  assert.ok(residences.houses.children.length <= HOUSE_STYLES.length * 4);
});

test('the sunlight bake sees every house in full detail before the first frame', () => {
  const fresh = buildResidences(world);
  const baked = fresh.houses.children.filter((mesh) => mesh instanceof THREE.Mesh && isBuildingSunSource(mesh));
  assert.equal(baked.reduce((sum, mesh) => sum + (mesh instanceof THREE.InstancedMesh ? mesh.count : 0), 0), world.houseLots.length);
});

test('houses within reach keep full detail and their shadows, far ones use fewer triangles', () => {
  residences.update(1097, -180);
  const close = new Set(houseSpots((mesh) => mesh.castShadow));
  const near = world.houseLots.filter(({ x, z }) => Math.hypot(x - 1097, z + 180) <= RESIDENCES.detailMetres);
  assert.ok(near.length > 50);
  assert.equal(close.size, near.length);
  for (const { x, z } of near) assert.ok(close.has(spotOf(x, z)));
  for (const style of HOUSE_STYLES) {
    const full = residenceGeometry(style, false).getAttribute('position').count, far = residenceGeometry(style, false, true).getAttribute('position').count;
    assert.ok(far < full, style);
  }
});

test('lawns, drives, pools and yard ground all face the sky', () => {
  assert.equal(residences.yards.children.length, 5);
  for (const mesh of residences.yards.children) {
    assert.ok(mesh instanceof THREE.Mesh && mesh.geometry instanceof THREE.BufferGeometry);
    const position = mesh.geometry.getAttribute('position'), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < position.count; i += 3) {
      a.fromBufferAttribute(position, i);
      b.fromBufferAttribute(position, i + 1).sub(a);
      c.fromBufferAttribute(position, i + 2).sub(a);
      assert.ok(b.cross(c).y > 0, mesh.name);
    }
  }
});

test('every corner of every lawn knows how its lot is mown', () => {
  const lawns = residences.yards.children.find(({ name }) => name === 'Mown front and back lawns');
  assert.ok(lawns instanceof THREE.Mesh && lawns.geometry instanceof THREE.BufferGeometry);
  const mow = lawns.geometry.getAttribute('mow');
  assert.equal(mow.count, lawns.geometry.getAttribute('position').count);
  assert.equal(mow.itemSize, 4);
});
