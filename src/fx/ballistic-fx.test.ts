import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BALLISTIC_FX,
  classifyBulletImpact,
  createBallisticFx,
  MUZZLE_LIGHT_PEAK,
  tracerSegment,
  tracerStyle,
  waterSurfaceHit,
} from './ballistic-fx.ts';

test('classifyBulletImpact distinguishes water, sand, grass, elevated concrete, metal vehicles, shields, and flesh', () => {
  assert.equal(classifyBulletImpact({ impact: 'vehicle', surface: 'road', deepWater: false, heightAboveGround: 0.9 }), 'metal');
  assert.equal(classifyBulletImpact({ impact: 'actor', surface: 'road', deepWater: false, heightAboveGround: 1.2, shieldHit: true }), 'shield');
  assert.equal(classifyBulletImpact({ impact: 'actor', surface: 'road', deepWater: false, heightAboveGround: 1.2, shieldBroken: true }), 'shield');
  assert.equal(classifyBulletImpact({ impact: 'actor', surface: 'road', deepWater: false, heightAboveGround: 1.2 }), 'flesh');
  assert.equal(classifyBulletImpact({ impact: 'world', surface: 'water', deepWater: true, heightAboveGround: 0.1 }), 'water');
  assert.equal(classifyBulletImpact({ impact: 'world', surface: 'sand', deepWater: false, heightAboveGround: 0.1 }), 'sand');
  assert.equal(classifyBulletImpact({ impact: 'world', surface: 'grass', deepWater: false, heightAboveGround: 0.2 }), 'grass');
  assert.equal(classifyBulletImpact({ impact: 'world', surface: 'road', deepWater: false, heightAboveGround: 0.05 }), 'concrete');
  assert.equal(classifyBulletImpact({ impact: 'world', surface: 'sand', deepWater: false, heightAboveGround: 2.4 }), 'concrete');
});

test('waterSurfaceHit intersects descending rays right at sea level and ignores dry or rising rays', () => {
  const hit = waterSurfaceHit(0, 1.68, 0, 0, -2.32, 20, -0.32);
  assert.ok(hit);
  assert.ok(Math.abs(hit.y - (-0.32)) < 1e-6);
  assert.ok(Math.abs(hit.z - 10) < 1e-6);
  assert.equal(waterSurfaceHit(0, 1.5, 0, 0, 0.5, 20, -0.32), null);
  assert.equal(waterSurfaceHit(0, -1.0, 0, 0, 2.0, 20, -0.32), null);
});

test('tracerStyle and tracerSegment differentiate weapons and smoothly advance and fade volumetric streaks', () => {
  const smg = tracerStyle('smg', false);
  const sniper = tracerStyle('sniper', false);
  const head = tracerStyle('ar', true);
  assert.ok(sniper.width > smg.width && sniper.trailLength > smg.trailLength);
  assert.ok(head.width > tracerStyle('ar', false).width);

  const start = tracerSegment(0, 0.12, 40, 6, 0.9);
  const mid = tracerSegment(0.05, 0.12, 40, 6, 0.9);
  const end = tracerSegment(0.12, 0.12, 40, 6, 0.9);
  assert.ok(start.head > start.tail && start.opacity === 0.9);
  assert.ok(mid.head > start.head && mid.tail >= start.tail && mid.opacity < start.opacity);
  assert.ok(Math.abs(end.head - 40) < 1e-5 && Math.abs(end.tail - 40) < 1e-5 && end.opacity === 0);
});

test('createBallisticFx keeps pooled scene graph zero-allocation, flashes muzzle light, bounces casings, and spawns water ripples', () => {
  const fx = createBallisticFx();
  const initialChildren = fx.group.children.length;

  fx.flashMuzzleLight(1, 1.4, 2, 'sniper');
  assert.equal(fx.stats().muzzleLightIntensity, MUZZLE_LIGHT_PEAK.sniper);

  for (let i = 0; i < BALLISTIC_FX.maxTracers + 20; i++) {
    fx.spawnTracer(0, 1.4, 0, 0, 1.4, -30, i % 3 === 0, 'ar');
  }
  for (let i = 0; i < BALLISTIC_FX.maxShells + 15; i++) {
    fx.spawnShellCasing(0, 1.4, 0, 0, 1, 0, i % 2 === 0 ? 'shotgun' : 'ar');
  }
  for (let i = 0; i < BALLISTIC_FX.maxRipples + 6; i++) {
    fx.spawnSurfaceImpact(i, -0.32, 10, 0, -1, 1, 'water', false);
  }
  fx.spawnSurfaceImpact(2, 1, 5, 0, 0, 1, 'metal', true);
  fx.spawnSurfaceImpact(3, 1, 5, 0, 0, 1, 'concrete', false);
  fx.spawnSurfaceImpact(4, 1, 5, 0, 0, 1, 'shield', true);

  assert.equal(fx.group.children.length, initialChildren);
  const active = fx.stats();
  assert.equal(active.activeTracers, BALLISTIC_FX.maxTracers);
  assert.equal(active.activeShells, BALLISTIC_FX.maxShells);
  assert.equal(active.activeRipples, BALLISTIC_FX.maxRipples);

  fx.update(0.03);
  assert.ok(fx.stats().muzzleLightIntensity > 0 && fx.stats().muzzleLightIntensity < MUZZLE_LIGHT_PEAK.sniper);

  fx.update(5);
  const settled = fx.stats();
  assert.equal(settled.activeTracers, 0);
  assert.equal(settled.activeShells, 0);
  assert.equal(settled.activeRipples, 0);
  assert.equal(settled.muzzleLightIntensity, 0);
  assert.equal(fx.group.children.length, initialChildren);

  let bounces = 0;
  fx.spawnShellCasing(0, 1.4, 0, 0, 1, 0, 'ar', () => { bounces++; });
  assert.equal(bounces, 0, 'shell clink must wait for physical ground contact');
  for (let i = 0; i < 60; i++) fx.update(1 / 60);
  assert.equal(bounces, 1, 'shell clink fires once upon landing');
});
