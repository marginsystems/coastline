import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { vehicleReflections } from './coast-reflections.ts';

test('vehicleReflections defers coast fallback HDR fetch until rendered with probe === null', async () => {
  const paint = new THREE.MeshStandardMaterial();
  const fallbackTexture = new THREE.DataTexture(new Uint8Array(16), 2, 2);
  let fetchCalls = 0;
  const reflections = vehicleReflections(() => {
    fetchCalls += 1;
    return Promise.resolve(fallbackTexture);
  }, [{ material: paint, strength: 0.86 }]);

  reflections.setCoastFallback(true);
  assert.equal(fetchCalls, 0);

  const probe = new THREE.Texture();
  reflections.setReflectionProbe(probe);
  reflections.ensureFallback();
  assert.equal(fetchCalls, 0);
  assert.equal(paint.envMap, probe);

  reflections.setReflectionProbe(null);
  reflections.ensureFallback();
  assert.equal(fetchCalls, 1);
  await Promise.resolve();
  assert.equal(paint.envMap, fallbackTexture);

  reflections.ensureFallback();
  assert.equal(fetchCalls, 1);
  paint.dispose();
  fallbackTexture.dispose();
  probe.dispose();
});
