import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { FURNITURE, furnitureGeometry, furnitureMaterial } from './furniture-form.ts';

test('every corner of a piece turns outward and keeps the full size of the box', () => {
  for (const finish of ['fabric', 'joinery'] as const) {
    const geometry = furnitureGeometry(finish);
    const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
    const direction = new THREE.Vector3(), corner = new THREE.Vector3();
    let flat = 0;
    for (let i = 0; i < position.count; i++) {
      corner.fromBufferAttribute(position, i);
      direction.fromBufferAttribute(normal, i);
      assert.ok([corner.x, corner.y, corner.z].every((side) => Math.abs(side) === 0.5));
      assert.ok(Math.abs(direction.length() - 1) < 1e-6);
      assert.ok(direction.dot(corner) > 0);
      if (Math.max(Math.abs(direction.x), Math.abs(direction.y), Math.abs(direction.z)) > 0.999) flat += 1;
    }
    assert.ok(flat >= 24, `${finish} ${flat}`);
    geometry.dispose();
  }
  assert.ok(FURNITURE.share.fabric < 0.5 && FURNITURE.share.joinery < 0.5);
});

test('furniture shaders round each piece in metres and swap the room treatment for cloth or timber', () => {
  const keys = new Set<string>();
  for (const [finish, detail] of [['fabric', 'fabricDetail(vPiecePoint'], ['joinery', 'joineryDetail(vPiecePoint']] as const) {
    const material = furnitureMaterial(finish);
    const { vertexShader, fragmentShader, uniforms } = THREE.ShaderLib.standard;
    const shader = { name: finish, vertexShader, fragmentShader, uniforms: THREE.UniformsUtils.clone(uniforms), defines: {} };
    Reflect.apply(material.onBeforeCompile, material, [shader, null]);
    assert.ok(shader.vertexShader.includes('pieceRound / pieceSize'));
    assert.ok(shader.vertexShader.indexOf('transformed = position + (normal') < shader.vertexShader.indexOf('vec4 intPos = vec4(transformed'));
    assert.ok(shader.fragmentShader.includes(detail));
    assert.ok(!shader.fragmentShader.includes('intMicroDetail(vIntWorld, intN'));
    assert.ok(!shader.fragmentShader.includes('intSampleLightmass(vIntWorld, intN'));
    assert.equal(material.userData.skipBuildingSun, true);
    keys.add(material.customProgramCacheKey());
    material.dispose();
  }
  assert.equal(keys.size, 2);
});
