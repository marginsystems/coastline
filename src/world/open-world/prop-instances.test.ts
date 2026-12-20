import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { DT } from '../../../sim/clock.ts';
import { knockLoose } from '../../../sim/world/loose-props.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld, stepBreakableProps } from '../../../sim/world/world.ts';
import { loosePoseMatrix } from './loose-prop-pose.ts';
import { instanceViews } from './instance-views.ts';
import { NEAR, nearbyProps } from './prop-instances.ts';

test('both halves of a meter retain the collider transform across culling and a second hit', () => {
  const world = buildWorld(MALIBU);
  const meter = world.scenery.sidewalk.street.meters.find((p) => Math.hypot(p.x + 6.54, p.z - 165) < 0.01);
  assert.ok(meter);
  const { prop, x, z } = meter;
  const view = nearbyProps(world, [meter]);
  const meshes = ['face', 'body'].map((name) => view.batch(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), name));
  const camera = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.01, 80);
  const scene = new THREE.Scene();
  scene.add(view.group);
  camera.layers.enableAll();
  const views = instanceViews(scene, [view.group]);
  function verify() {
    const expected = loosePoseMatrix(prop, world.looseMotions.get(prop), new THREE.Matrix4());
    view.update(x, z);
    for (const offset of [100, 0]) {
      camera.position.set(expected.elements[12] + offset, expected.elements[13], expected.elements[14] + 8);
      camera.updateMatrixWorld();
      Reflect.apply(scene.onBeforeRender, scene, [{ shadowMap: { enabled: false } }, scene, camera]);
      assert.ok(meshes.every(mesh => mesh.count === (offset ? 0 : 1)));
      Reflect.apply(scene.onAfterRender, scene, []);
    }
    for (const mesh of meshes) {
      assert.equal(mesh.count, 1);
      const actual = new THREE.Matrix4();
      mesh.getMatrixAt(0, actual);
      actual.elements.forEach((v, i) => assert.ok(Math.abs(v - (expected.elements[i] ?? NaN)) < 0.00002));
    }
  }
  verify();
  world.looseMotions.set(prop, knockLoose(prop, -3, 0, 1, 0, 3));
  for (let tick = 0; tick < 150; tick++) {
    stepBreakableProps(world, DT);
    verify();
  }
  view.update(x + 450, z);
  assert.ok(meshes.every((mesh) => mesh.count === 0));
  verify();
  world.looseMotions.set(prop, knockLoose(prop, 4, 0, -1, 0, 4, world.looseMotions.get(prop)));
  for (let tick = 0; tick < 60; tick++) stepBreakableProps(world, DT);
  verify();
  views.dispose();
});

test('a stationary viewer sees moving hardware enter and leave the batch', () => {
  const world = buildWorld(MALIBU);
  const meter = world.scenery.sidewalk.street.meters[0];
  assert.ok(meter);
  const view = nearbyProps(world, [meter]);
  const body = view.batch(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 'meter');
  const { x, z, prop } = meter;
  const viewer = x + NEAR.draw + 4;
  view.update(viewer, z);
  assert.equal(body.count, 0);
  const m = knockLoose(prop, 9, 0, -1, 0, 9);
  world.looseMotions.set(prop, m);
  m.x += 10;
  view.update(viewer, z);
  assert.equal(body.count, 1);
  m.x -= 10;
  view.update(viewer, z);
  assert.equal(body.count, 0);
});
