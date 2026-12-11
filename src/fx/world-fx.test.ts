import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorldFx, lootBeamProfile } from './world-fx.ts';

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
