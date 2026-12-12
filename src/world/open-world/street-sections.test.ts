import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { groundLayerOf, onGround } from '../ground-layers.ts';
import { streetSections } from './street-sections.ts';

for (const indexed of [false, true]) {
  test('road sections keep every corner and its winding, indexed ' + indexed, () => {
    const grid = new THREE.PlaneGeometry(1024, 224, 97, 13).rotateX(-Math.PI / 2);
    const g = indexed ? grid : grid.toNonIndexed();
    const source = onGround(new THREE.Mesh(g, new THREE.MeshStandardMaterial()), 'paint');
    source.name = 'street';
    source.receiveShadow = true;
    source.layers.set(2);
    const patches = streetSections(source, 160, 0);
    assert.ok(patches.length > 5);
    const vertices = g.getAttribute('position');
    const index = g.index;
    const target = new Set<string>();
    for (let i = 0; i < (index?.count ?? vertices.count); i += 3) {
      target.add(index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)].join() : [i, i + 1, i + 2].join());
    }
    for (const patch of patches) {
      const geo = patch.geometry;
      assert.equal(patch.material, source.material);
      assert.equal(patch.name, source.name);
      assert.equal(patch.renderOrder, source.renderOrder);
      assert.equal(patch.layers.mask, source.layers.mask);
      assert.equal(patch.receiveShadow, source.receiveShadow);
      assert.equal(groundLayerOf(patch), 'paint');
      for (const [key, attr] of Object.entries(g.attributes)) assert.equal(geo.getAttribute(key), attr);
      assert.ok(geo.index && geo.boundingBox && geo.boundingSphere);
      for (let i = 0; i < geo.index.count; i += 3) {
        const triangle = [geo.index.getX(i), geo.index.getX(i + 1), geo.index.getX(i + 2)];
        assert.ok(target.delete(triangle.join()));
        for (const v of triangle) {
          const point = new THREE.Vector3().fromBufferAttribute(vertices, v);
          assert.ok(geo.boundingBox.containsPoint(point) && geo.boundingSphere.containsPoint(point));
        }
      }
    }
    assert.equal(target.size, 0);
    const camera = new THREE.PerspectiveCamera(45, 1, 0.25, 240);
    camera.position.set(0, 3, 1);
    camera.updateMatrixWorld(true);
    const planes = new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse));
    const visible = patches.filter(p => planes.intersectsObject(p));
    assert.ok(visible.length > 0 && visible.length < patches.length / 2);
  });
}

test('small and partially drawn road meshes retain their original draw ranges', () => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry());
  assert.equal(streetSections(mesh)[0], mesh);
  mesh.geometry.clearGroups();
  mesh.geometry.setDrawRange(3, 6);
  assert.equal(streetSections(mesh, 1, 0)[0], mesh);
});
