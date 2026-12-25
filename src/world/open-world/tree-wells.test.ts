import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { mulchBed, mulchHeight, TREE_WELL, wellRing } from './tree-wells.ts';

function triangles(geometry: THREE.BufferGeometry): { readonly centre: THREE.Vector3; readonly normal: THREE.Vector3 }[] {
  const flat = geometry.toNonIndexed(), at = flat.getAttribute('position'), corner = (i: number): THREE.Vector3 => new THREE.Vector3().fromBufferAttribute(at, i);
  return Array.from({ length: at.count / 3 }, (_, i) => {
    const [a, b, c] = [corner(i * 3), corner(i * 3 + 1), corner(i * 3 + 2)];
    return { centre: a.clone().add(b).add(c).divideScalar(3), normal: new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize() };
  });
}

test('the kerb ring faces out, up and in, and closes at every corner', () => {
  const ring = wellRing(), at = ring.getAttribute('position');
  for (const { centre, normal } of triangles(ring)) {
    const reach = Math.max(Math.abs(centre.x), Math.abs(centre.z)), outward = Math.abs(centre.x) > Math.abs(centre.z) ? normal.x * Math.sign(centre.x) : normal.z * Math.sign(centre.z);
    if (reach > 0.7) assert.ok(outward > 0.3, `outer face at ${reach.toFixed(3)} turns ${outward.toFixed(2)}`);
    else if (reach < 0.63) assert.ok(outward < -0.3, `inner face at ${reach.toFixed(3)} turns ${outward.toFixed(2)}`);
    else assert.ok(normal.y > 0.99);
  }
  const corners = new Map<string, number>();
  for (let i = 0; i < at.count; i++) {
    assert.ok(Math.abs(Math.abs(at.getX(i)) - Math.abs(at.getZ(i))) < 1e-6);
    const key = [at.getX(i), at.getY(i), at.getZ(i)].map((n) => n.toFixed(4)).join();
    corners.set(key, (corners.get(key) ?? 0) + 1);
  }
  for (const [key, shared] of corners) assert.ok(shared >= 2, `${key} is an open corner`);
});

test('the mulch is a mound inside the kerb with loose chips lying on top', () => {
  const bed = mulchBed(), at = bed.getAttribute('position'), grid = (TREE_WELL.bed.cells + 1) ** 2;
  assert.ok(mulchHeight(0, 0) > mulchHeight(0.5, 0) + 0.02);
  for (const { normal } of triangles(bed)) assert.ok(normal.y > 0.5);
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i), y = at.getY(i), z = at.getZ(i);
    assert.ok(Math.max(Math.abs(x), Math.abs(z)) <= TREE_WELL.bed.half + 1e-6 && y > 0.02 && y < 0.12);
    if (i < grid) continue;
    assert.ok(y > mulchHeight(x, z) + TREE_WELL.bed.scatter / 2, 'a chip is buried');
    assert.ok(Math.hypot(x, z) > TREE_WELL.chips.clear - Math.hypot(TREE_WELL.chips.length[1], TREE_WELL.chips.width[1]) / 2 - 1e-6);
  }
  assert.equal(at.count, grid + TREE_WELL.chips.count * 4);
});
