import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HEAL_TUNE } from '../../sim/inventory.ts';
import { createEquipmentMotion, reloadPose } from './equipment-motion.ts';

test('switching back during the lowering phase cancels the pending draw', () => {
  const motion = createEquipmentMotion();
  motion.update(0.02, 'ar', true, false, false);
  const before = motion.update(0.055, 'shotgun', true, false, false);
  assert.equal(before.shown, 'ar');
  assert.ok(before.lowered > 0.2 && before.lowered < 1);
  for (let i = 0; i < 30; i++) assert.equal(motion.update(0.02, 'ar', true, true, false).shown, 'ar');
  const ready = motion.update(0.02, 'ar', true, true, false);
  assert.ok(Math.abs(ready.lowered) < 0.01 && Math.abs(ready.sight - 1) < 0.01);
});

test('a spring kick rises then settles without leaking into the next slot', () => {
  for (const hz of [22, 60, 144]) {
    const motion = createEquipmentMotion();
    const frame = () => motion.update(1 / hz, 'ar', true, false, false);
    frame();
    motion.kick(0.08);
    let peak = 0;
    for (let i = 0; i < hz; i++) {
      frame();
      peak = Math.max(peak, motion.recoil);
    }
    assert.ok(peak > 0.055 && peak < 0.08);
    assert.ok(motion.recoil < 0.001);
    motion.kick(0.08);
    frame();
    motion.update(0.17, 'smg', true, false, false);
    assert.equal(motion.recoil, 0);
  }
});

test('the two reload gestures both return to neutral and have different hand paths', () => {
  for (const shells of [false, true]) {
    for (const t of [0, 1]) {
      const pose = reloadPose(t, shells);
      assert.ok(pose.reach === 0 && pose.weight === 0 && pose.down < 0.001);
    }
  }
  assert.ok(reloadPose(0.49, false).down - reloadPose(0.49, true).down > 0.2);
});

test('the draw finishes inside the existing slot switch interval', () => {
  for (const hz of [22, 60, 144]) {
    const motion = createEquipmentMotion();
    motion.update(0, 'ar', true, false, false);
    let t = 0;
    while (t + 1 / hz < HEAL_TUNE.slotSwitchCooldown) {
      motion.update(1 / hz, 'shotgun', true, false, false);
      t += 1 / hz;
    }
    const ready = motion.update(HEAL_TUNE.slotSwitchCooldown - t, 'shotgun', true, false, false);
    assert.equal(ready.shown, 'shotgun');
    assert.equal(ready.release, 0);
    assert.ok(Math.abs(ready.lowered) < 0.025);
  }
});

test('holster lowers the old model, draws from the hip and never leaks a model into a seat', () => {
  const motion = createEquipmentMotion();
  motion.update(0, 'ar', true, false, false);
  const lower = motion.update(0.05, null, true, false, false);
  assert.equal(lower.shown, 'ar');
  assert.ok(lower.lowered > 0.25 && lower.lowered < 1);
  assert.equal(motion.update(0.12, null, true, false, false).shown, null);
  const draw = motion.update(0.02, 'shotgun', true, false, false);
  assert.equal(draw.shown, 'shotgun');
  assert.ok(draw.lowered > 0.65);
  assert.equal(motion.update(0.01, 'shotgun', false, false, false).shown, null);
});
