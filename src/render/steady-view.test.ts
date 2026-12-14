import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { reliefAt } from '../../sim/world/relief.ts';
import { SteadyView } from './steady-view.ts';

function pose(camera: THREE.PerspectiveCamera, x: number, z: number): void {
  camera.position.set(x, 2, z);
  camera.updateMatrixWorld();
}

function uniform(view: SteadyView, name: string): THREE.Matrix4 {
  const quad: unknown = Reflect.get(view, 'quad');
  assert.ok(quad instanceof Object && 'material' in quad && quad.material instanceof THREE.ShaderMaterial);
  const value: unknown = quad.material.uniforms[name]?.value;
  assert.ok(value instanceof THREE.Matrix4);
  return value;
}

function seen(camera: THREE.PerspectiveCamera, x: number, y: number, z: number): THREE.Vector4 {
  const rise = reliefAt(x, z) - reliefAt(camera.position.x, camera.position.z);
  return new THREE.Vector4(x, y + rise, z, 1).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
}

const close = (a: THREE.Vector4, b: THREE.Vector4): void => {
  assert.ok(Math.abs(a.x / a.w - b.x / b.w) < 1e-4 && Math.abs(a.y / a.w - b.y / b.w) < 1e-4);
};

test('a still point on a hillside is found where it was last frame', () => {
  const camera = new THREE.PerspectiveCamera(60, 2, 0.3, 1600), view = new SteadyView(camera, new THREE.DepthTexture(4, 4));
  pose(camera, 1100, 60);
  view.track();
  const before = seen(camera, 1104, 3, -60);
  pose(camera, 1100.3, 59.2);
  assert.equal(view.track(), true);
  close(seen(camera, 1104, 3, -60).applyMatrix4(uniform(view, 'uPastFromClip')), before);
  view.dispose();
});

test('a point on the moving car follows the car', () => {
  const camera = new THREE.PerspectiveCamera(60, 2, 0.3, 1600), view = new SteadyView(camera, new THREE.DepthTexture(4, 4));
  const car = new THREE.Matrix4().makeTranslation(1100, 0, 50), corner = new THREE.Vector3(0.8, 1, 1.5);
  view.vehicle = car;
  const clip = (): THREE.Vector4 => {
    const spot = corner.clone().applyMatrix4(car);
    spot.y += reliefAt(car.elements[12] ?? 0, car.elements[14] ?? 0) - reliefAt(camera.position.x, camera.position.z);
    return new THREE.Vector4(spot.x, spot.y, spot.z, 1).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
  };
  pose(camera, 1100, 60);
  view.track();
  const before = clip();
  car.makeTranslation(1100, 0, 49.1);
  pose(camera, 1100, 59.3);
  view.track();
  close(clip().applyMatrix4(uniform(view, 'uPastVehicleFromClip')), before);
  view.dispose();
});

test('camera cuts, resets and resizes start from a fresh frame', () => {
  const camera = new THREE.PerspectiveCamera(60, 2, 0.3, 1600), view = new SteadyView(camera, new THREE.DepthTexture(4, 4));
  pose(camera, 0, 0);
  assert.equal(view.track(), false);
  assert.equal(view.track(), true);
  pose(camera, 400, 0);
  assert.equal(view.track(), false);
  view.reset();
  assert.equal(view.track(), false);
  view.setSize(64, 32);
  assert.equal(view.track(), false);
  view.dispose();
});
