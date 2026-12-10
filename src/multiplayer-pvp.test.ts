import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlayerState } from '../sim/player.ts';
import { checkRemoteShotHit } from './multiplayer-pvp.ts';
import type { RemoteActorView } from './net-session.ts';

function makeRemote(overrides: Partial<RemoteActorView> = {}): RemoteActorView {
  const player = createPlayerState(0, 0, 12, Math.PI);
  return {
    id: 6001,
    owaId: 'peer-2',
    name: 'Rival',
    player,
    vehicleId: null,
    driving: false,
    speed: 0,
    paint: 'red',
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

test('remote PvP hit detection scores headshots on foot, car hits while driving, and respects wall occlusion', () => {
  const foot = makeRemote();
  const headHit = checkRemoteShotHit({ x: 0, y: 1.62, z: 0 }, { x: 0, y: 0, z: 1 }, 40, 'ar', 'rare', [foot]);
  assert.ok(headHit);
  assert.equal(headHit.headshot, true);
  assert.equal(headHit.driving, false);
  assert.ok(headHit.damage > 30);

  const occluded = checkRemoteShotHit({ x: 0, y: 1.62, z: 0 }, { x: 0, y: 0, z: 1 }, 6, 'ar', 'rare', [foot]);
  assert.equal(occluded, null, 'shots stopped by a nearer wall cannot hit a remote player behind it');

  const driver = makeRemote({ driving: true, vehicleId: 6001 });
  const carHit = checkRemoteShotHit({ x: 0, y: 0.7, z: 0 }, { x: 0, y: 0, z: 1 }, 40, 'ar', 'rare', [driver]);
  assert.ok(carHit);
  assert.equal(carHit.driving, true);
  assert.ok(carHit.damage >= 4);
});
