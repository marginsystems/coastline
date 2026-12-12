import assert from 'node:assert/strict';
import * as THREE from 'three';
import { test } from 'node:test';
import { createWorldFx, FX_LIMITS, lootBeamProfile } from './world-fx.ts';

test('lootBeamProfile scales beacon height and opacity for rare through legendary weapons', () => {
  assert.equal(lootBeamProfile('common'), null);
  assert.equal(lootBeamProfile('uncommon'), null);
  const rare = lootBeamProfile('rare');
  const epic = lootBeamProfile('epic');
  const legendary = lootBeamProfile('legendary');
  assert.ok(rare && epic && legendary);
  assert.ok(rare.height < epic.height && epic.height < legendary.height);
  assert.ok(rare.opacity < epic.opacity && epic.opacity < legendary.opacity);
});

test('world-fx adds and cleanly prunes rarity beams, chest beacons, and supply drop flares without touching base overlays', () => {
  const fx = createWorldFx(new Map(), new Map());
  const baseOverlays = fx.overlays.length;

  fx.syncLoot(
    [
      { id: 1, x: 0, y: 0, z: 0, payload: { kind: 'weapon', weapon: 'ar', rarity: 'common', mag: 30 } },
      { id: 2, x: 4, y: 0, z: 0, payload: { kind: 'weapon', weapon: 'sniper', rarity: 'legendary', mag: 5 } },
    ],
    [{ id: 10, x: 8, y: 0, z: 0, yaw: 0, special: true, opened: false }],
    1.2,
  );
  assert.equal(fx.overlays.length, baseOverlays + 4);

  fx.syncLoot([], [], 2.0);
  assert.equal(fx.overlays.length, baseOverlays, 'pruning loot and chests removes rings, rarity beams, and beacons');

  fx.syncSupplyDrops([{ id: 20, x: 0, y: 12, z: 0, groundY: 0, yaw: 0, t: 0 }], 2.5);
  assert.equal(fx.overlays.length, baseOverlays + 1);
  fx.syncSupplyDrops([], 3.0);
  assert.equal(fx.overlays.length, baseOverlays);
});

test('world-fx keeps ballistic tracers, shell casings, and impact bursts pooled without leaking scene children', () => {
  const fx = createWorldFx(new Map(), new Map());
  const baseChildren = fx.group.children.length;

  fx.spawnMuzzleFlash(0, 1.4, 0, 'shotgun');
  fx.spawnImpactSparks(0, 1, 0, 8);
  fx.spawnSurfaceImpact?.(0, -0.32, 4, 0, -1, 1, 'water', false);
  fx.spawnShellCasing?.(0, 1.4, 0, 0, 1, 0, 'ar');

  for (let i = 0; i < FX_LIMITS.maxTracers + 25; i++) {
    fx.spawnTracer(0, 1, 0, 10, 1, 0, false, 'ar');
  }
  for (let i = 0; i < 12; i++) {
    fx.spawnExplosion(i * 2, 1, 0);
  }
  assert.equal(fx.group.children.length, baseChildren);
  const live = fx.ballisticStats?.();
  assert.ok(live);
  assert.equal(live.activeTracers, FX_LIMITS.maxTracers);
  assert.equal(live.activeShells, 1);
  assert.equal(live.activeRipples, 1);
  assert.ok(live.muzzleLightIntensity > 0);

  fx.update(5);
  const settled = fx.ballisticStats?.();
  assert.ok(settled);
  assert.equal(settled.activeTracers, 0);
  assert.equal(settled.activeShells, 0);
  assert.equal(settled.activeRipples, 0);
  assert.equal(settled.muzzleLightIntensity, 0);
  assert.equal(fx.group.children.length, baseChildren);
});

test('the pickup marker pulses while the object stays planted on the sidewalk', () => {
  const fx = createWorldFx(new Map(), new Map());
  const items = [{ id: 4, x: -6, y: 0, z: 220, payload: { kind: 'weapon', weapon: 'ar', rarity: 'common', mag: 30 } }] as const;
  const start = fx.overlays.length;
  fx.syncLoot(items, [], 0, () => 0.17);
  const ring = fx.overlays[start];
  assert.ok(ring instanceof THREE.Mesh && ring.material instanceof THREE.MeshBasicMaterial);
  const pickup = ring.parent?.children[0];
  assert.ok(pickup);
  pickup.updateWorldMatrix(true, true);
  const rest = pickup.matrixWorld.clone(), opacity = ring.material.opacity;
  fx.syncLoot(items, [], 0.86, () => 0.17);
  pickup.updateWorldMatrix(true, true);
  assert.notEqual(ring.material.opacity, opacity);
  assert.ok(pickup.matrixWorld.equals(rest));
  const bottom = new THREE.Box3().setFromObject(pickup, true).min.y;
  assert.ok(bottom >= 0.17 && bottom < 0.18);
});
