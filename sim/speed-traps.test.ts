import assert from 'node:assert/strict';
import { test } from 'node:test';
import { M } from './dmath.ts';
import {
  bestSpeedTrapKmh,
  createSpeedTrapState,
  parseSpeedTrapBests,
  SPEED_TRAP_RULES,
  SPEED_TRAPS,
  stepSpeedTraps,
} from './speed-traps.ts';
import { createWorld } from './world.ts';

test('Malibu speed traps trigger bidirectionally above target km/h, award stars/PB, and respect cooldown and teleports', () => {
  const world = createWorld();
  const state = createSpeedTrapState(world);
  const trap = state.traps[0];
  assert.ok(trap && state.traps.length === SPEED_TRAPS.length);
  const fx = M.sin(trap.yaw);
  const fz = M.cos(trap.yaw);

  assert.equal(stepSpeedTraps(state, trap.x - fx * 6, trap.y, trap.z - fz * 6, 40, true, true, 0.1), null);
  assert.equal(
    stepSpeedTraps(state, trap.x + fx * 6, trap.y, trap.z + fz * 6, 20, true, true, 0.1),
    null,
    'crossing below target km/h must not trigger speed trap',
  );

  assert.equal(stepSpeedTraps(state, trap.x + fx * 6, trap.y, trap.z + fz * 6, 48, true, true, 0.1), null);
  const hit = stepSpeedTraps(state, trap.x - fx * 6, trap.y, trap.z - fz * 6, 48, true, true, 0.1);
  assert.ok(hit && hit.kind === 'speed-trap');
  assert.equal(hit.trapId, trap.id);
  assert.equal(hit.stars, 2);
  assert.equal(hit.newBest, true);
  assert.equal(hit.reward, SPEED_TRAP_RULES.tier2Reward + SPEED_TRAP_RULES.personalBestBonus);
  assert.equal(bestSpeedTrapKmh(state), Math.round(48 * SPEED_TRAP_RULES.mpsToKmh));

  assert.equal(
    stepSpeedTraps(state, trap.x + fx * 6, trap.y, trap.z + fz * 6, 55, true, true, 0.1),
    null,
    'immediate re-crossing during cooldown must not re-trigger',
  );

  for (let i = 0; i < 15; i++) {
    stepSpeedTraps(state, trap.x + fx * 10, trap.y, trap.z + fz * 10, 0, true, true, 1.0);
  }
  assert.equal(
    stepSpeedTraps(state, trap.x - fx * 35, trap.y, trap.z - fz * 35, 65, true, true, 0.1),
    null,
    'teleport jump across trap plane must not trigger speed trap',
  );

  stepSpeedTraps(state, trap.x - fx * 6, trap.y, trap.z - fz * 6, 65, true, true, 0.1);
  const threeStar = stepSpeedTraps(state, trap.x + fx * 6, trap.y, trap.z + fz * 6, 65, true, true, 0.1);
  assert.ok(threeStar && threeStar.kind === 'speed-trap' && threeStar.stars === 3 && threeStar.newBest === true);
  assert.equal(threeStar.reward, SPEED_TRAP_RULES.tier3Reward + SPEED_TRAP_RULES.personalBestBonus);

  const parsed = parseSpeedTrapBests(JSON.stringify({ ...state.bestKmh, fake: 999, 'sunset-blvd': 10 }));
  assert.equal(parsed[trap.id], threeStar.speedKmh);
  assert.equal(parsed['fake'], undefined);
  assert.equal(parsed['sunset-blvd'], undefined);

  const nearMissState = createSpeedTrapState(world);
  stepSpeedTraps(nearMissState, trap.x - fx * 6, trap.y, trap.z - fz * 6, 29, true, true, 0.1);
  const closeMiss = stepSpeedTraps(nearMissState, trap.x + fx * 6, trap.y, trap.z + fz * 6, 29, true, true, 0.1);
  assert.ok(closeMiss && closeMiss.kind === 'speed-trap-miss');
  assert.equal(closeMiss.trapId, trap.id);
  assert.equal(closeMiss.targetKmh, trap.targetKmh);
  assert.equal(nearMissState.cooldowns[0], 0, 'a close miss must not lock out a real speed trap hit');

  const quickPass = stepSpeedTraps(nearMissState, trap.x - fx * 6, trap.y, trap.z - fz * 6, 40, true, true, 0.1);
  assert.ok(quickPass && quickPass.kind === 'speed-trap', 'a real fast pass right after a close miss must still pay out');
});
