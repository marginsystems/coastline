import assert from 'node:assert/strict';
import { test } from 'node:test';
import { owaProfile, decodeOwaState, encodeOwaState, enqueueReliableEvent, OWA_RT, parseOwaGameEvent, parseOwaWorld, type OwaGameEvent } from './owa-realtime.ts';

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

  const partial = decodeOwaState([0, 0, 0, 0, 0, 100, 50, 1, 0, 0]);
  assert.equal(partial.weapon, null, 'missing weapon slot must decode to null, not AR');
});

test('OWA event parser validates shot, hit, ram, kill, build and drop payloads, clamps velocity, and rejects malformed frames', () => {
  assert.deepEqual(
    parseOwaGameEvent({ k: 'hit', to: 'p2', d: 42, hs: 1, w: 'ar', fx: 1, fz: 2 }),
    { k: 'hit', to: 'p2', d: 42, hs: 1, w: 'ar', fx: 1, fz: 2 },
  );
  assert.deepEqual(
    parseOwaGameEvent({ k: 'badd', bk: 'wall', x: 3.2, y: 0, z: 224, yaw: 0 }),
    { k: 'badd', bk: 'wall', x: 3.2, y: 0, z: 224, yaw: 0 },
  );
  assert.deepEqual(
    parseOwaGameEvent({ k: 'bbreak', bk: 'wall', x: 3.2, y: 0, z: 224, yaw: 1.57 }),
    { k: 'bbreak', bk: 'wall', x: 3.2, y: 0, z: 224, yaw: 1.57 },
  );
  const clampedRam = parseOwaGameEvent({ k: 'ram', to: 'p2', d: 999, vx: 999, vy: 999, vz: -999, fx: 0, fz: 0 });
  assert.deepEqual(clampedRam, {
    k: 'ram',
    to: 'p2',
    d: OWA_RT.maxRamDamage,
    vx: OWA_RT.maxRamHorizSpeed,
    vy: OWA_RT.maxRamUpSpeed,
    vz: -OWA_RT.maxRamHorizSpeed,
    fx: 0,
    fz: 0,
  });
  assert.deepEqual(parseOwaGameEvent({ k: 'horn', x: 10.5, z: 220.25 }), { k: 'horn', x: 10.5, z: 220.25 });
  assert.equal(parseOwaGameEvent({ k: 'horn', x: Number.NaN, z: 0 }), null);
  assert.deepEqual(parseOwaGameEvent({ k: 'boom', x: 12.5, y: 3, z: -40.25 }), { k: 'boom', x: 12.5, y: 3, z: -40.25 });
  assert.equal(parseOwaGameEvent({ k: 'boom', x: 1, y: 'up', z: 0 }), null);
  assert.deepEqual(parseOwaGameEvent({ k: 'feat', text: '214 km/h at PCH ★★★\n\x07' }), { k: 'feat', text: '214 km/h at PCH ★★★' });
  assert.equal(parseOwaGameEvent({ k: 'feat', text: '   \n  ' }), null);
  assert.equal(parseOwaGameEvent({ k: 'hit', to: 'p2', d: Number.NaN, hs: 0, w: 'ar', fx: 0, fz: 0 }), null);
  assert.equal(parseOwaGameEvent({ k: 'unknown' }), null);
});

test('prop events and world baselines keep only short finite number rows', () => {
  assert.deepEqual(parseOwaGameEvent({ k: 'prop', p: [0, 3, 0.5, -0.5, 2, 0.4, 0] }), { k: 'prop', p: [0, 3, 0.5, -0.5, 2, 0.4, 0] });
  assert.equal(parseOwaGameEvent({ k: 'prop', p: [0] }), null);
  assert.equal(parseOwaGameEvent({ k: 'prop', p: [0, 1, Number.NaN] }), null);
  assert.equal(parseOwaGameEvent({ k: 'prop', p: new Array(OWA_RT.maxPropNums + 1).fill(1) }), null);
  const world = parseOwaWorld({ t: 'world', layout: 'lamp4.hydrant2', props: [[0, 1, 1, 0, 2, 0.4, 0.9], 'bad', [5, 2, -1, 0.3]] });
  assert.deepEqual(world, { layout: 'lamp4.hydrant2', props: [[0, 1, 1, 0, 2, 0.4, 0.9], [5, 2, -1, 0.3]] });
  assert.equal(parseOwaWorld({ t: 'world', layout: 7, props: [] }), null);
});

