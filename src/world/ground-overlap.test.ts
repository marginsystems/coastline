import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { groundLift, onGround } from './ground-layers.ts';
import { groundOverlaps, layerMismatches, scanGround, surfaceHeights } from './ground-overlap.ts';

function slab(x0: number, z0: number, x1: number, z1: number, y: number): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, y, (z0 + z1) / 2);
}

function mesh(name: string, geometry: THREE.BufferGeometry): THREE.Mesh {
  const result = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
  result.name = name;
  return result;
}

const reasons = (root: THREE.Object3D): string[] => groundOverlaps(scanGround(root)).map((overlap) => overlap.reason);

function scene(...meshes: THREE.Object3D[]): THREE.Group {
  const group = new THREE.Group();
  group.add(...meshes);
  return group;
}

test('two ribbons crossing inside one merged mesh fight', () => {
  const merged = new THREE.BufferGeometry();
  const along = slab(-20, -2, 20, 2, 0), across = slab(-2, -20, 2, 20, 0);
  const position = [...along.toNonIndexed().getAttribute('position').array, ...across.toNonIndexed().getAttribute('position').array];
  merged.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  const found = reasons(scene(onGround(mesh('asphalt', merged), 'pavement')));
  assert.ok(found.length > 0);
  assert.ok(found.every((reason) => reason === 'same-surface'));
});

test('unlayered surfaces at the same height fight', () => {
  assert.deepEqual([...new Set(reasons(scene(mesh('a', slab(0, 0, 4, 4, 0)), mesh('b', slab(2, 2, 6, 6, 0.004)))))], ['unlayered']);
});

test('two surfaces on the same layer fight', () => {
  const found = reasons(scene(onGround(mesh('a', slab(0, 0, 4, 4, 0)), 'pavement'), onGround(mesh('b', slab(2, 2, 6, 6, 0)), 'pavement')));
  assert.deepEqual([...new Set(found)], ['same-layer']);
});

test('a decal lifted onto its layer above the pavement passes', () => {
  const root = scene(
    onGround(mesh('road', slab(-10, -10, 10, 10, groundLift('pavement'))), 'pavement'),
    onGround(mesh('wear', slab(-1, -1, 1, 1, groundLift('pavement') + groundLift('wear'))), 'wear'),
    onGround(mesh('line', slab(-5, -0.1, 5, 0.1, groundLift('pavement') + groundLift('paint'))), 'paint'),
  );
  assert.deepEqual(reasons(root), []);
  assert.deepEqual(layerMismatches(root), []);
});

test('a decal sunk below the surface it should cover is inverted', () => {
  const found = reasons(scene(onGround(mesh('road', slab(-4, -4, 4, 4, 0.005)), 'pavement'), onGround(mesh('line', slab(-1, -1, 1, 1, 0)), 'paint')));
  assert.deepEqual([...new Set(found)], ['inverted']);
});

test('abutting and well separated surfaces pass', () => {
  assert.deepEqual(reasons(scene(mesh('a', slab(0, 0, 4, 4, 0)), mesh('b', slab(4, 0, 8, 4, 0)), mesh('c', slab(0, 0, 4, 4, 0.05)))), []);
});

test('a slope crossing a flat surface is not a coplanar overlap', () => {
  const ramp = slab(-4, -4, 4, 4, 0).rotateX(0.2);
  assert.deepEqual(reasons(scene(mesh('flat', slab(-4, -4, 4, 4, 0)), mesh('ramp', ramp))), []);
});

test('a material offset that disagrees with its layer is reported', () => {
  const decal = onGround(mesh('decal', slab(0, 0, 1, 1, 0.01)), 'wear');
  decal.material = new THREE.MeshStandardMaterial();
  assert.equal(layerMismatches(scene(decal)).length, 1);
});

test('surface heights sample the mesh and never drop below the fallback', () => {
  const height = surfaceHeights(slab(0, 0, 4, 4, 0.3), () => 0.1);
  assert.ok(Math.abs(height(2, 2) - 0.3) < 1e-6);
  assert.equal(height(10, 10), 0.1);
});
