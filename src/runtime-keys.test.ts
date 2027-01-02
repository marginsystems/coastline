import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILD_GRID } from '../sim/building.ts';
import { VEHICLE_SIM } from '../sim/vehicles.ts';
import {
  canCaptureGameplayPointer,
  canUseOnFootShortcut,
  evaluateBuildClick,
  formatWreckedRecallToast,
  shouldOpenMenuOnPointerUnlock,
} from './runtime-keys.ts';

test('evaluateBuildClick distinguishes insufficient wood, blocked placement, and valid build clicks', () => {
  const lowWood = evaluateBuildClick(BUILD_GRID.materialCost - 1, true);
  assert.equal(lowWood.ok, false);
  assert.ok(lowWood.message.includes('Wood'));

  const blocked = evaluateBuildClick(BUILD_GRID.materialCost, false);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.message.includes('Blocked'));

  const valid = evaluateBuildClick(BUILD_GRID.materialCost, true);
  assert.equal(valid.ok, true);
});

test('formatWreckedRecallToast reports respawn countdown and wreck clearance distance', () => {
  assert.equal(
    formatWreckedRecallToast(VEHICLE_SIM.wreckRespawnSeconds - 8.2, 5),
    'Coupe wrecked · respawning in 9s',
  );
  assert.equal(
    formatWreckedRecallToast(VEHICLE_SIM.wreckRespawnSeconds + 2, VEHICLE_SIM.wreckClearRadius - 6.3, false),
    'Step back from wreck (7m) to respawn coupe',
  );
  assert.equal(
    formatWreckedRecallToast(VEHICLE_SIM.wreckRespawnSeconds + 2, VEHICLE_SIM.wreckClearRadius - 6.3, true),
    'Step back (7m) and clear area near wreck to respawn coupe',
  );
  assert.equal(
    formatWreckedRecallToast(VEHICLE_SIM.wreckRespawnSeconds + 2, VEHICLE_SIM.wreckClearRadius + 7, true),
    'Coupe waiting for area near wreck to clear',
  );
  assert.equal(
    formatWreckedRecallToast(VEHICLE_SIM.wreckRespawnSeconds + 1, VEHICLE_SIM.wreckClearRadius + 4, false),
    'Coupe respawning now',
  );
  assert.equal(
    formatWreckedRecallToast(
      VEHICLE_SIM.wreckRespawnSeconds + 1,
      VEHICLE_SIM.wreckClearRadius + 20,
      false,
      VEHICLE_SIM.wreckClearRadius - 5.2,
      false,
    ),
    'Step back from spawn (6m) to respawn coupe',
  );
  assert.equal(
    formatWreckedRecallToast(
      VEHICLE_SIM.wreckRespawnSeconds + 1,
      VEHICLE_SIM.wreckClearRadius + 20,
      false,
      VEHICLE_SIM.wreckClearRadius - 5.2,
      true,
    ),
    'Step back (6m) and clear spawn area to respawn coupe',
  );
  assert.equal(
    formatWreckedRecallToast(
      VEHICLE_SIM.wreckRespawnSeconds + 1,
      VEHICLE_SIM.wreckClearRadius + 20,
      false,
      VEHICLE_SIM.wreckClearRadius + 20,
      true,
    ),
    'Coupe waiting for spawn area to clear',
  );
});

test('canUseOnFootShortcut rejects vehicle boarding/exiting transitions and eliminated players', () => {
  assert.equal(canUseOnFootShortcut('on-foot', true), true);
  assert.equal(canUseOnFootShortcut('on-foot', false), false);
  assert.equal(canUseOnFootShortcut('driving', true), false);
  assert.equal(canUseOnFootShortcut('entering-vehicle', true), false);
  assert.equal(canUseOnFootShortcut('exiting-vehicle', true), false);
});

test('pointer capture gate allows driving and on-foot capture while blocking overlays and death', () => {
  const base = { modeKind: 'driving' as const, alive: true, menuOpen: false, mapOpen: false, inGarage: false, phoneOpen: false };
  assert.equal(canCaptureGameplayPointer(base), true);
  assert.equal(shouldOpenMenuOnPointerUnlock(base), true);
  assert.equal(canCaptureGameplayPointer({ ...base, modeKind: 'on-foot' }), true);
  assert.equal(canCaptureGameplayPointer({ ...base, touch: true }), false);
  assert.equal(shouldOpenMenuOnPointerUnlock({ ...base, modeKind: 'on-foot' }), true);
  assert.equal(canCaptureGameplayPointer({ ...base, modeKind: 'entering-vehicle' }), true);
  assert.equal(shouldOpenMenuOnPointerUnlock({ ...base, modeKind: 'entering-vehicle' }), false);
  assert.equal(canCaptureGameplayPointer({ ...base, inGarage: true }), false);
  assert.equal(shouldOpenMenuOnPointerUnlock({ ...base, inGarage: true }), false);
  assert.equal(canCaptureGameplayPointer({ ...base, phoneOpen: true }), false);
  assert.equal(shouldOpenMenuOnPointerUnlock({ ...base, phoneOpen: true }), false);
  assert.equal(canCaptureGameplayPointer({ ...base, mapOpen: true }), false);
  assert.equal(canCaptureGameplayPointer({ ...base, menuOpen: true }), false);
  assert.equal(canCaptureGameplayPointer({ ...base, alive: false }), false);
  assert.equal(canCaptureGameplayPointer({ ...base, modeKind: 'bench' }), false);
});