test('enqueueReliableEvent prioritizes combat events ahead of prop/feat traffic and evicts low-priority events when full', () => {
  const queue: OwaGameEvent[] = [];
  assert.equal(enqueueReliableEvent(queue, { k: 'prop', p: [0, 1] }, 3), true);
  assert.equal(enqueueReliableEvent(queue, { k: 'prop', p: [0, 2] }, 3), true);
  assert.equal(enqueueReliableEvent(queue, { k: 'feat', text: 'Big Air' }, 3), true);
  assert.equal(enqueueReliableEvent(queue, { k: 'prop', p: [0, 3] }, 3), false, 'full queue drops extra low-priority prop');

  const hit: OwaGameEvent = { k: 'hit', to: 'p2', d: 28, hs: 0, w: 'ar', fx: 0, fz: 0 };
  const kill: OwaGameEvent = { k: 'kill', by: 'p1', byName: 'Alex', w: 'Assault Rifle' };
  assert.equal(enqueueReliableEvent(queue, hit, 3), true, 'high-priority hit evicts oldest prop and jumps ahead');
  assert.equal(enqueueReliableEvent(queue, kill, 3), true, 'high-priority kill preserves combat FIFO behind hit');
  assert.deepEqual(
    queue.map((e) => e.k),
    ['hit', 'kill', 'feat'],
  );

  const boom: OwaGameEvent = { k: 'boom', x: 1, y: 0, z: 2 };
  assert.equal(enqueueReliableEvent(queue, boom, 3), true);
  assert.deepEqual(
    queue.map((e) => e.k),
    ['hit', 'kill', 'boom'],
  );
  assert.equal(enqueueReliableEvent(queue, hit, 3), false, 'full high-priority queue refuses overflow cleanly');
});

test('the packed fall countdown and ejection survive float32 transport without colliding with recovery or reload', () => {
  for (const remaining of [2.55, 0.55, 0]) {
    const data = encodeOwaState({
      x: 0, y: 0, z: 0, yaw: 0, pitch: 0, hp: 100, shield: 0, alive: true, driving: false, speed: 0, paint: 'red',
      ragdoll: true, fallRemaining: remaining, ejected: true, recovery: 2.5, reloadProgress: 0.5,
    });
    const pose = decodeOwaState(Array.from(new Float32Array(data)));
    assert.equal(data.length, 14);
    assert.equal(pose.recovery, 2.5);
    assert.equal(pose.ejected, true);
    assert.equal(pose.fallRemaining, remaining);
    assert.equal(pose.steerOrReload, 0.5);
  }
});

test('the profile names the prop layout so a world server can tell which map a client runs', () => {
  assert.deepEqual(owaProfile('cobalt', 'lamp204.loose8375'), { paint: 'cobalt', layout: 'lamp204.loose8375' });
  assert.deepEqual(owaProfile('cobalt', ''), { paint: 'cobalt' });
  assert.deepEqual(owaProfile('cobalt', 'x'.repeat(OWA_RT.maxProfileLayoutLen + 1)), { paint: 'cobalt' });
});

test('bench progress travels in the existing pose packet without starting a gesture', () => {
  for (const bench of [0, 0.5, 1]) {
    const encoded = encodeOwaState({
      x: 0, y: 0, z: 0, yaw: 1, pitch: 0, hp: 100, shield: 0, alive: true, driving: false,
      speed: 0, paint: 'cobalt', weapon: null, crouched: false, ads: false, reloading: false,
      ragdoll: false, hammerActive: false, bench, kills: 0,
    });
    const decoded = decodeOwaState(Array.from(new Float32Array(encoded)));
    assert.equal(decoded.gesture, null);
    assert.equal(decoded.bench, bench);
    assert.equal(decoded.ragdoll, false);
  }
});
