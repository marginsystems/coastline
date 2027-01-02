import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { FULL_QUALITY } from './quality.ts';
import { PlanarReflection, REFLECTION } from './reflection.ts';
import { MultisampledScenePass } from './stage.ts';

test('puddles retain the full camera resolution, HDR and sample count across resizes', () => {
  const view = new MultisampledScenePass(new THREE.Scene(), new THREE.PerspectiveCamera(), FULL_QUALITY.msaaSamples);
  const mirror = new PlanarReflection(FULL_QUALITY.msaaSamples);
  const { target } = mirror;
  for (const [width, height, samples] of [[1920, 1080, 4], [1741, 1190, 2], [805, 545, 0], [1, 1, 4]] as const) {
    view.setSize(width, height);
    view.setSamples(samples);
    mirror.setSize(width * FULL_QUALITY.reflectionScale, height * FULL_QUALITY.reflectionScale);
    mirror.setSamples(samples);
    assert.equal(target.width, view.target.width);
    assert.equal(target.height, view.target.height);
    assert.equal(target.samples, view.target.samples);
    assert.equal(target.texture.type, THREE.HalfFloatType);
    assert.equal(target.texture.generateMipmaps, true);
    assert.equal(target.texture.minFilter, THREE.LinearMipmapLinearFilter);
    assert.equal(target.texture.anisotropy, 16);
  }
  target.dispose();
  view.dispose();
});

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

test('dry streets skip planar draws and re-wet streets refresh before sampling', () => {
  const reflection = new PlanarReflection();
  const camera = new THREE.PerspectiveCamera();
  camera.position.y = 2;
  camera.updateMatrixWorld();
  const scene = new THREE.Scene();
  let frames = 0;
  const renderer = {
    getRenderTarget: () => null,
    setRenderTarget() {},
    clear() {},
    render() { frames++; },
  };
  const frame = () => reflection.update(renderer, scene, camera, 1 / 60);
  reflection.setWater(0, 0);
  assert.equal(reflection.needsCapture, false);
  frame();
  assert.equal(frames, 0);
  reflection.setWater(1, 0);
  assert.ok(reflection.needsCapture);
  frame();
  assert.equal(reflection.strength.value, 1);
  frame();
  assert.equal(frames, 2);
  reflection.setWater(0, 0.5);
  frame();
  assert.equal(frames, 2);
  reflection.setWater(0, 0);
  assert.equal(reflection.strength.value, 0);
  reflection.setWater(0.05, 0);
  assert.ok(reflection.needsCapture);
  frame();
  assert.equal(frames, 3);
  assert.ok(reflection.strength.value > 0 && reflection.strength.value < 1);
  reflection.target.dispose();
});

test('under load rain reuses only one projected frame and refreshes on camera changes', () => {
  const reflection = new PlanarReflection();
  const camera = new THREE.PerspectiveCamera(60, 1.5, .3, 1600);
  camera.position.y = 2;
  const scene = new THREE.Scene();
  let frames = 0;
  const renderer = {
    getRenderTarget: () => null,
    setRenderTarget() {},
    clear() {},
    render() { frames++; },
  };
  const draw = (delta = 1 / 25) => {
    camera.updateMatrixWorld();
    reflection.update(renderer, scene, camera, delta, 3);
  };
  reflection.setWater(1, 0);
  draw();
  const projection = reflection.textureMatrix.clone();
  camera.position.z += .8;
  draw();
  assert.equal(frames, 1);
  assert.ok(projection.equals(reflection.textureMatrix));
  draw();
  assert.equal(frames, 2);
  camera.position.x += 2;
  draw();
  camera.rotation.y += .03;
  draw();
  camera.fov += 5;
  camera.updateProjectionMatrix();
  draw();
  draw(.2);
  assert.equal(frames, 6);
  reflection.target.dispose();
});

test('dry planar reflection shrinks to 1x1 after grace period while keeping desiredSize and restores immediately when wet', () => {
  const reflection = new PlanarReflection(4);
  reflection.setSize(1280, 720);
  assert.deepEqual(reflection.desiredSize, { width: 1280, height: 720, samples: 4 });
  assert.deepEqual([reflection.target.width, reflection.target.height], [1280, 720]);

  const camera = new THREE.PerspectiveCamera();
  camera.position.y = 2;
  camera.updateMatrixWorld();
  const scene = new THREE.Scene();
  const renderer = {
    getRenderTarget: () => null,
    setRenderTarget() {},
    clear() {},
    render() {},
  };

  reflection.setWater(0, 0);
  reflection.update(renderer, scene, camera, REFLECTION.keepWarmSeconds * 0.4);
  assert.deepEqual([reflection.target.width, reflection.target.height], [1280, 720]);

  reflection.setSize(1440, 810);
  reflection.update(renderer, scene, camera, REFLECTION.keepWarmSeconds * 0.4);
  assert.deepEqual([reflection.target.width, reflection.target.height], [1280, 720]);
  assert.deepEqual(reflection.desiredSize, { width: 1440, height: 810, samples: 4 });

  reflection.update(renderer, scene, camera, REFLECTION.keepWarmSeconds * 0.3);
  assert.deepEqual([reflection.target.width, reflection.target.height], [1, 1]);
  assert.deepEqual(reflection.desiredSize, { width: 1440, height: 810, samples: 4 });

  reflection.setSize(1600, 900);
  reflection.setSamples(2);
  assert.deepEqual([reflection.target.width, reflection.target.height], [1, 1]);
  assert.deepEqual(reflection.desiredSize, { width: 1600, height: 900, samples: 2 });

  reflection.setWater(1, 0);
  assert.deepEqual([reflection.target.width, reflection.target.height, reflection.target.samples], [1600, 900, 2]);
  reflection.target.dispose();
});
