import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wrapAngle } from '../sim/math.ts';
import { createRemoteInterpTrack, REMOTE_INTERP, stepRemoteInterp, type RemoteInterpSample } from './remote-interp.ts';

function sample(overrides: Partial<RemoteInterpSample> = {}): RemoteInterpSample {
  return {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    speed: 40,
    driving: true,
    alive: true,
    seq: 1,
    serverTimeMs: 1000,
    recvTimeMs: 1050,
    ...overrides,
  };
}

test('curved dead-reckoning with critically damped tracking eliminates steady-state lag and stays smooth across 150 ms latency', () => {
  const rttMs = 150;
  const transitMs = rttMs;
  const speed = 45;
  const dt = 1 / 60;
  const baseMs = 2000;
  let seq = 1;
  let latest = sample({ z: 0, speed, seq, serverTimeMs: baseMs, recvTimeMs: baseMs + transitMs });
  const track = createRemoteInterpTrack(latest);

  const errors: number[] = [];
  let prevX = track.renderX;
  let prevZ = track.renderZ;
  let prevVx = track.renderVx;
  let prevVz = track.renderVz;
  let maxStepAccel = 0;

  for (let f = 1; f <= 180; f++) {
    const elapsedSec = f * dt;
    const nowMs = baseMs + transitMs + elapsedSec * 1000;
    const trueZ = speed * (elapsedSec + transitMs / 1000);
    if (f % 4 === 0) {
      const sentSec = elapsedSec;
      seq += 1;
      latest = sample({
        z: speed * sentSec,
        speed,
        seq,
        serverTimeMs: baseMs + sentSec * 1000,
        recvTimeMs: nowMs,
      });
    }
    const out = stepRemoteInterp(track, latest, nowMs, dt, rttMs);
    assert.equal(out.snapped, false);
    if (f > 30) {
      errors.push(Math.abs(out.z - trueZ));
      const rvx = (out.x - prevX) / dt;
      const rvz = (out.z - prevZ) / dt;
      maxStepAccel = Math.max(maxStepAccel, Math.hypot(rvx - prevVx, rvz - prevVz) / dt);
      prevVx = rvx;
      prevVz = rvz;
    } else {
      prevVx = (out.x - prevX) / dt;
      prevVz = (out.z - prevZ) / dt;
    }
    prevX = out.x;
    prevZ = out.z;
  }

  const meanErr = errors.reduce((a, b) => a + b, 0) / errors.length;
  assert.ok(meanErr < 2.2, `expected low mean tracking error under 150 ms RTT, got ${meanErr.toFixed(2)} m`);
  assert.ok(maxStepAccel < 60, `expected smooth C1 tracking without spikes, got ${maxStepAccel.toFixed(1)} m/s^2`);
});

