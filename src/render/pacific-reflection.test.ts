import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { reliefAt } from '../../sim/world/relief.ts';
import { PACIFIC, PACIFIC_LAYER, PacificReflection } from './pacific-reflection.ts';
import { REFLECTED_LAYER, UNREFLECTED_LAYER } from './reflection.ts';
import { BELOW_GROUND } from './relief.ts';

const SEA = -0.32;
const SIZE = { width: 1920, height: 1080, samples: 4 } as const;
const SHORE = Array.from({ length: 101 }, (_, i) => ({ x: (i - 50) * 6, z: 600 }));

function setup() {
  const scene = new THREE.Scene();
  const pacific = new PacificReflection();
  pacific.setCoast(SEA, SHORE);
  const camera = new THREE.PerspectiveCamera(61, 16 / 9, 0.3, 1600);
  const previous = new THREE.WebGLRenderTarget();
  const captures: THREE.PerspectiveCamera[] = [];
  const changes: unknown[][] = [];
  const renderer = {
    getRenderTarget: () => previous,
    getActiveCubeFace: () => 3,
    getActiveMipmapLevel: () => 2,
    setRenderTarget(...args: unknown[]) { changes.push(args); },
    clear() {},
    render(world: THREE.Scene, view: THREE.Camera) {
      assert.equal(world, scene);
      assert.ok(view instanceof THREE.PerspectiveCamera);
      captures.push(view);
    },
  };
  const update = (size: { width: number; height: number; samples: number } = SIZE, dt = 1 / 60) => {
    camera.updateMatrixWorld();
    pacific.update(renderer, scene, camera, size, dt);
  };
  camera.position.set(7, 1.4, 580);
  camera.lookAt(0, SEA, 620);
  return { pacific, camera, renderer, captures, changes, previous, update };
}

test('the sea reflects a rolled, asymmetric frustum and clips the submerged side of a pier', () => {
  const { pacific, camera, update, captures, changes, previous } = setup();
  camera.setViewOffset(2048, 1080, 100, 0, 1920, 1080);
  camera.rotateZ(0.32);
  update();
  const mirror = captures[0];
  assert.ok(mirror);
  assert.equal(mirror.userData[BELOW_GROUND], undefined);
  assert.ok(mirror.layers.isEnabled(PACIFIC_LAYER) && mirror.layers.isEnabled(REFLECTED_LAYER));
  assert.equal(mirror.layers.isEnabled(UNREFLECTED_LAYER), false);
  assert.deepEqual(mirror.position.toArray(), [7, 2 * SEA - 1.4, 580]);
  for (const x of [-12, 1, 8]) {
    const projected = new THREE.Vector3(x, SEA, 626).project(camera);
    const uv = new THREE.Vector3(x, 0, 626).applyMatrix4(pacific.uniforms.uPacificMatrix.value);
    assert.ok(Math.abs(uv.x - (1 - projected.x) / 2) < 1e-6);
    assert.ok(Math.abs(uv.y - (1 + projected.y) / 2) < 1e-6);
    const above = new THREE.Vector3(x, SEA + 0.1, 626).project(mirror);
    const below = new THREE.Vector3(x, SEA - 0.1, 626).project(mirror);
    assert.ok(above.z > -1 && above.z < 1 && below.z < -1);
    assert.ok(above.unproject(mirror).distanceTo(new THREE.Vector3(x, SEA + 0.1, 626)) < 1e-5);
  }
  assert.deepEqual(changes, [[pacific.target], [previous, 3, 2]]);
});

test('dry inland, back-facing and submerged cameras cannot leak the previous capture', () => {
  const { pacific, camera, update, captures } = setup();
  camera.position.y = -0.05;
  update();
  assert.equal(pacific.uniforms.uPacificStrength.value, 1);
  assert.equal(pacific.uniforms.tPacific.value, pacific.target.texture);
  camera.position.y = SEA;
  update();
  assert.equal(pacific.uniforms.tPacific.value, null);
  assert.equal(pacific.uniforms.uPacificStrength.value, 0);
  camera.position.set(0, 2, 580);
  camera.lookAt(0, 0, 544);
  update();
  camera.position.z = 134;
  camera.lookAt(0, 0, 640);
  update();
  assert.equal(captures.length, 1);
  camera.position.set(0, 1.4, 610);
  camera.lookAt(0, 0, 697);
  update();
  assert.equal(captures.length, 2);
  pacific.dispose();
  update();
  assert.equal(captures.length, 2);
  assert.equal(pacific.uniforms.tPacific.value, null);
});

