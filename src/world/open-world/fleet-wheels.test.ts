import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { buildWheelRigFromPieces } from './fleet-wheels.ts';

test('fleet wheels steer inside the bend, roll independently and undo reverse travel', () => {
  const material = new THREE.MeshBasicMaterial();
  const sources = [-1, 1].flatMap(x => [-1.4, 1.4].map(z => ({
    geometry: new THREE.BoxGeometry(0.18, 0.6, 0.6).translate(x, 0.3, z), material, front: z > 0,
  })));
  const rig = buildWheelRigFromPieces(sources, 1, new THREE.Group(), false);
  function render(t: number, x: number, z: number) {
    const dt = rig.begin(t);
    rig.updateCar(0, 'car', x, 0, z, 0, 0, 5, dt, t, undefined, 0, 0.4);
    rig.finish(1);
    return rig.wheels.map(w => {
      const matrix = new THREE.Matrix4();
      w.mesh.getMatrixAt(0, matrix);
      return new THREE.Euler().setFromRotationMatrix(matrix, 'YXZ');
    });
  }
  const first = render(0, 0, 0);
  const forward = render(0.05, 0, 0.25);
  const [outerRear, outerFront, innerRear, innerFront] = forward;
  assert.ok(outerRear && outerFront && innerRear && innerFront);
  assert.ok(innerFront.y > 0.4 && outerFront.y < 0.4 && outerFront.y > 0);
  assert.equal(innerRear.y, 0);
  assert.ok(outerRear.x > innerRear.x && innerRear.x > 0);
  assert.deepEqual(render(0.1, 0.1, 0.25), forward);
  assert.deepEqual(render(0.15, 0.1, 0), first);
});
