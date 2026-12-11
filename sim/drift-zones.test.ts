import assert from 'node:assert/strict';
import { test } from 'node:test';
import { M } from './dmath.ts';
import {
  activeDriftExitGate,
  bestDriftZoneScore,
  createDriftZoneState,
  DRIFT_ZONE_RULES,
  DRIFT_ZONES,
  parseDriftZoneBests,
  stepDriftZones,
} from './drift-zones.ts';
import { createWorld } from './world.ts';

test('Malibu drift zones start bidirectionally, score active drifts, pay star+PB rewards, and reject off-course runs', () => {
  const world = createWorld();
  const state = createDriftZoneState(world);
  const surf = DRIFT_ZONES[0];
  assert.ok(surf);
  const gy = world.groundAt(surf.gateA.x, surf.gateA.z);
  const fx = M.sin(surf.gateA.yaw);
  const fz = M.cos(surf.gateA.yaw);

  assert.equal(stepDriftZones(state, surf.gateA.x - fx * 4, gy, surf.gateA.z - fz * 4, 24, 0, false, false, true, true, false, 0.1), null);
  const started = stepDriftZones(state, surf.gateA.x + fx * 4, gy, surf.gateA.z + fz * 4, 24, 0.5, true, false, true, true, false, 0.1);
  assert.ok(started && started.kind === 'drift-zone-started' && started.zoneId === surf.id);
  const exit = activeDriftExitGate(state);
  assert.ok(exit && Math.abs(exit.x - surf.gateB.x) < 0.1);

  const ax = surf.gateA.x;
  const az = surf.gateA.z;
  const bx = surf.gateB.x;
  for (let i = 0; i < 60; i++) {
    const t = (i + 1) / 60;
    const x = ax + (bx - ax - 10) * t;
    assert.equal(stepDriftZones(state, x, gy, az, 26, 0.75, true, false, true, true, false, 0.2), null);
  }

  const finished = stepDriftZones(state, surf.gateB.x + fx * 5, gy, surf.gateB.z + fz * 5, 24, 0.5, true, false, true, true, false, 0.1);
  assert.ok(finished && finished.kind === 'drift-zone-finished');
  assert.equal(finished.stars, 3);
  assert.equal(finished.newBest, true);
  assert.equal(finished.reward, DRIFT_ZONE_RULES.tier3Reward + DRIFT_ZONE_RULES.personalBestBonus);
  assert.equal(bestDriftZoneScore(state), finished.score);

  const parsed = parseDriftZoneBests(JSON.stringify(state.bestScores));
  assert.equal(parsed[surf.id], finished.score);

  state.cooldowns[0] = 0;
  const fbx = M.sin(surf.gateB.yaw);
  const fbz = M.cos(surf.gateB.yaw);
  stepDriftZones(state, surf.gateB.x + fbx * 4, gy, surf.gateB.z + fbz * 4, 22, 0, false, false, true, true, false, 0.1);
  const revStart = stepDriftZones(state, surf.gateB.x - fbx * 4, gy, surf.gateB.z - fbz * 4, 22, 0, false, false, true, true, false, 0.1);
  assert.ok(revStart && revStart.kind === 'drift-zone-started', 'reverse direction entry across gateB must start zone');

  const offCourse = stepDriftZones(state, surf.gateB.x, gy, surf.gateB.z + 500, 22, 0, false, false, true, true, false, 0.1);
  assert.ok(offCourse && offCourse.kind === 'drift-zone-cancelled' && offCourse.reason === 'off-course');
});

test('drift zones score negative and positive signed car slip symmetrically', () => {
  const world = createWorld();
  const surf = DRIFT_ZONES[0];
  assert.ok(surf);
  const gy = world.groundAt(surf.gateA.x, surf.gateA.z);
  const fx = M.sin(surf.gateA.yaw);
  const fz = M.cos(surf.gateA.yaw);

  const runWithSlip = (signedSlip: number): number => {
    const s = createDriftZoneState(world);
    stepDriftZones(s, surf.gateA.x - fx * 4, gy, surf.gateA.z - fz * 4, 24, 0, false, false, true, true, false, 0.1);
    const start = stepDriftZones(s, surf.gateA.x + fx * 4, gy, surf.gateA.z + fz * 4, 24, signedSlip, true, false, true, true, false, 0.1);
    assert.ok(start && start.kind === 'drift-zone-started');
    for (let i = 0; i < 20; i++) {
      const x = surf.gateA.x + 12 + i * 5;
      stepDriftZones(s, x, gy, surf.gateA.z, 25, signedSlip, true, false, true, true, false, 0.15);
    }
    return s.score;
  };

  const posScore = runWithSlip(0.72);
  const negScore = runWithSlip(-0.72);
  assert.ok(posScore > 1000, 'positive slip must earn drift zone points');
  assert.ok(Math.abs(negScore - posScore) < 1e-6, `negative slip must score identically to positive slip (${negScore} vs ${posScore})`);
});