test('the entire reflected horizon fades as the camera leaves the water', () => {
  const { pacific, camera, update, captures } = setup();
  const strengths: number[] = [];
  for (const distance of [PACIFIC.fade - 1, (PACIFIC.fade + PACIFIC.reach) / 2, PACIFIC.reach + 1]) {
    camera.position.set(0, 1, 600 - PACIFIC.wash - distance);
    camera.lookAt(0, SEA, 605);
    update();
    strengths.push(pacific.uniforms.uPacificStrength.value);
  }
  assert.equal(captures.length, 2);
  assert.equal(strengths[0], 1);
  assert.ok(Math.abs((strengths[1] ?? 0) - 0.5) < 0.01);
  assert.equal(strengths[2], 0);
});

test('a closer stretch of beach outside the camera cannot brighten the visible horizon', () => {
  const { pacific, camera, update } = setup();
  camera.position.set(0, 1, 400);
  camera.fov = 10;
  camera.updateProjectionMatrix();
  const z = camera.position.z + PACIFIC.wash + (PACIFIC.fade + PACIFIC.reach) / 2;
  camera.lookAt(0, SEA, z);
  const distant = [-2, -1, 0, 1].map(i => ({ x: i * PACIFIC.strip, z }));
  pacific.setCoast(SEA, distant);
  update();
  const expected = pacific.uniforms.uPacificStrength.value;
  assert.ok(expected > 0 && expected < 1);
  const nearby = [-4, -3].map(i => ({ x: i * PACIFIC.strip, z: camera.position.z }));
  pacific.setCoast(SEA, [...nearby, ...distant]);
  update();
  assert.equal(pacific.uniforms.uPacificStrength.value, expected);
});

test('the apparent waterline accounts for the positive elevation of an inland observer', () => {
  const { pacific, camera, update, captures } = setup();
  const eye = camera.position.set(-700, 3, 400);
  const lift = reliefAt(eye.x, eye.z);
  assert.ok(lift > 0);
  camera.lookAt(-700, SEA - lift, 620);
  pacific.setCoast(SEA, SHORE.map(({ x, z }) => ({ x: x - 700, z })));
  update();
  const mirror = captures[0];
  assert.ok(mirror);
  assert.equal(mirror.position.y, 2 * (SEA - lift) - eye.y);
  const uv = new THREE.Vector3(-700, 0, 620).applyMatrix4(pacific.uniforms.uPacificMatrix.value);
  assert.ok(Math.abs(uv.y - 0.5) < 1e-6);
});

test('sea colour and multisampling follow the active HDR target, including a change while the sea is hidden', () => {
  const { pacific, update, camera } = setup();
  update();
  const { target } = pacific;
  assert.equal(target.texture.type, THREE.HalfFloatType);
  assert.equal(target.texture.generateMipmaps, true);
  assert.equal(target.texture.anisotropy, 16);
  assert.equal(target.resolveDepthBuffer, false);
  assert.deepEqual([target.width, target.height, target.samples], [1920, 1080, 4]);
  camera.position.z = 500 - PACIFIC.reach;
  const resized = { width: 1440, height: 810, samples: 2 };
  update(resized);
  assert.deepEqual([target.width, target.height], [1, 1]);
  assert.equal(pacific.uniforms.tPacific.value, null);
  camera.position.z = 580;
  update(resized);
  assert.deepEqual([target.width, target.height, target.samples], [1440, 810, 2]);
});

test('a glance inland keeps the mirror warm, sustained travel releases it until water reappears', () => {
  const { pacific, update, camera, captures } = setup();
  update();
  const { target } = pacific;
  let releases = 0;
  target.addEventListener('dispose', () => { releases++; });
  camera.lookAt(0, 0, 450);
  update(SIZE, PACIFIC.keepWarmSeconds * 0.8);
  assert.equal(releases, 0);
  assert.equal(pacific.uniforms.uPacificStrength.value, 0);
  camera.lookAt(0, SEA, 630);
  update();
  camera.position.z = 100;
  update(SIZE, PACIFIC.keepWarmSeconds * 0.8);
  assert.equal(releases, 0);
  update(SIZE, PACIFIC.keepWarmSeconds * 0.3);
  update(SIZE, PACIFIC.keepWarmSeconds);
  assert.equal(releases, 1);
  assert.equal(pacific.uniforms.tPacific.value, null);
  camera.position.z = 580;
  update();
  assert.equal(captures.length, 3);
  assert.deepEqual([target.width, target.height, target.samples], [1920, 1080, 4]);
});

test('a failed capture restores the active cube face and invalidates the sea sampler', () => {
  const { pacific, renderer, changes, previous, update } = setup();
  update();
  renderer.render = () => { throw new Error('capture failed'); };
  assert.throws(() => update(), /capture failed/);
  assert.deepEqual(changes.at(-1), [previous, 3, 2]);
  assert.equal(pacific.uniforms.tPacific.value, null);
  assert.equal(pacific.uniforms.uPacificStrength.value, 0);
});
