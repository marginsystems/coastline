import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { oceanSurface } from '../world/ocean.ts';
import { hideOpenSky, openSky, showOpenSky } from './open-sky.ts';

test('open water mirrors the open sky while one is shown and the town otherwise', () => {
  const sea = oceanSurface(400, 0, 200, [{ x: -200, z: 100 }, { x: 0, z: 100 }, { x: 200, z: 100 }]), camera = new THREE.PerspectiveCamera(), sky = new THREE.Texture();
  const { material } = sea;
  assert.ok(material instanceof THREE.MeshPhysicalMaterial);
  const draw = (): void => sea.onBeforeRender({} as THREE.WebGLRenderer, new THREE.Scene(), camera, sea.geometry, material, new THREE.Group());
  showOpenSky(sky, 1.7);
  draw();
  assert.equal(material.envMap, sky);
  assert.equal(material.envMapIntensity, 1.7);
  hideOpenSky(new THREE.Texture());
  hideOpenSky(null);
  assert.equal(openSky().map, sky);
  hideOpenSky(sky);
  draw();
  assert.equal(material.envMap, null);
  assert.deepEqual(openSky(), { map: null, intensity: 1 });
  sea.geometry.dispose();
  material.dispose();
});
