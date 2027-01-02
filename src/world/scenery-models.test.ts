import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FileLoader } from 'three';
import { armBootGate, releaseBootGate, resetBootGateForTest } from '../boot-gate.ts';
import { DEFERRED_SCENERY_MODELS, sceneryModels } from './scenery-models.ts';

test('close-range prop scenery models wait for whenSceneryMayLoad before fetching', async (t) => {
  const expectedDeferred = ['register', 'refuse-bin', 'cone', 'delivery-box', 'hydrant'] as const;
  for (const model of expectedDeferred) assert.ok(DEFERRED_SCENERY_MODELS.has(model));

  resetBootGateForTest();
  armBootGate();
  t.after(() => resetBootGateForTest());

  const requested: string[] = [];
  t.mock.method(FileLoader.prototype, 'load', (url: string, _onLoad?: unknown, _onProgress?: unknown, onError?: (err: unknown) => void) => {
    requested.push(url);
    onError?.(new Error('offline'));
  });
  t.mock.method(console, 'warn', () => undefined);

  sceneryModels([{ model: 'hydrant', x: 0, y: 0, z: 0, yaw: 0, width: 1 }]);
  await new Promise<void>((resolve) => setTimeout(resolve, 10));
  assert.equal(requested.length, 0);

  releaseBootGate();
  await new Promise<void>((resolve) => setTimeout(resolve, 10));
  assert.equal(requested.some((url) => url.includes('hydrant.glb')), true);
});
