import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import {
  sampleThrowArc,
  spawnThrowable,
  createThrowableState,
  stepThrowables,
  THROWABLE_DEFS,
  THROWABLE_SIM,
  type ThrowableWorldQuery,
} from '../../sim/throwables.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import { createThrowableFx, THROWABLE_COLORS, THROWABLE_FX } from './throwable-fx.ts';

function flatWorld(): ThrowableWorldQuery {
  return {
    groundAt: () => 0,
    pushCircleOut: () => null,
    shotRayDist: (_o, _d, maxDist) => maxDist,
  };
}

test('createThrowableFx runs safely in Node without DOM, adds zero PointLights, and places overlays on UNREFLECTED_LAYER', () => {
  const fx = createThrowableFx();
  let pointLights = 0;
  fx.group.traverse((obj) => {
    if (obj instanceof THREE.PointLight) pointLights++;
  });
  assert.equal(pointLights, 0);
  assert.ok(fx.overlays.length >= 4);

  const unreflectedMask = new THREE.Layers();
  unreflectedMask.set(UNREFLECTED_LAYER);
  for (const obj of fx.overlays) {
    assert.equal(obj.layers.test(unreflectedMask), true);
  }
});

test('createThrowableFx keeps scene graph zero-allocation while syncing preview, canisters, smoke clouds, and EMP pulses', () => {
  const fx = createThrowableFx();
  const world = flatWorld();
  const initialChildren = fx.group.children.length;

  const arc = sampleThrowArc({ x: 0, y: 1.5, z: 0 }, 0, 0.1, 'emp', world);
  fx.sync([], [], arc, 'emp', 0.25, 1 / 60);
  const previewStats = fx.stats();
  assert.equal(previewStats.previewVisible, true);
  assert.equal(previewStats.previewVertices, arc.points.length);
  assert.equal(fx.group.children.length, initialChildren);

  const arcLine = fx.overlays.find((o): o is THREE.Line => o instanceof THREE.Line);
  const landingRing = fx.overlays.find(
    (o): o is THREE.Mesh => o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && o.geometry instanceof THREE.RingGeometry,
  );
  assert.ok(arcLine);
  assert.ok(landingRing);
  assert.ok(arcLine.material instanceof THREE.LineBasicMaterial);
  assert.equal(arcLine.material.color.getHex(), THROWABLE_COLORS.emp);
  const scaleA = landingRing.scale.x;

  fx.sync([], [], arc, 'frag', 0.35, 1 / 60);
  assert.equal(arcLine.material.color.getHex(), THROWABLE_COLORS.frag);
  assert.notEqual(landingRing.scale.x, scaleA);

  fx.sync([], [], arc, 'smoke', 0.45, 1 / 60);
  assert.equal(arcLine.material.color.getHex(), THROWABLE_COLORS.smoke);

  const state = createThrowableState();
  for (let i = 0; i < THROWABLE_SIM.maxActive + 5; i++) {
    spawnThrowable(state, 1, 'Alpha', 'frag', { x: i, y: 1.5, z: 2 }, { x: 0, y: 2, z: 6 });
  }
  const urgent = state.projectiles[0];
  assert.ok(urgent);
  urgent.fuse = 0.25;

  const normal = state.projectiles[1];
  assert.ok(normal);
  normal.fuse = 2.5;

  fx.sync(state.projectiles, state.clouds, null, 'frag', 0.02, 1 / 60);
  const projStats = fx.stats();
  assert.equal(projStats.previewVisible, false);
  assert.equal(projStats.previewVertices, 0);
  assert.equal(projStats.activeCanisters, THROWABLE_SIM.maxActive);
  assert.equal(fx.group.children.length, initialChildren);

  const canisterMesh = fx.group.children.find(
    (o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh && o.count === THROWABLE_SIM.maxActive,
  );
  assert.ok(canisterMesh);
  const urgentColor = new THREE.Color();
  const normalColor = new THREE.Color();
  canisterMesh.getColorAt(0, urgentColor);
  canisterMesh.getColorAt(1, normalColor);
  assert.ok(urgentColor.g > normalColor.g && urgentColor.b > normalColor.b);

  const smokeState = createThrowableState();
  spawnThrowable(smokeState, 1, 'Alpha', 'smoke', { x: 4, y: 1, z: 8 }, { x: 0, y: 0, z: 0 }, THROWABLE_DEFS.smoke.fuse);
  stepThrowables(smokeState, world, 0.5);
  assert.equal(smokeState.clouds.length, 1);

  for (let i = 0; i < 15; i++) {
    fx.sync([], smokeState.clouds, null, 'smoke', i * 0.05, 0.05);
  }
  assert.equal(fx.stats().activeClouds, 1);
  assert.equal(fx.group.children.length, initialChildren);

  for (let i = 0; i < THROWABLE_FX.maxEmpPulses + 4; i++) {
    fx.triggerEmpPulse(i * 2, 0.5, 4, THROWABLE_DEFS.emp.empRadius);
  }
  assert.equal(fx.stats().activeEmpPulses, THROWABLE_FX.maxEmpPulses);
  assert.equal(fx.group.children.length, initialChildren);

  const empRingMesh = fx.overlays.find(
    (o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh && o.geometry instanceof THREE.RingGeometry,
  );
  assert.ok(empRingMesh);
  const startMat = new THREE.Matrix4();
  const midMat = new THREE.Matrix4();
  const startScale = new THREE.Vector3();
  const midScale = new THREE.Vector3();
  const dummyPos = new THREE.Vector3();
  const dummyQuat = new THREE.Quaternion();
  empRingMesh.getMatrixAt(0, startMat);
  startMat.decompose(dummyPos, dummyQuat, startScale);

  fx.sync([], [], null, 'frag', 1.0, THROWABLE_FX.empPulseDuration * 0.5);
  assert.equal(fx.stats().activeEmpPulses, THROWABLE_FX.maxEmpPulses);
  assert.equal(fx.stats().activeCanisters, 0);
  assert.equal(fx.stats().activeClouds, 0);
  empRingMesh.getMatrixAt(0, midMat);
  midMat.decompose(dummyPos, dummyQuat, midScale);
  assert.ok(midScale.x > startScale.x);

  fx.sync([], [], null, 'frag', 2.0, THROWABLE_FX.empPulseDuration);
  assert.equal(fx.stats().activeEmpPulses, 0);
  assert.equal(fx.group.children.length, initialChildren);
});
