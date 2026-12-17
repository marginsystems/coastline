import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createChassis, strikeBodyAt } from '../../sim/chassis.ts';
import { CarDamage } from './car-damage.ts';
import { articulateBody, isChassisArticulated, panelMotion, splitBody } from './crash-body.ts';

test('detached bodywork stays on the road and the windshield disappears on just the ejected car', () => {
  const body = new THREE.Matrix4().makeTranslation(1, 0, 10);
  const f = createChassis('coupe'), move = panelMotion();
  f.crush.tail = 1;
  f.debris.tail = { x: 1, y: 0.2, z: 7, vx: 0, vz: 1, age: 0, yaw: 0.2 };
  const atRelease = move(body, 'tail', f).clone();
  body.makeTranslation(4, 0, 12);
  assert.ok(move(body, 'tail', f).equals(atRelease));
  assert.ok(move(body, 'nose', f).equals(body));
  f.glass = true;
  assert.equal(move(body, 'windshield', f).determinant(), 0);
  assert.equal(move(body, 'windshield', createChassis('sedan')).determinant(), 1);
});

test('newly split panel sets preserve the entire face count and swapping the active car restores its own dents', () => {
  const g = new THREE.BoxGeometry(1.85, 0.72, 4.45, 10, 5, 24).translate(0, 0.48, 0);
  const split = splitBody(g, false, 2.27);
  assert.ok(split.some((s) => s.tag === 'tail'));
  assert.equal(split.reduce((n, part) => n + (part.geometry.index?.count ?? 0), 0), g.index?.count);
  const mesh = new THREE.Mesh(g);
  const visual = new CarDamage(mesh), front = createChassis('coupe'), rear = createChassis('coupe');
  const array = g.getAttribute('position').array;
  const clean = array.slice();
  strikeBodyAt(front, 0, 0.55, 2.27, 38);
  visual.bind(front);
  const bent = array.slice();
  assert.notDeepEqual(clean, bent);
  visual.bind(rear);
  assert.deepEqual(clean, array);
  visual.bind(front);
  assert.deepEqual(bent, array);
});

test('binding after a full history rollover replays the retained strikes exactly once', () => {
  const g = new THREE.BoxGeometry(1.85, 0.72, 4.45, 10, 5, 24).translate(0, 0.48, 0);
  const pristine = g.clone(), frame = createChassis('coupe');
  const current = new CarDamage(new THREE.Mesh(g));
  strikeBodyAt(frame, 0, 0.55, 2.27, 38);
  current.bind(frame);
  for (let i = 0; i < 20; i++) strikeBodyAt(frame, (i % 5 - 2) * 0.25, 0.65, -2.23, 18);
  current.bind(frame);
  new CarDamage(new THREE.Mesh(pristine)).bind(frame);
  assert.deepEqual(g.getAttribute('position').array, pristine.getAttribute('position').array);
  current.bind(frame);
  assert.deepEqual(g.getAttribute('position').array, pristine.getAttribute('position').array);
});

test('articulateBody renders the intact mesh while undamaged and switches to split panels on damage', () => {
  const body = new THREE.Group();
  const g = new THREE.BoxGeometry(1.85, 0.72, 4.45, 10, 5, 24).translate(0, 0.48, 0);
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name: 'Paint' }));
  body.add(mesh);
  const update = articulateBody(body);
  const intact = body.getObjectByName('IntactBody');
  const split = body.getObjectByName('SplitBody');
  assert.ok(intact && split);
  const frame = createChassis('coupe');
  assert.equal(isChassisArticulated(frame), false);
  update(frame);
  assert.equal(intact.visible, true);
  assert.equal(split.visible, false);
  frame.crush.nose = 0.6;
  assert.equal(isChassisArticulated(frame), true);
  update(frame);
  assert.equal(intact.visible, false);
  assert.equal(split.visible, true);
});

test('a trim piece that sits wholly inside one panel moves with that panel and returns when the car is whole', () => {
  const body = new THREE.Group();
  const bumper = new THREE.BoxGeometry(1.85, 0.72, 4.45, 10, 5, 24).translate(0, 0.48, 0);
  body.add(new THREE.Mesh(bumper, new THREE.MeshStandardMaterial({ name: 'Paint' })));
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.2, 0.02).translate(0, 0.4, 2.2), new THREE.MeshStandardMaterial({ name: 'Plate' }));
  body.add(plate);
  const update = articulateBody(body), motion = panelMotion(), identity = new THREE.Matrix4();
  const frame = createChassis('coupe');
  update(frame);
  assert.ok(plate.matrix.equals(identity));
  frame.crush.nose = 0.6;
  update(frame);
  assert.ok(plate.visible);
  assert.ok(plate.matrix.equals(motion(identity, 'nose', frame)));
  assert.ok(!plate.matrix.equals(identity));
  update(createChassis('coupe'));
  assert.ok(plate.matrix.equals(identity));
});

test('front nose damage hinges the hood upward to expose the engine bay and detaches it on release', () => {
  const g = new THREE.BoxGeometry(1.85, 0.72, 4.45, 10, 5, 24).translate(0, 0.48, 0);
  const split = splitBody(g, false, 2.27);
  assert.ok(split.some((s) => s.tag === 'hood'));
  const move = panelMotion();
  const body = new THREE.Matrix4();
  const f = createChassis('coupe');
  assert.ok(move(body, 'hood', f).equals(body));
  f.crush.nose = 0.55;
  assert.ok(!move(body, 'hood', f).equals(body));
  f.debris.nose = { x: 0, y: 0.2, z: 3, vx: 0, vz: 2, age: 0, yaw: 0 };
  assert.equal(move(body, 'hood', f).determinant(), 0);
  f.debris.hood = { x: 2, y: 2.1, z: 6, vx: 1, vy: 3, vz: -2, pitch: -0.9, yaw: 0.4, roll: 0.3, vPitch: -5, vYaw: 1.8, vRoll: 2, groundY: 0, age: 0.1 };
  const flying = move(body, 'hood', f).clone();
  assert.ok(Math.abs(flying.determinant() - 1) < 1e-4);
  const movedBody = new THREE.Matrix4().makeTranslation(15, 0, 25);
  assert.ok(move(movedBody, 'hood', f).equals(flying));
});
