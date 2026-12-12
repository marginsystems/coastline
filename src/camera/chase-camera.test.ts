import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createCar } from '../../sim/car.ts';
import { createWorld } from '../../sim/world.ts';
import { ChaseCamera, CHASE } from './chase-camera.ts';

test('the hood camera shakes in place at its rendered mount on impact', () => {
  const car = createCar(createWorld().malibu.loopTrack);
  const camera = new THREE.PerspectiveCamera();
  const chase = new ChaseCamera();
  chase.setMode('chase', car);
  assert.equal(chase.cycleView(), 'hood');

  const mount = new THREE.Vector3(12.65, 2.12, -2.66);
  const update = () => chase.update(camera, car, 12, -3, 0.6, 1 / 60, 1, mount);
  update();
  assert.ok(camera.position.distanceTo(mount) < 0.001);
  const steady = camera.quaternion.clone();

  chase.shake(1);
  for (let step = 0; step < 6; step++) {
    update();
    assert.ok(camera.position.distanceTo(mount) < 0.001);
  }
  assert.ok(camera.quaternion.angleTo(steady) > 0.005);

  chase.lookBack(true);
  const rearMount = new THREE.Vector3(10.7, 2.25, -4.94);
  const settle = (target: THREE.Vector3) => {
    for (let step = 0; step < 60; step++) chase.update(camera, car, 12, -3, 0.6, 1 / 60, 1, target);
  };
  chase.update(camera, car, 12, -3, 0.6, 1 / 60, 1, rearMount);
  assert.ok(camera.position.distanceTo(rearMount) < 0.001);
  settle(rearMount);
  assert.ok(camera.position.distanceTo(rearMount) < 0.001);
  const direction = camera.getWorldDirection(new THREE.Vector3());
  assert.ok(direction.dot(new THREE.Vector3(-Math.sin(0.6), 0, -Math.cos(0.6))) > 0.99);

  chase.lookBack(false);
  settle(mount);
  assert.ok(camera.position.distanceTo(mount) < 0.001);
});

test('setShakeScale(0) suppresses high-speed rumble in both chase and hood views', () => {
  const car = createCar(createWorld().malibu.loopTrack);
  car.speed = CHASE.speedShakeTopSpeed;
  const camera = new THREE.PerspectiveCamera();
  const chase = new ChaseCamera();
  chase.setMode('chase', car);
  chase.setShakeScale(0);
  const mount = new THREE.Vector3(12.65, 2.12, -2.66);
  chase.cycleView();

  chase.update(camera, car, 12, -3, 0, 1 / 60, 1, mount);
  const steadyQuat = camera.quaternion.clone();
  for (let step = 0; step < 12; step++) {
    chase.update(camera, car, 12, -3, 0, 1 / 60, 1, mount);
    assert.ok(camera.quaternion.angleTo(steadyQuat) < 1e-6, 'hood view must not rumble when camera shake is off');
  }

  chase.setShakeScale(1);
  let maxHoodAngle = 0;
  for (let step = 0; step < 12; step++) {
    chase.update(camera, car, 12, -3, 0, 1 / 60, 1, mount);
    maxHoodAngle = Math.max(maxHoodAngle, camera.quaternion.angleTo(steadyQuat));
  }
  assert.ok(maxHoodAngle > 1e-4, 'hood view should rumble at top speed when camera shake is enabled');

  chase.cycleView();
  chase.cycleView();
  chase.setShakeScale(0);
  const camOff = new THREE.PerspectiveCamera();
  const camOn = new THREE.PerspectiveCamera();
  const chaseOff = new ChaseCamera();
  const chaseOn = new ChaseCamera();
  chaseOff.setMode('chase', car);
  chaseOn.setMode('chase', car);
  chaseOff.setShakeScale(0);
  chaseOn.setShakeScale(1);
  let maxDelta = 0;
  for (let step = 0; step < 12; step++) {
    chaseOff.update(camOff, car, 12, -3, 0, 1 / 60, 1);
    chaseOn.update(camOn, car, 12, -3, 0, 1 / 60, 1);
    maxDelta = Math.max(maxDelta, camOff.position.distanceTo(camOn.position));
  }
  assert.ok(maxDelta > 0.005, 'chase view top-speed rumble must scale with setShakeScale');
});

test('the opening camera hands control back on movement and never returns on a respawn', () => {
  const car = createCar(createWorld().malibu.loopTrack);
  const control = new ChaseCamera(), intro = new ChaseCamera();
  for (const chase of [control, intro]) chase.setMode('chase', car);
  const a = new THREE.PerspectiveCamera(), b = new THREE.PerspectiveCamera();
  const gap = () => {
    intro.update(a, car, 0, 0, car.yaw, 1 / 60);
    control.update(b, car, 0, 0, car.yaw, 1 / 60);
    return a.position.distanceTo(b.position);
  };
  intro.arrival();
  const first = gap();
  assert.ok(first > 1 && a.position.y > b.position.y);
  car.speed = 4;
  assert.ok(gap() > first * 0.9);
  for (let i = 0; i < 36; i++) gap();
  assert.ok(gap() < 0.001);
  intro.arrival();
  for (const chase of [control, intro]) chase.snapAfterRespawn(car);
  assert.ok(gap() < 0.001);
  car.speed = 0;
  intro.arrival();
  for (const chase of [control, intro]) assert.equal(chase.cycleView(), 'hood');
  assert.ok(gap() < 0.001);
});
