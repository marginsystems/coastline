import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlayerState } from '../sim/player.ts';
import { blendAngle, formatPeerChangeFeed, NET_BLEND, stepRemotePose, type RemoteActorView, type RemotePoseSample } from './net-session.ts';

function makeSample(overrides: Partial<RemotePoseSample> = {}): RemotePoseSample {
  return {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    hp: 100,
    shield: 50,
    alive: true,
    driving: true,
    speed: 18,
    paint: 'cobalt',
    weapon: 'ar',
    crouched: false,
    ads: false,
    reloading: false,
    reloadProgress: 0,
    ragdoll: false,
    hammerActive: false,
    steer: 0,
    kills: 0,
    ...overrides,
  };
}

function makeView(initial: RemotePoseSample): RemoteActorView {
  const player = createPlayerState(initial.x, initial.y, initial.z, initial.yaw);
  player.pitch = initial.pitch;
  return {
    id: 6001,
    owaId: 'peer-1',
    name: 'Skylar',
    player,
    vehicleId: initial.driving ? 6001 : null,
    driving: initial.driving,
    speed: initial.speed,
    paint: initial.paint,
    weapon: initial.weapon,
    crouched: initial.crouched,
    ads: initial.ads,
    reloading: initial.reloading,
    reloadProgress: initial.reloadProgress,
    ragdoll: initial.ragdoll,
    hammerActive: initial.hammerActive,
    steer: initial.steer,
    kills: initial.kills,
  };
}

test('blendAngle takes the shortest arc across the ±PI seam without spinning backward', () => {
  const forward = blendAngle(3.0, -3.0, 0.25);
  assert.ok(forward > 3.0 && forward < Math.PI, `expected smooth crossing toward +PI, got ${forward}`);

  const backward = blendAngle(-3.0, 3.0, 0.25);
  assert.ok(backward < -3.0 && backward > -Math.PI, `expected smooth crossing toward -PI, got ${backward}`);

  assert.ok(Math.abs(blendAngle(1.2, -0.4, 0) - 1.2) < 1e-9);
  assert.ok(Math.abs(blendAngle(1.2, -0.4, 1) - -0.4) < 1e-9);
});

test('stepRemotePose smoothly interpolates yaw, pitch, and steer while snapping on teleports and mode switches', () => {
  const start = makeSample({ x: 10, z: 20, yaw: 3.05, pitch: -0.2, steer: -0.4, driving: true });
  const view = makeView(start);

  stepRemotePose(view, makeSample({ x: 12, z: 22, yaw: -3.05, pitch: 0.2, steer: 0.4, driving: true }), 0.05, 0.25);
  assert.ok(Math.abs(view.player.x - 10.5) < 1e-6);
  assert.ok(view.player.yaw > 3.05 && view.player.yaw < Math.PI, `expected shortest-arc yaw blend, got ${view.player.yaw}`);
  assert.ok(Math.abs(view.player.pitch - -0.1) < 1e-6);
  assert.ok(Math.abs(view.steer - -0.2) < 1e-6);

  stepRemotePose(view, makeSample({ x: 12, z: 22, yaw: -3.05, pitch: 0.2, steer: 0, driving: false }), 0.05, 0.25);
  assert.equal(view.steer, 0, 'switching from driving to on-foot should snap steer immediately');
  assert.equal(view.vehicleId, null);

  const jumpDist = Math.sqrt(NET_BLEND.snapDistSq) + 5;
  stepRemotePose(view, makeSample({ x: 12 + jumpDist, z: 22, yaw: 0.9, pitch: 0.35, steer: 0.6, driving: true }), 0.05, 0.25);
  assert.equal(view.player.x, 12 + jumpDist);
  assert.ok(Math.abs(view.player.yaw - 0.9) < 1e-6);
  assert.ok(Math.abs(view.player.pitch - 0.35) < 1e-6);
  assert.equal(view.steer, 0.6);

  stepRemotePose(view, makeSample({ x: 20, y: 0, z: 30, alive: false, driving: false }), 0.05, 1);
  stepRemotePose(view, makeSample({ x: 28, y: 0, z: 34, alive: true, driving: false }), 0.05, 0.25);
  assert.equal(view.player.x, 28, 'nearby respawn must snap immediately instead of gliding from corpse');
  assert.equal(view.player.z, 34);
  assert.equal(view.player.vx, 0);
  assert.equal(view.player.vz, 0);

  stepRemotePose(view, makeSample({ x: 28, y: NET_BLEND.snapDy + 2, z: 34, alive: true, driving: false }), 0.05, 0.25);
  assert.equal(view.player.y, NET_BLEND.snapDy + 2, 'large vertical teleport must snap immediately');
});

test('formatPeerChangeFeed formats clean Malibu join and leave feed messages with fallback name', () => {
  assert.equal(formatPeerChangeFeed('Alex', true), 'Alex joined Malibu');
  assert.equal(formatPeerChangeFeed('Alex', false), 'Alex left Malibu');
  assert.equal(formatPeerChangeFeed('  Maya  ', true), 'Maya joined Malibu');
  assert.equal(formatPeerChangeFeed('   ', false), 'Driver left Malibu');
});

test('remote falls count down to the recovery pose and end when the peer stands', () => {
  const sample = makeSample({ driving: false, ragdoll: true, ejected: true, fallRemaining: 2.5 });
  const view = makeView(sample);
  stepRemotePose(view, sample, 0.02, 1);
  assert.ok(view.player.ragdoll?.ejected);
  assert.equal(view.player.ragdoll.timer, 2.5);
  stepRemotePose(view, { ...sample, fallRemaining: 0.45 }, 0.02, 1);
  assert.equal(view.player.ragdoll.timer, 0.45);
  stepRemotePose(view, { ...sample, fallRemaining: undefined }, 0.05, 1);
  assert.equal(view.player.ragdoll.timer, 0.4);
  stepRemotePose(view, { ...sample, ragdoll: false }, 0.05, 1);
  assert.equal(view.player.ragdoll, null);
});
