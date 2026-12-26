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
  venue.add(building, skyline, streetClutter);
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
  const probe = new VehicleProbe(rendererStub, scene, venue, dome);
  assert.equal(dome.layers.isEnabled(2), true);
  assert.equal(building.layers.isEnabled(2), true);
  assert.equal(skyline.layers.isEnabled(2), true);
  assert.equal(streetClutter.layers.isEnabled(2), false);
  let renderedFaces = 0;
  const shadowed: boolean[] = [];
  rendererStub.render = () => { renderedFaces += 1; shadowed.push(rendererStub.shadowMap.needsUpdate); };
  assert.equal(probe.prime(), null);
  probe.setInterval(0.5);
  const primed = probe.prime();
  assert.equal(renderedFaces, 0);
  const mirror = { value: 1 };
  let steps = 0;
  const tex = await probe.captureAll(0, 0, 0, 0, mirror, 1, async () => { steps += 1; assert.equal(mirror.value, 1); });
  assert.ok(tex !== null);
  assert.equal(primed, tex);
  assert.ok(tex instanceof THREE.CubeTexture);
  assert.equal(tex.type, THREE.HalfFloatType);
  assert.equal(tex.images.length, 6);
  for (const face of tex.images) {
    assert.equal(face.width, 256);
    assert.equal(face.height, 256);
  }
  assert.equal(renderedFaces, 6);
  assert.equal(steps, 6);
  assert.deepEqual(shadowed, [true, false, false, false, false, false]);
  assert.equal(rendererStub.shadowMap.needsUpdate, false);
  probe.dispose();
});
