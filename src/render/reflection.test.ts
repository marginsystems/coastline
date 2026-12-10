import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { PlanarReflection } from './reflection.ts';

test('wet-road reflections reuse at most one frame and refresh when the view changes', () => {
  const reflection = new PlanarReflection();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1.5, 0.3, 1600);
  camera.position.set(0, 2, 0);
  let frames = 0;
  const renderer = {
    getRenderTarget: () => null,
    setRenderTarget() {},
    clear() {},
    render() { frames++; },
  };
  const frame = (seconds = 1 / 60): void => {
    camera.updateMatrixWorld();
    reflection.update(renderer, scene, camera, seconds);
  };

  frame();
  const parkedProjection = reflection.textureMatrix.clone();
  camera.position.x += 0.08;
  frame();
  assert.equal(frames, 1);
  assert.ok(parkedProjection.equals(reflection.textureMatrix));
  frame();
  assert.equal(frames, 2);
  camera.position.x += 0.3;
  frame();
  assert.equal(frames, 3);
  camera.rotation.y += 0.02;
  frame();
  assert.equal(frames, 4);
  camera.fov = 53;
  camera.updateProjectionMatrix();
  frame();
  assert.equal(frames, 5);
  frame(1 / 30);
  assert.equal(frames, 6);
  reflection.setSize(64, 64);
  frame();
  assert.equal(frames, 7);
  reflection.invalidate();
  frame();
  assert.equal(frames, 8);
  let disposals = 0;
  reflection.target.addEventListener('dispose', () => { disposals++; });
  reflection.setSamples(2);
  assert.equal(reflection.target.samples, 2);
  assert.equal(disposals, 1);
  frame();
  assert.equal(frames, 9);
  reflection.setSamples(2);
  assert.equal(disposals, 1);
  frame();
  assert.equal(frames, 9);
  reflection.target.dispose();
});
