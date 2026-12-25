import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { streetLight } from './street-light.ts';
import { reflectStreet } from './traffic-reflections.ts';

test('paint and glass reflect the buildings once and other parts keep their shader', () => {
  const [body, glass, tyre] = ['Body', 'Glass', 'Tyre'].map((name) => new THREE.MeshPhysicalMaterial({ name }));
  assert.ok(body && glass && tyre);
  const plain = tyre.customProgramCacheKey();
  const cars = new THREE.Group().add(...[body, body, glass, tyre].map((material) => new THREE.Mesh(new THREE.BoxGeometry(), material)));
  reflectStreet(cars);
  reflectStreet(cars);
  for (const material of [body, glass]) assert.equal(material.customProgramCacheKey().split('street-projection').length, 2);
  assert.equal(tyre.customProgramCacheKey(), plain);
  const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '', fragmentShader: THREE.ShaderLib.physical.fragmentShader };
  Reflect.apply(body.onBeforeCompile, body, [shader, null]);
  assert.equal(shader.uniforms.uVehicleDay, streetLight.uStreetDay);
  assert.match(shader.fragmentShader, /localReflection\(p, ray/);
  assert.match(shader.fragmentShader, /#define FACADE_SPREAD 0\.050/);
});
