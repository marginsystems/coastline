import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { townCrossings } from '../../../sim/world/town.ts';
import { armBootGate } from '../../boot-gate.ts';

const canvas = new Proxy({}, {
  get: (_target, key) => {
    if (key === 'canvas') return {};
    if (key === 'measureText') return () => ({ width: 10 });
    if (key === 'createLinearGradient' || key === 'createRadialGradient' || key === 'createPattern') return () => ({ addColorStop: () => undefined });
    if (key === 'getImageData' || key === 'createImageData') {
      return (_x: number, _y: number, width = 4, height = 4) => ({ data: new Uint8ClampedArray(Math.max(1, width * height * 4)), width, height });
    }
    return () => undefined;
  },
  set: () => true,
});
const element = (): object => ({
  width: 1, height: 1, style: {}, getContext: () => canvas, toDataURL: () => '',
  addEventListener: () => undefined, removeEventListener: () => undefined, setAttribute: () => undefined,
});
Object.assign(globalThis, { document: { createElement: element, createElementNS: element }, self: globalThis, window: globalThis });

test('a walker with a high number strides like any other instead of gliding', async () => {
  armBootGate();
  const { buildTownActivity } = await import('./town-activity.ts');
  const world = buildWorld(MALIBU);
  const activity = buildTownActivity(world, townCrossings(world), async () => undefined, 0, { ambientSedans: false });
  const camera = new THREE.PerspectiveCamera(60, 1.6, 0.1, 500);
  camera.position.set(0, 2, 0);
  camera.lookAt(0, 1, 60);
  camera.updateMatrixWorld(true);
  const far = activity.group.children.find((child): child is THREE.InstancedMesh =>
    child instanceof THREE.InstancedMesh && child.geometry.hasAttribute('aLegs'));
  assert.ok(far);
  for (let i = 0; i < 90; i++) {
    activity.draw(0, 0, 100, i / 60, camera, undefined, (offer) => {
      for (const [index, key] of [3, 1880].entries()) {
        offer({ x: index * 2 - 1, y: 0, z: 60, yaw: 0, stride: 0.35, walking: true, waiting: false }, 77, 'street', key);
      }
    });
  }
  assert.equal(far.count, 2);
  const hit = activity.shootTraffic({ x: 1, y: 1, z: 57 }, { x: 0, y: 0, z: 1 }, 5, 30);
  assert.equal(hit?.index, 1880);
  assert.ok(hit?.pedestrian);
  const legs = far.geometry.getAttribute('aLegs');
  assert.ok(Math.abs(legs.getX(0) - legs.getZ(0)) > 0.3, 'the first walker is not striding');
  for (const axis of ['getX', 'getY', 'getZ', 'getW'] as const) assert.ok(Math.abs(legs[axis](0) - legs[axis](1)) < 1e-6);
});