test('curved extrapolation follows sweeping corners accurately and snaps cleanly on respawn or huge teleport', () => {
  const speed = 35;
  const yawRate = 1.0;
  const dt = 1 / 60;
  let trueX = 0;
  let trueZ = 0;
  let trueYaw = 0;
  let seq = 1;
  let latest = sample({ x: 0, z: 0, yaw: 0, speed, seq, serverTimeMs: 0, recvTimeMs: 25 });
  const track = createRemoteInterpTrack(latest);

  const yawErrors: number[] = [];
  for (let f = 1; f <= 120; f++) {
    const nowMs = f * (1000 / 60);
    trueYaw = wrapAngle(trueYaw + yawRate * dt);
    trueX += Math.sin(trueYaw) * speed * dt;
    trueZ += Math.cos(trueYaw) * speed * dt;
    if (f % 3 === 0) {
      seq += 1;
      latest = sample({
        x: trueX,
        z: trueZ,
        yaw: trueYaw,
        speed,
        seq,
        serverTimeMs: nowMs,
        recvTimeMs: nowMs,
      });
    }
    const out = stepRemoteInterp(track, latest, nowMs, dt, 50);
    if (f > 20) yawErrors.push(Math.abs(wrapAngle(out.yaw - trueYaw)) * (180 / Math.PI));
  }
  const meanYawDeg = yawErrors.reduce((a, b) => a + b, 0) / yawErrors.length;
  assert.ok(meanYawDeg < 4.5, `expected tight curved yaw tracking, got ${meanYawDeg.toFixed(2)} deg`);

  const dead = stepRemoteInterp(
    track,
    sample({ x: trueX, z: trueZ, yaw: trueYaw, speed: 0, driving: false, alive: false, seq: ++seq, serverTimeMs: 2100, recvTimeMs: 2100 }),
    2100,
    dt,
    50,
  );
  assert.equal(dead.snapped, false);

  const respawn = stepRemoteInterp(
    track,
    sample({ x: trueX + 8, z: trueZ + 8, yaw: 0.4, speed: 0, driving: false, alive: true, seq: ++seq, serverTimeMs: 2200, recvTimeMs: 2200 }),
    2200,
    dt,
    50,
  );
  assert.equal(respawn.snapped, true);
  assert.equal(respawn.x, trueX + 8);
  assert.equal(respawn.vx, 0);

  const hugeTeleport = stepRemoteInterp(
    track,
    sample({ x: trueX + REMOTE_INTERP.maxSnapDist + 20, z: trueZ, yaw: 0, speed: 0, driving: false, alive: true, seq: ++seq, serverTimeMs: 2300, recvTimeMs: 2300 }),
    2300,
    dt,
    50,
  );
  assert.equal(hugeTeleport.snapped, true);

  const brakeTrack = createRemoteInterpTrack(sample({ z: 0, speed: 30, seq: 1, serverTimeMs: 1000, recvTimeMs: 1050 }));
  const cruiseOut = stepRemoteInterp(brakeTrack, sample({ z: 3, speed: 30, seq: 2, serverTimeMs: 1100, recvTimeMs: 1150 }), 1150, dt, 50);
  assert.equal(cruiseOut.braking, false);
  const brakingOut = stepRemoteInterp(brakeTrack, sample({ z: 5.5, speed: 24, seq: 3, serverTimeMs: 1200, recvTimeMs: 1250 }), 1250, dt, 50);
  assert.equal(brakingOut.braking, true, 'sharp deceleration must illuminate remote brake lights');
  const accelOut = stepRemoteInterp(brakeTrack, sample({ z: 8.5, speed: 28, seq: 4, serverTimeMs: 1300, recvTimeMs: 1350 }), 1350, dt, 50);
  assert.equal(accelOut.braking, false, 're-accelerating clears remote brake lights immediately');
});

test('remote steering anticipates a bend while stationary wheels cannot rotate the body', () => {
  for (const speed of [0, 12]) {
    const pose = sample({ speed, steer: 0.32, wheelbase: 2.8 });
    const track = createRemoteInterpTrack(pose);
    const out = stepRemoteInterp(track, pose, 1100, 1 / 60, 80);
    if (speed === 0) assert.equal(out.yaw, 0);
    else assert.ok(out.yaw > 0 && out.x > 0);
  }
});

test('late forward samples cannot pull a rolling car backwards and true reversing still works', () => {
  const track = createRemoteInterpTrack(sample());
  for (let i = 1; i <= 20; i++) stepRemoteInterp(track, sample(), 1050 + i * 16, 0.016, 50);
  const late = sample({seq:2, z:2, serverTimeMs:1050, recvTimeMs:1380});
  const before = track.renderZ;
  for (let i = 0; i < 10; i++) {
    const previous = track.renderZ;
    assert.ok(stepRemoteInterp(track, late, 1380 + i * 16, 0.016, 50).z >= previous);
  }
  const reverse = sample({seq:3, z:0, serverTimeMs:1100, recvTimeMs:1540});
  for (let i = 0; i < 16; i++) stepRemoteInterp(track, reverse, 1540 + i * 16, 0.016, 50);
  assert.ok(track.renderZ < before);
});
