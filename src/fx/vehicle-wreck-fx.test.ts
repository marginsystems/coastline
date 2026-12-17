import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createCoastlineSim } from '../../sim/game.ts';
import { WRECK_BURN } from '../../sim/vehicle-wreck.ts';
import { VEHICLE_SIM } from '../../sim/vehicles.ts';
import { createVehicleWreckFx, scorchTexture, WRECK_FX, wreckShake } from './vehicle-wreck-fx.ts';

test('blast camera shake peaks at the car and fades to nothing at range', () => {
  assert.equal(wreckShake(0), WRECK_FX.shakePeak);
  assert.ok(wreckShake(10) > wreckShake(30));
  assert.ok(wreckShake(30) > 0);
  assert.equal(wreckShake(WRECK_FX.shakeRange), 0);
  assert.equal(wreckShake(WRECK_FX.shakeRange * 2), 0);
});

test('scorchTexture generates an opaque dark center fading cleanly to transparent edges', () => {
  const tex = scorchTexture();
  const data = tex.image.data;
  assert.ok(data instanceof Uint8Array);
  const centerIdx = (32 * 64 + 32) * 4;
  const cornerIdx = 0;
  assert.ok((data[centerIdx + 3] ?? 0) > 200);
  assert.equal(data[cornerIdx + 3], 0);
  tex.dispose();
});

test('vehicle wreck FX shows ground light pools for burning engines and scorch decals on detonation', () => {
  const prevDoc = (globalThis as { document?: unknown }).document;
  const fakeGrad = { addColorStop() {} };
  const fakeCtx = {
    createRadialGradient: () => fakeGrad,
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() {},
    fillRect() {},
    clearRect() {},
    beginPath() {},
    arc() {},
    fill() {},
    fillStyle: '',
    globalAlpha: 1,
  };
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({ width: 64, height: 64, getContext: () => fakeCtx }),
  };
  try {
    const scene = new THREE.Scene();
    const fx = createVehicleWreckFx(scene);
    const sim = createCoastlineSim({ seed: 101 });
    const v = sim.vehicles[0];
    assert.ok(v);
    v.hp = Math.round(VEHICLE_SIM.maxHp * WRECK_BURN.igniteHpShare);
    const dummyVisual = { damage: { hit() {}, repair() {} } } as unknown as Parameters<typeof fx.update>[3];
    fx.update(1 / 60, [v], null, dummyVisual);
    const visiblePlanes = scene.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && o.visible && o.geometry instanceof THREE.PlaneGeometry);
    assert.ok(visiblePlanes.length >= 1, 'burning engine activates a ground firelight pool');
    fx.blast(v.car.x, v.air.y + 0.8, v.car.z, v.air.y, false);
    fx.update(1 / 60, [v], null, dummyVisual);
    const afterBlastPlanes = scene.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && o.visible && o.geometry instanceof THREE.PlaneGeometry);
    assert.ok(afterBlastPlanes.length >= 3, 'blast adds ground flash pool and persistent scorch decal');
  } finally {
    (globalThis as { document?: unknown }).document = prevDoc;
  }
});
