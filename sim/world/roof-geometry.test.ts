import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeRoofPrism, makeSlopedRamp, orientedSolid, pushOutOfRoof, rampSurfaceY, rayHitsRamp, roofSurfaceY, roofTrimesh, solidSurfaceY } from './roof-geometry.ts';

test('gable, hip, and shed roof prisms match slope heights and generate valid closed trimeshes', () => {
  const gable = makeRoofPrism('gable', 10, 20, 0, 8, 10, 6, 3, 0, 0);
  assert.ok(Math.abs((roofSurfaceY(gable, 10, 20) ?? 0) - 9) < 1e-6);
  assert.ok(Math.abs((roofSurfaceY(gable, 12, 20) ?? 0) - 7.5) < 1e-6);
  assert.equal(roofSurfaceY(gable, 15, 20), null);
  const gableMesh = roofTrimesh(gable);
  assert.equal(gableMesh.vertices.length, 18);
  assert.equal(gableMesh.indices.length, 24);

  const hip = makeRoofPrism('hip', 0, 0, 0, 10, 6, 4, 2, 0.2, 0);
  assert.ok(Math.abs((roofSurfaceY(hip, 0, 0) ?? 0) - 6) < 1e-6);
  assert.ok(Math.abs((roofSurfaceY(hip, 2, 0) ?? 0) - 6) < 1e-6);
  assert.ok((roofSurfaceY(hip, 4.9, 0) ?? 9) < 4.2);
  assert.equal(roofTrimesh(hip).indices.length, 24);

  const shed = makeRoofPrism('shed', 0, 0, 0, 10, 6, 5, 2, 0, 0.25);
  assert.ok(Math.abs((roofSurfaceY(shed, -5, 0) ?? 0) - 5.5) < 1e-6);
  assert.ok(Math.abs((roofSurfaceY(shed, 5, 0) ?? 0) - 7) < 1e-6);
  assert.equal(pushOutOfRoof(shed, 0, 0, 0.35, 6.25, 1.78), null);
  assert.ok(pushOutOfRoof(shed, 0, 0, 0.35, 5.1, 1.78) !== null);
});

test('oriented solids and sloped ramps compute accurate elevation along yaw', () => {
  const deck = orientedSolid(100, 200, Math.PI * 0.5, 20, 8, 5.25, 6.13);
  assert.equal(solidSurfaceY(deck, 100, 200), 6.13);
  assert.equal(solidSurfaceY(deck, 100, 209), 6.13);
  assert.equal(solidSurfaceY(deck, 109, 200), null);

  const stair = makeSlopedRamp(0, 0, 0, 1.6, 10, 0, 6);
  assert.ok(Math.abs((rampSurfaceY(stair, 0, -5) ?? -1) - 0) < 1e-6);
  assert.ok(Math.abs((rampSurfaceY(stair, 0, 0) ?? -1) - 3) < 1e-6);
  assert.ok(Math.abs((rampSurfaceY(stair, 0, 5) ?? -1) - 6) < 1e-6);
  const rampRay = rayHitsRamp({ x: 0, y: 10, z: 0 }, { x: 0, y: -1, z: 0 }, 20, stair);
  assert.ok(rampRay !== null && Math.abs(rampRay - 7) < 0.35);
  assert.equal(rayHitsRamp({ x: 0, y: 5, z: -4 }, { x: 0, y: 0, z: -1 }, 10, stair), null);
});
