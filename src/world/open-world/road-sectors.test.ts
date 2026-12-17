import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { splitGeometryBySector } from './road-sectors.ts';

function makeQuadGeometry(centers: readonly (readonly [number, number])[], indexed: boolean): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const custom: number[] = [];
  const indices: number[] = [];
  for (const [cx, cz] of centers) {
    const base = pos.length / 3;
    const corners: readonly (readonly [number, number])[] = [
      [cx - 1, cz - 1], [cx + 1, cz - 1], [cx + 1, cz + 1], [cx - 1, cz + 1],
    ];
    if (indexed) {
      for (const [x, z] of corners) {
        pos.push(x, 0.01, z);
        uv.push(x * 0.1, z * 0.1);
        custom.push(cx, cz);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    } else {
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const [x = 0, z = 0] = corners[i] ?? [];
        pos.push(x, 0.01, z);
        uv.push(x * 0.1, z * 0.1);
        custom.push(cx, cz);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aPaintAcross', new THREE.Float32BufferAttribute(custom, 2));
  if (indexed) geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

test('splitGeometryBySector partitions indexed and non-indexed geometry into frustum-cullable sectors preserving all triangles and attributes', () => {
  for (const indexed of [true, false]) {
    const source = makeQuadGeometry([[-450, -450], [50, 50], [450, 450]], indexed);
    const parts = splitGeometryBySector(source, 200);
    assert.equal(parts.length, 3);
    let totalTris = 0;
    for (const part of parts) {
      assert.ok(part.getAttribute('position'));
      assert.ok(part.getAttribute('normal'));
      assert.ok(part.getAttribute('uv'));
      assert.ok(part.getAttribute('aPaintAcross'));
      assert.ok(part.boundingSphere && part.boundingSphere.radius < 10);
      totalTris += (part.index ? part.index.count : part.getAttribute('position').count) / 3;
    }
    assert.equal(totalTris, 6);

    const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    cam.position.set(50, 10, 70);
    cam.lookAt(50, 0, 50);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
    );
    const visible = parts.filter((part) => part.boundingSphere && frustum.intersectsSphere(part.boundingSphere));
    assert.equal(visible.length, 1);
  }
});
