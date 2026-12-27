import assert from 'node:assert/strict';
import test from 'node:test';
import { PLAYER_VEHICLES, STARTER_VEHICLE_ID } from '../sim/vehicle-catalog.ts';
import { BOOT_ASSETS, preloadBootVehicles } from './boot-assets.ts';
import { loadSharedGltf } from './world/gltf-cache.ts';

test('the starter and parked cars reuse the early downloads, including when the coupe fills both roles', async (t) => {
  const requested: string[] = [];
  const model = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'Body' }] };
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    requested.push(url);
    return new Response(JSON.stringify(model));
  });
  const starter = PLAYER_VEHICLES[STARTER_VEHICLE_ID].modelUrl;
  const fleet = BOOT_ASSETS.carUrl;
  preloadBootVehicles('coupe');
  assert.deepEqual(requested, [fleet]);
  preloadBootVehicles(STARTER_VEHICLE_ID);
  assert.deepEqual(requested, [fleet, starter]);
  const [first, parked, shared] = await Promise.all([loadSharedGltf(starter), loadSharedGltf(fleet), loadSharedGltf(fleet)]);
  assert.ok(first.scene.getObjectByName('Body'));
  assert.equal(parked, shared);
  assert.deepEqual(requested, [fleet, starter]);
});
