import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { REFLECTED_LAYER, UNREFLECTED_LAYER } from '../render/reflection.ts';
import { createSprintGhostFx, SPRINT_GHOST_FX } from './sprint-ghost-fx.ts';

function countDescendants(root: THREE.Object3D): number {
  let count = 0;
  root.traverse(() => {
    count++;
  });
  return count;
}

test('createSprintGhostFx has zero Light instances, places every descendant on UNREFLECTED_LAYER, and configures holographic materials', () => {
  const fx = createSprintGhostFx();
  const lights: THREE.Object3D[] = [];
  const missingUnreflected: THREE.Object3D[] = [];
  const leakedReflected: THREE.Object3D[] = [];
  let meshCount = 0;
  let lineCount = 0;

  fx.group.traverse((obj) => {
    if (obj instanceof THREE.Light) {
      lights.push(obj);
    }
    if (!obj.layers.isEnabled(UNREFLECTED_LAYER)) {
      missingUnreflected.push(obj);
    }
    if (obj.layers.isEnabled(REFLECTED_LAYER)) {
      leakedReflected.push(obj);
    }
    if (obj instanceof THREE.Mesh) {
      meshCount++;
      const mat = obj.material;
      assert.ok(mat instanceof THREE.Material);
      assert.equal(mat.transparent, true, `${obj.name} material must be transparent`);
      assert.equal(mat.depthWrite, false, `${obj.name} material must disable depthWrite`);
    }
    if (obj instanceof THREE.LineSegments) {
      lineCount++;
      const mat = obj.material;
      assert.ok(mat instanceof THREE.LineBasicMaterial);
      assert.equal(mat.transparent, true);
      assert.equal(mat.depthWrite, false);
      assert.equal(mat.blending, THREE.AdditiveBlending);
    }
  });

  assert.equal(lights.length, 0, 'ghost pace car must not add any Light');
  assert.equal(missingUnreflected.length, 0, 'every ghost object must enable UNREFLECTED_LAYER');
  assert.equal(leakedReflected.length, 0, 'no ghost object should sit on REFLECTED_LAYER');
  assert.ok(meshCount >= 10, 'ghost car should comprise body, cabin, spoiler, wheels, and glow strips');
  assert.ok(lineCount >= 2, 'ghost car should include wireframe outline LineSegments');

  const tailBar = fx.group.getObjectByName('SprintGhostTailBarL');
  assert.ok(tailBar instanceof THREE.Mesh);
  assert.ok(tailBar.material instanceof THREE.MeshBasicMaterial);
  assert.equal(tailBar.material.blending, THREE.AdditiveBlending);
  assert.equal(tailBar.material.color.getHex(), SPRINT_GHOST_FX.tailHex);

  const body = fx.group.getObjectByName('SprintGhostBody');
  assert.ok(body instanceof THREE.Mesh);
  const bodyBox = new THREE.Box3().setFromObject(body);
  const bodySize = new THREE.Vector3();
  bodyBox.getSize(bodySize);
  assert.ok(Math.abs(bodySize.x - SPRINT_GHOST_FX.bodyWidth) < 0.05);
  assert.ok(Math.abs(bodySize.y - SPRINT_GHOST_FX.bodyHeight) < 0.05);
  assert.ok(Math.abs(bodySize.z - SPRINT_GHOST_FX.bodyLength) < 0.05);

  const wheels = ['SprintGhostWheelFL', 'SprintGhostWheelFR', 'SprintGhostWheelRL', 'SprintGhostWheelRR'];
  for (const wheelName of wheels) {
    const wheel = fx.group.getObjectByName(wheelName);
    assert.ok(wheel instanceof THREE.Mesh, `${wheelName} must exist`);
    assert.ok(Math.abs(wheel.position.y - SPRINT_GHOST_FX.wheelRadius) < 1e-6);
  }
});

test('createSprintGhostFx sync toggles visibility, tracks pose with liftY, pulses opacity, and preserves exact descendant count', () => {
  const fx = createSprintGhostFx();
  const initialCount = countDescendants(fx.group);
  assert.equal(fx.group.visible, false, 'ghost starts hidden until synced with a pose');

  fx.sync(null, 0);
  assert.equal(fx.group.visible, false);
  assert.equal(countDescendants(fx.group), initialCount);

  fx.sync({ x: 142.5, y: 3.2, z: -88.4, yaw: 1.25 }, 0);
  assert.equal(fx.group.visible, true);
  assert.ok(Math.abs(fx.group.position.x - 142.5) < 1e-6);
  assert.ok(Math.abs(fx.group.position.y - (3.2 + SPRINT_GHOST_FX.liftY)) < 1e-6);
  assert.ok(Math.abs(fx.group.position.z - -88.4) < 1e-6);
  assert.ok(Math.abs(fx.group.rotation.y - 1.25) < 1e-6);
  assert.equal(countDescendants(fx.group), initialCount);

  const body = fx.group.getObjectByName('SprintGhostBody');
  assert.ok(body instanceof THREE.Mesh && body.material instanceof THREE.MeshBasicMaterial);
  const opacityAtZero = body.material.opacity;
  assert.ok(Math.abs(opacityAtZero - SPRINT_GHOST_FX.baseOpacity) < 1e-6);

  const peakTime = (Math.PI * 0.5) / SPRINT_GHOST_FX.pulseSpeed;
  fx.sync({ x: -20, y: 1.5, z: 310, yaw: -2.75 }, peakTime);
  assert.equal(fx.group.visible, true);
  assert.ok(Math.abs(fx.group.position.x - -20) < 1e-6);
  assert.ok(Math.abs(fx.group.position.y - (1.5 + SPRINT_GHOST_FX.liftY)) < 1e-6);
  assert.ok(Math.abs(fx.group.position.z - 310) < 1e-6);
  assert.ok(Math.abs(fx.group.rotation.y - -2.75) < 1e-6);
  assert.ok(
    Math.abs(body.material.opacity - (SPRINT_GHOST_FX.baseOpacity + SPRINT_GHOST_FX.pulseAmp)) < 1e-6,
    'hologram opacity reaches baseOpacity + pulseAmp at sine peak',
  );
  assert.equal(countDescendants(fx.group), initialCount);

  const troughTime = (Math.PI * 1.5) / SPRINT_GHOST_FX.pulseSpeed;
  fx.sync({ x: -20, y: 1.5, z: 310, yaw: -2.75 }, troughTime);
  assert.ok(
    Math.abs(body.material.opacity - (SPRINT_GHOST_FX.baseOpacity - SPRINT_GHOST_FX.pulseAmp)) < 1e-6,
    'hologram opacity reaches baseOpacity - pulseAmp at sine trough',
  );

  fx.sync({ x: Number.NaN, y: 0, z: 0, yaw: 0 }, 2.0);
  assert.equal(fx.group.visible, false, 'non-finite pose hides ghost cleanly');

  fx.sync(null, 3.0);
  assert.equal(fx.group.visible, false);
  assert.equal(countDescendants(fx.group), initialCount);
});
