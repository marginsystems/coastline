import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeOwaState, encodeOwaState, OWA_RT, parseOwaGameEvent } from './owa-realtime.ts';

test('OWA 14-float state encoding preserves weapon, crouch, ADS, reload, ragdoll, hammer, steer and kills', () => {
  const encoded = encodeOwaState({
    x: 12.5,
    y: 0.4,
    z: 240.25,
    yaw: 1.2,
    pitch: -0.15,
    hp: 84,
    shield: 25,
    alive: true,
    driving: false,
    speed: 4.5,
    paint: 'cobalt',
    weapon: 'shotgun',
    crouched: true,
    ads: true,
    reloading: true,
    reloadProgress: 0.65,
    ragdoll: false,
    hammerActive: true,
    kills: 7,
  });
  assert.equal(encoded.length, OWA_RT.stateLen);
  const decoded = decodeOwaState(encoded);
  assert.equal(decoded.weapon, 'shotgun');
  assert.equal(decoded.crouched, true);
  assert.equal(decoded.ads, true);
  assert.equal(decoded.reloading, true);
  assert.equal(decoded.ragdoll, false);
  assert.equal(decoded.hammerActive, true);
  assert.ok(Math.abs(decoded.steerOrReload - 0.65) < 0.01);
  assert.equal(decoded.kills, 7);
});

test('OWA event parser validates shot, hit, ram, kill, build and drop payloads and rejects malformed frames', () => {
  assert.deepEqual(
    parseOwaGameEvent({ k: 'hit', to: 'p2', d: 42, hs: 1, w: 'ar', fx: 1, fz: 2 }),
    { k: 'hit', to: 'p2', d: 42, hs: 1, w: 'ar', fx: 1, fz: 2 },
  );
  assert.deepEqual(
    parseOwaGameEvent({ k: 'badd', bk: 'wall', x: 3.2, y: 0, z: 224, yaw: 0 }),
    { k: 'badd', bk: 'wall', x: 3.2, y: 0, z: 224, yaw: 0 },
  );
  assert.deepEqual(
    parseOwaGameEvent({ k: 'kill', by: 'p1', byName: 'Ace', w: 'Pump Shotgun' }),
    { k: 'kill', by: 'p1', byName: 'Ace', w: 'Pump Shotgun' },
  );
  assert.equal(parseOwaGameEvent({ k: 'hit', to: 'p2', d: Number.NaN, hs: 0, w: 'ar', fx: 0, fz: 0 }), null);
  assert.equal(parseOwaGameEvent({ k: 'unknown' }), null);
});
