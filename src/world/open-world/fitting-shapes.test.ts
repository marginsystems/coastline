import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { fittingGeometry, fittingMaterial, type FittingShape } from './fitting-shapes.ts';

const SHAPES: readonly FittingShape[] = ['round', 'cone', 'ring', 'ball', 'spines', 'goods'];

test('every shape fills a one metre box, so a size in metres is the size drawn', () => {
  for (const shape of SHAPES) {
    const geometry = fittingGeometry(shape);
    geometry.computeBoundingBox();
    const size = geometry.boundingBox?.getSize(new THREE.Vector3()) ?? new THREE.Vector3();
    assert.ok(size.x > 0.95 && size.x <= 1.001 && size.y > 0.93 && size.y <= 1.001, `${shape} ${size.toArray().join()}`);
    assert.ok((geometry.index?.count ?? 0) / 3 <= 260, `${shape} has too many triangles`);
    geometry.dispose();
  }
});

test('shelf stock draws its own books and packets, and plain shapes share one shader', () => {
  const keys = new Map<string, number>();
  for (const shape of SHAPES) {
    const material = fittingMaterial(shape), { vertexShader, fragmentShader, uniforms } = THREE.ShaderLib.standard;
    const shader = { name: shape, vertexShader, fragmentShader, uniforms: THREE.UniformsUtils.clone(uniforms), defines: {} };
    Reflect.apply(material.onBeforeCompile, material, [shader, null]);
    assert.ok(!shader.fragmentShader.includes('intSampleLightmass(vIntWorld, intN'));
    assert.equal(shader.fragmentShader.includes('diffuseColor.rgb = spineColor('), shape === 'spines');
    assert.equal(shader.fragmentShader.includes('diffuseColor.rgb = packetColor('), shape === 'goods');
    assert.equal(material.userData.skipBuildingSun, true);
    keys.set(material.customProgramCacheKey(), (keys.get(material.customProgramCacheKey()) ?? 0) + 1);
    material.dispose();
  }
  assert.deepEqual([...keys.values()].sort(), [1, 1, 4]);
});
