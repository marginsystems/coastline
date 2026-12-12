import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  IMPACT_DECALS,
  classifyImpactDecal,
  createImpactDecals,
  decalFadeFactor,
} from './impact-decals.ts';

test('classifyImpactDecal skips water/flesh/shield and aligns ground and axis-aligned walls flush', () => {
  assert.equal(classifyImpactDecal('water', 0, 0, -1, 0), null);
  assert.equal(classifyImpactDecal('flesh', 1.2, 1, 0, 0), null);
  assert.equal(classifyImpactDecal('shield', 1.2, 1, 0, 0), null);

  const roadHit = classifyImpactDecal('concrete', 0.04, 0.7, -0.7, 0.1);
  assert.ok(roadHit);
  assert.deepEqual([roadHit.nx, roadHit.ny, roadHit.nz], [0, 1, 0]);

  const wallX = classifyImpactDecal('concrete', 1.5, 0.9, -0.05, 0.25);
  assert.ok(wallX);
  assert.deepEqual([wallX.nx, wallX.ny, wallX.nz], [-1, 0, 0]);

  const wallZ = classifyImpactDecal('wood', 2.0, 0.15, 0, -0.95, true);
  assert.ok(wallZ);
  assert.deepEqual([wallZ.nx, wallZ.ny, wallZ.nz], [0, 0, 1]);
  assert.ok(wallZ.size > IMPACT_DECALS.bulletSizeWood);

  const ceilingHit = classifyImpactDecal('concrete', 3.4, 0.1, 0.92, 0.05);
  assert.ok(ceilingHit);
  assert.deepEqual([ceilingHit.nx, ceilingHit.ny, ceilingHit.nz], [0, -1, 0]);
});

test('decalFadeFactor stays full until fade window then smoothly reaches zero', () => {
  assert.equal(decalFadeFactor(0, 4, 20), 1);
  assert.equal(decalFadeFactor(15, 4, 20), 1);
  assert.equal(decalFadeFactor(18, 4, 20), 0.5);
  assert.equal(decalFadeFactor(20, 4, 20), 0);
  assert.equal(decalFadeFactor(25, 4, 20), 0);
});

test('createImpactDecals pools bullet holes and scorch craters with ring reuse and expiry', () => {
  const decals = createImpactDecals();
  for (let i = 0; i < IMPACT_DECALS.maxBulletHoles + 12; i++) {
    decals.spawnBulletHole(i, 0.02, 0, 0, -1, 0, 'concrete', 0.02);
  }
  assert.equal(decals.stats().activeBulletHoles, IMPACT_DECALS.maxBulletHoles);

  for (let i = 0; i < IMPACT_DECALS.maxScorches + 4; i++) {
    decals.spawnScorch(i * 4, 0, 0, 4.2);
  }
  assert.equal(decals.stats().activeScorches, IMPACT_DECALS.maxScorches);

  decals.update(IMPACT_DECALS.bulletLifeSeconds + 1);
  assert.equal(decals.stats().activeBulletHoles, 0);
  assert.equal(decals.stats().activeScorches, IMPACT_DECALS.maxScorches);

  decals.update(IMPACT_DECALS.scorchLifeSeconds);
  assert.equal(decals.stats().activeScorches, 0);
});
