import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wrapAngle } from '../math.ts';
import { buildStrollLoop, filletRoute, NPC_MOTION, routeReach, smoothTurnPose, stepNaturalSteer, turnSecondaryMotion, type NaturalSteerBody } from './npc-motion.ts';

test('stepNaturalSteer turns smoothly around a 180-degree reversal without yaw snaps or sideways sliding', () => {
  const body: NaturalSteerBody = {
    x: 0, z: 0, yaw: 0, speed: 1.4, turnRate: 0, stride: 0, walking: true, waiting: false,
  };
  const dt = 1 / 60;
  let maxYawJump = 0;
  let maxTurnRate = 0;
  let sawSlowdown = false;
  for (let i = 0; i < 300; i++) {
    const prevYaw = body.yaw;
    const prevX = body.x, prevZ = body.z;
    stepNaturalSteer(body, { targetX: 0, targetZ: -12, cruiseSpeed: 1.4, stopping: true }, dt);
    const yawDelta = Math.abs(wrapAngle(body.yaw - prevYaw));
    maxYawJump = Math.max(maxYawJump, yawDelta);
    maxTurnRate = Math.max(maxTurnRate, Math.abs(body.turnRate));
    if (body.speed < 0.7) sawSlowdown = true;
    const moved = Math.hypot(body.x - prevX, body.z - prevZ);
    if (moved > 0.004) {
      const dot = ((body.x - prevX) * Math.sin(body.yaw) + (body.z - prevZ) * Math.cos(body.yaw)) / moved;
      assert.ok(dot > 0.9, `expected heading-coupled motion, dot=${dot}`);
    }
  }
  assert.ok(sawSlowdown, 'NPC must decelerate through a sharp reversal');
  assert.ok(maxTurnRate <= NPC_MOTION.maxTurnRate + 0.05, `turnRate exceeded cap: ${maxTurnRate}`);
  assert.ok(maxYawJump <= (NPC_MOTION.maxTurnRate + 0.1) * dt, `yaw jumped too fast: ${maxYawJump}`);
  assert.ok(body.z < -4, 'NPC should smoothly complete turnaround and walk toward target');
});

test('filletRoute rounds 90-degree corners while preserving paused waypoints', () => {
  const sharp = [
    { x: 0, z: 0 },
    { x: 10, z: 0 },
    { x: 10, z: 10 },
  ];
  const smooth = filletRoute(sharp, 1.5, false);
  assert.ok(smooth.length > sharp.length);
  for (let i = 1; i < smooth.length - 1; i++) {
    const a = smooth[i - 1], b = smooth[i], c = smooth[i + 1];
    assert.ok(a && b && c);
    const v1x = b.x - a.x, v1z = b.z - a.z;
    const v2x = c.x - b.x, v2z = c.z - b.z;
    const dot = (v1x * v2x + v1z * v2z) / (Math.hypot(v1x, v1z) * Math.hypot(v2x, v2z));
    assert.ok(dot > 0.85, `corner step too sharp: dot=${dot}`);
  }
  const withPause = [{ x: 0, z: 0 }, { x: 10, z: 0, pause: 4 }, { x: 10, z: 10 }];
  assert.equal(filletRoute(withPause, 1.5, false).length, 3);
});

test('buildStrollLoop creates a continuous oval turnaround without hairpin reversals', () => {
  const loop = buildStrollLoop(0, 0, 20, 0, 0.9);
  assert.ok(loop.length >= 12);
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i], b = loop[(i + 1) % loop.length], c = loop[(i + 2) % loop.length];
    assert.ok(a && b && c);
    const v1x = b.x - a.x, v1z = b.z - a.z;
    const v2x = c.x - b.x, v2z = c.z - b.z;
    const dot = (v1x * v2x + v1z * v2z) / (Math.hypot(v1x, v1z) * Math.hypot(v2x, v2z));
    assert.ok(dot > 0.7, `loop segment bend too abrupt: dot=${dot}`);
  }
});

test('smoothTurnPose eases angular velocity from zero to peak and back to zero', () => {
  const start = smoothTurnPose(0, Math.PI, 0, 1.4);
  const mid = smoothTurnPose(0, Math.PI, 0.7, 1.4);
  const end = smoothTurnPose(0, Math.PI, 1.4, 1.4);
  assert.equal(start.turnRate, 0);
  assert.equal(end.turnRate, 0);
  assert.ok(Math.abs(mid.turnRate) > 2 && mid.pivoting);
  assert.ok(Math.abs(wrapAngle(end.yaw - Math.PI)) < 1e-5);
  const sec = turnSecondaryMotion(mid.turnRate, 1.2);
  assert.ok(sec.headYaw > 0 && sec.torsoYaw > 0 && sec.bankRoll < 0);
});

test('routeReach shrinks to the local point spacing so dense fillet points are not skipped', () => {
  const corner = filletRoute([{ x: 0, z: 0 }, { x: 6, z: 0 }, { x: 6, z: 6 }, { x: 0, z: 6 }], 0.85, true);
  assert.ok(corner.length > 8);
  for (let i = 0; i < corner.length; i++) {
    const here = corner[i];
    const next = corner[(i + 1) % corner.length];
    assert.ok(here && next);
    const gap = Math.hypot(next.x - here.x, next.z - here.z);
    assert.ok(routeReach(corner, i) <= Math.max(gap * 0.5, NPC_MOTION.minWaypointReach) + 1e-9, `reach too wide at ${i}`);
  }
  assert.equal(routeReach([{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 20, z: 0 }], 1), NPC_MOTION.waypointReach);
});

test('filletRoute leaves points marked keep untouched', () => {
  const route = filletRoute([{ x: 0, z: 0 }, { x: 4, z: 0, keep: true }, { x: 4, z: 4 }, { x: 0, z: 4 }], 0.85, true);
  assert.ok(route.some((p) => p.x === 4 && p.z === 0));
});
