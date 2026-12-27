import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { VehicleProbe, type ProbeRenderer } from './vehicle-probe.ts';

test('vehicle probe reflects sky dome, buildings, and skyline while skipping instanced prop batches', async () => {
  const scene = new THREE.Scene();
  const venue = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const building = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const skyline = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 4);
  skyline.name = 'Skyline facades';
  const streetClutter = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 200);
  const range = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial());
  range.name = 'Santa Monica Mountains';
  venue.add(building, skyline, streetClutter, range);
  scene.add(venue, dome);

  const rendererStub: ProbeRenderer = {
    coordinateSystem: THREE.WebGLCoordinateSystem,
    getRenderTarget: () => null,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    setRenderTarget: () => undefined,
    clear: () => undefined,
    render: () => undefined,
    compileAsync: () => Promise.resolve(scene),
    shadowMap: { enabled: false, autoUpdate: false, needsUpdate: false, type: THREE.PCFShadowMap, render: () => undefined },
  };
  const filtered = new THREE.WebGLRenderTarget(768, 1024, { type: THREE.HalfFloatType });
  filtered.texture.mapping = THREE.CubeUVReflectionMapping;
  let disposed = false, released = false;
  filtered.addEventListener('dispose', () => { released = true; });
  let renderedFaces = 0;
  const filteredAt: number[] = [];
  const probe = new VehicleProbe(rendererStub, scene, venue, dome, {
    fromCubemap(source, reuse) {
      assert.equal(reuse, filteredAt.length === 0 ? null : filtered);
      assert.equal(source.type, THREE.HalfFloatType);
      assert.equal(source.images.length, 6);
      for (const face of source.images) {
        assert.ok(face && typeof face === 'object' && 'width' in face && 'height' in face);
        assert.equal(face.width, 256);
        assert.equal(face.height, 256);
      }
      filteredAt.push(renderedFaces);
      return filtered;
    },
    dispose() { disposed = true; },
  });
  assert.equal(dome.layers.isEnabled(2), true);
  assert.equal(building.layers.isEnabled(2), true);
  assert.equal(skyline.layers.isEnabled(2), true);
  assert.equal(range.layers.isEnabled(2), true);
  assert.equal(streetClutter.layers.isEnabled(2), false);
  const shadowed: boolean[] = [];
  rendererStub.render = () => { renderedFaces += 1; shadowed.push(rendererStub.shadowMap.needsUpdate); };
  assert.equal(probe.prime(), null);
  probe.setInterval(0.5);
  const sky = new THREE.WebGLRenderTarget(768, 1024, { type: THREE.HalfFloatType }).texture;
  sky.mapping = THREE.CubeUVReflectionMapping;
  scene.environment = sky;
  assert.equal(probe.prime(), sky);
  assert.deepEqual(filteredAt, []);
  scene.environment = null;
  const primed = probe.prime();
  assert.equal(renderedFaces, 0);
  const mirror = { value: 1 };
  let steps = 0;
  const tex = await probe.captureAll(0, 0, 0, 0, mirror, 1, async () => { steps += 1; assert.equal(mirror.value, 1); });
  assert.ok(tex !== null);
  assert.equal(primed, tex);
  assert.equal(tex, filtered.texture);
  assert.equal(tex.mapping, THREE.CubeUVReflectionMapping);
  assert.equal(tex.type, THREE.HalfFloatType);
  assert.equal(renderedFaces, 6);
  assert.equal(steps, 6);
  assert.deepEqual(shadowed, [true, false, false, false, false, false]);
  assert.equal(rendererStub.shadowMap.needsUpdate, false);
  assert.deepEqual(filteredAt, [0, 6]);
  for (let i = 0; i < 30 && renderedFaces < 12; i++) {
    assert.equal(probe.update(8, 0, 0, 1 + i / 60, mirror, null, 1), tex);
    assert.equal(mirror.value, 1);
  }
  assert.deepEqual(filteredAt, [0, 6, 12]);
  probe.dispose();
  assert.ok(released && disposed);
});
