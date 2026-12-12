import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stepExpression } from './expression.ts';
import { BTN, stripEdges } from './input.ts';
import { activeWeapon, createInventory, giveFreeroamLoadout, swapWeaponSlot } from './inventory.ts';
import { createPlayerState } from './player.ts';

test('holster leaves both slots intact, swap restores the previous selection and gestures interrupt', () => {
  const p = createPlayerState(0, 0, 0);
  const inv = createInventory();
  giveFreeroamLoadout(inv);
  swapWeaponSlot(inv);
  const previous = activeWeapon(inv);
  assert.ok(previous);
  stepExpression(p, inv, BTN.HOLSTER_P);
  assert.equal(activeWeapon(inv), null);
  swapWeaponSlot(inv);
  assert.equal(activeWeapon(inv), previous);
  for (const interrupt of [BTN.ADS, BTN.FIRE, BTN.RIGHT, BTN.FWD, BTN.INTERACT_P, BTN.RELOAD_P, BTN.BUILD]) {
    stepExpression(p, inv, BTN.DANCE_P);
    assert.equal(p.gesture, 'dance');
    stepExpression(p, inv, interrupt);
    assert.equal(p.gesture, null);
  }
  const edges = BTN.WALK_P | BTN.HOLSTER_P | BTN.TALK_P | BTN.FOLD_P | BTN.DANCE_P;
  assert.equal(stripEdges({ b: edges, yaw: 0, pitch: 0 }).b, 0);
});
