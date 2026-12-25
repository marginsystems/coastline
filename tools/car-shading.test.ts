import assert from 'node:assert/strict';
import { test } from 'node:test';
import { badgeTriangles, CAR_SHADING, openCar, shadingError } from './car-shading.ts';

test('the compact car is shaded by its own shape, near and far, so its doors do not look dented', async () => {
  for (const [file, most] of [[CAR_SHADING.file, 0.02], [CAR_SHADING.file.replace('.glb', '-far.glb'), 0.12]] as const) {
    const { primitives } = await openCar(file);
    assert.ok(primitives.length > 0);
    for (const primitive of primitives) assert.ok(shadingError(primitive) < most, `${file} is ${(100 * shadingError(primitive)).toFixed(1)}% off`);
  }
});

test('the compact car carries no maker badge', async () => {
  const { primitives } = await openCar();
  for (const primitive of primitives) assert.equal(badgeTriangles(primitive).size, 0);
});
