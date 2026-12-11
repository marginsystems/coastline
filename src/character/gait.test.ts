import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createFootPlanter } from './foot-plant.ts';
import { inContactWindow, measureClipGait, swingProgress } from './gait.ts';
import { twoBoneIK } from './ik.ts';

function buildTestLegRig(): { readonly root: THREE.Group; readonly model: THREE.Group } {
  const root = new THREE.Group();
  const model = new THREE.Group();
  root.add(model);

  for (const side of ['L', 'R'] as const) {
    const sign = side === 'L' ? 0.12 : -0.12;
    const thigh = new THREE.Bone();
    thigh.name = `DEF-thigh.${side}`;
    thigh.position.set(sign, 0.92, 0);
    const shin = new THREE.Bone();
    shin.name = `DEF-shin.${side}`;
    shin.position.set(0, -0.42, 0);
    const foot = new THREE.Bone();
    foot.name = `DEF-foot.${side}`;
    foot.position.set(0, -0.41, 0);
    const toe = new THREE.Bone();
    toe.name = `DEF-toe.${side}`;
    toe.position.set(0, -0.05, 0.12);
    thigh.add(shin);
    shin.add(foot);
    foot.add(toe);
    model.add(thigh);
  }
  root.updateMatrixWorld(true);
  return { root, model };
}

test('gait measurement refuses a clip whose planted feet never travel instead of guessing a stride', () => {
  const { model } = buildTestLegRig();
  assert.throws(() => measureClipGait(model, new THREE.AnimationClip('Stand_Still', 1, [])), /do not travel/);
});

test('gait contact windows and swing progress cover full stride cycle cleanly', () => {
  const win = { down: 0.1, up: 0.55, travel: 0.7 };
  assert.equal(inContactWindow(0.25, win), true);
  assert.equal(inContactWindow(0.75, win), false);
  const swingMid = swingProgress(0.825, win);
  assert.ok(swingMid > 0.4 && swingMid < 0.6);
});

test('twoBoneIK reaches target and FootPlanter prevents feet from sinking into uneven curbs', () => {
  const { root, model } = buildTestLegRig();
  const thigh = model.getObjectByName('DEF-thigh.L');
  const shin = model.getObjectByName('DEF-shin.L');
  const foot = model.getObjectByName('DEF-foot.L');
  assert.ok(thigh instanceof THREE.Bone && shin instanceof THREE.Bone && foot instanceof THREE.Bone);

  const goal = new THREE.Vector3(0.12, 0.24, 0.22);
  twoBoneIK({ upper: thigh, lower: shin, end: foot }, goal, new THREE.Vector3(0.12, 0.5, 0.6), 1);
  const reached = foot.getWorldPosition(new THREE.Vector3());
  assert.ok(reached.distanceTo(goal) < 0.02, `expected IK reach within 2cm, got ${reached.distanceTo(goal)}`);

  const planter = createFootPlanter(model);
  root.updateMatrixWorld(true);
  planter.capture();
  for (let i = 0; i < 30; i++) {
    planter.capture();
    planter.update(1 / 60, {
      active: true,
      idle: false,
      gaitDriven: false,
      gaitContact: { L: true, R: true },
      gaitSwing: { L: -1, R: -1 },
      groundY: 0,
      forward: { x: 0, y: 0, z: 1 },
      ground: (x) => (x > 0 ? 0.13 : 0),
    });
  }
  const footL = foot.getWorldPosition(new THREE.Vector3());
  assert.ok(footL.y >= 0.13 + planter.restLift - 0.03, `expected left foot lifted onto +0.13m curb, got y=${footL.y}`);
});

test('idle feet hold their position and orientation through the animated pose and release for the first step', () => {
  const { root, model } = buildTestLegRig();
  const foot = model.getObjectByName('DEF-foot.L');
  const thigh = model.getObjectByName('DEF-thigh.L');
  const shin = model.getObjectByName('DEF-shin.L');
  assert.ok(foot instanceof THREE.Bone && thigh instanceof THREE.Bone && shin instanceof THREE.Bone);

  const planter = createFootPlanter(model);
  const idle = {
    active: true, idle: true, gaitDriven: false,
    gaitContact: { L: true, R: true }, gaitSwing: { L: -1, R: -1 },
    groundY: 0, forward: { x: 0, y: 0, z: 1 }, ground: null,
  };
  const centre = new THREE.Vector3();
  const orientation = new THREE.Quaternion();
  for (let frame = 0; frame < 90; frame++) {
    thigh.rotation.x = frame === 0 ? 0 : Math.sin(frame * 0.25) * 0.09;
    shin.rotation.x = 0.1;
    foot.rotation.z = frame === 0 ? 0 : Math.sin(frame * 0.17) * 0.3;
    root.updateMatrixWorld(true);
    planter.capture();
    planter.update(1 / 60, idle);
    if (frame === 59) {
      foot.getWorldPosition(centre);
      foot.getWorldQuaternion(orientation);
    } else if (frame > 59) {
      assert.ok(foot.getWorldPosition(new THREE.Vector3()).distanceTo(centre) < 0.002);
      assert.ok(foot.getWorldQuaternion(new THREE.Quaternion()).angleTo(orientation) < 0.002);
    }
  }
  planter.capture();
  planter.update(1 / 60, { ...idle, idle: false, gaitDriven: true, gaitContact: { L: false, R: true }, gaitSwing: { L: 0.5, R: -1 } });
  assert.ok(foot.getWorldPosition(new THREE.Vector3()).y > centre.y + 0.03);

  const animated = new THREE.Quaternion();
  const resolved = new THREE.Quaternion();
  for (let frame = 0; frame < 44; frame++) {
    thigh.rotation.set(0.12, 0, 0);
    shin.rotation.set(0.1, 0, 0);
    foot.rotation.set(0, 0, 0.5 + Math.sin(frame * 0.31) * 0.12);
    root.updateMatrixWorld(true);
    foot.getWorldQuaternion(animated);
    planter.capture();
    planter.update(1 / 60, { ...idle, idle: false, gaitDriven: true, gaitContact: { L: false, R: true }, gaitSwing: { L: 0.5, R: -1 } });
    if (frame >= 23) assert.ok(foot.getWorldQuaternion(resolved).angleTo(animated) < 0.002);
  }
});
