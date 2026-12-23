import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { POOL_WATER, poolGeometry, poolMaterial } from './pool-water.ts';

const PAD = { x: 40, z: -12, yaw: Math.PI / 2, width: 8.4, length: 4.2 };

test('every corner of a pool knows its place in the tank, whichever way the pool is turned', () => {
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const geometry = poolGeometry([{ ...PAD, yaw }]);
    const position = geometry.getAttribute('position'), spot = geometry.getAttribute('poolSpot'), turn = geometry.getAttribute('poolTurn');
    assert.equal(position.count, 6);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i) - PAD.x, z = position.getZ(i) - PAD.z, c = turn.getX(i), s = turn.getY(i);
      assert.ok(Math.abs(x * c - z * s - spot.getX(i)) < 1e-5);
      assert.ok(Math.abs(x * s + z * c - spot.getY(i)) < 1e-5);
      assert.ok(Math.abs(Math.abs(spot.getX(i)) - spot.getZ(i)) < 1e-6);
      assert.ok(Math.abs(Math.abs(spot.getY(i)) - spot.getW(i)) < 1e-6);
    }
    geometry.dispose();
  }
});

test('the water shader finds every hook it replaces and keeps the clock it was given', () => {
  const time = { value: 3 }, material = poolMaterial(time);
  const { vertexShader, fragmentShader, uniforms } = THREE.ShaderLib.standard;
  const shader = { name: 'pool', vertexShader, fragmentShader, uniforms: THREE.UniformsUtils.clone(uniforms), defines: {} };
  Reflect.apply(material.onBeforeCompile, material, [shader, null]);
  assert.equal(shader.uniforms['uPoolTime'], time);
  assert.ok(shader.uniforms['uPoolDay']);
  assert.match(shader.vertexShader, /vPoolSpot = poolSpot;/);
  for (const part of ['vec3 poolTank(', 'diffuseColor.rgb = poolTank(', 'vec2 poolTilt', 'totalEmissiveRadiance += diffuseColor.rgb']) assert.ok(shader.fragmentShader.includes(part), part);
  assert.ok(POOL_WATER.deep > POOL_WATER.shallow);
  material.dispose();
});
