import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { VehicleProbe, type ProbeRenderer } from './vehicle-probe.ts';

test('vehicle probe reflects sky dome, buildings, and skyline while skipping instanced prop batches', () => {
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
  rendererStub.render = () => { renderedFaces += 1; };
  probe.setInterval(0.5);
  const tex = probe.captureImmediate(0, 0, 0, 0, { value: 1 }, 1);
  assert.ok(tex !== null);
  assert.equal(renderedFaces, 6);
  probe.dispose();
});
