import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { CompileBatch, submitSurfaces } from './compile-batch.ts';

function recordingRenderer() {
  const previous = new THREE.WebGLRenderTarget();
  const changes: unknown[] = [];
  const targets: THREE.Object3D[] = [];
  const lights: THREE.Light[] = [];
  const renderer: Parameters<typeof submitSurfaces>[0] = {
    getRenderTarget: () => previous,
    getActiveCubeFace: () => 4,
    getActiveMipmapLevel: () => 2,
    setRenderTarget: (...args) => { changes.push(args); },
    compile: (scene, camera, lighting) => {
      for (const source of [scene, lighting]) source?.traverseVisible((node) => {
        if (node instanceof THREE.Light && node.layers.test(camera.layers)) lights.push(node);
      });
      scene.traverse((node) => { targets.push(node); });
      return new Set();
    },
  };
  return { renderer, previous, changes, targets, lights };
}

test('early material submission uses the final light layout once, even for unpopulated or hidden meshes', () => {
  const camera = new THREE.Camera(), scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(), car = new THREE.Group(), spot = new THREE.SpotLight();
  const lamp = new THREE.PointLight(), dark = new THREE.PointLight();
  dark.visible = false;
  const batch = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshPhysicalMaterial(), 1);
  batch.count = 0;
  batch.visible = false;
  const parent = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const coast = new THREE.Texture();
  coast.mapping = THREE.EquirectangularReflectionMapping;
  const fallback = new THREE.Mesh(parent.geometry, new THREE.MeshStandardMaterial({ envMap: coast }));
  parent.add(spot, batch, new THREE.Mesh(), fallback);
  car.add(parent, dark);
  scene.add(sun);
  const target = new THREE.WebGLRenderTarget();
  const { renderer, previous, changes, targets, lights } = recordingRenderer();
  const submit = () => submitSurfaces(renderer, camera, scene, target, [car], [car, lamp]);
  submit();
  assert.equal(changes.length, 0);
  scene.environment = new THREE.Texture();
  scene.environment.mapping = THREE.CubeUVReflectionMapping;
  submit();
  assert.deepEqual(changes, [[target], [previous, 4, 2]]);
  assert.deepEqual(targets, [parent, batch]);
  assert.deepEqual(lights, [sun, spot, lamp]);
  assert.equal(batch.count, 0);
  assert.equal(batch.visible, false);
  assert.equal(parent.parent, car);
  assert.equal(spot.parent, parent);
  assert.equal(sun.parent, scene);
  assert.equal(fallback.material.envMap, coast);
});

test('a failed compile restores the original render target and drops every borrowed mesh', () => {
  const batch = new CompileBatch();
  const target = new THREE.WebGLRenderTarget();
  const { renderer, previous, changes } = recordingRenderer();
  renderer.compile = () => { throw new Error('failed compilation'); };
  assert.throws(() => batch.submit(renderer, new THREE.Camera(), new THREE.Scene(), target, [new THREE.Mesh()]), /failed compilation/);
  assert.deepEqual(changes, [[target], [previous, 4, 2]]);
  assert.equal(batch.children.length, 0);
});
