import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MP_SYNC } from './mp-sync-codecs.ts';
import {
  connectOwaRealtime,
  decodeOwaState,
  encodeOwaState,
  enqueueReliableEvent,
  OWA_RT,
  owaProfile,
  parseOwaGameEvent,
  parseOwaWorld,
  type OwaGameEvent,
} from './owa-realtime.ts';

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

test('owaProfile attaches optional loadout key l within size limit while staying backwards-compatible', () => {
  const loadout = 'v1|cyan|1|gold|limo|xenon|0|12|enforcer';
  assert.deepEqual(
    owaProfile('sunset', 'lamp204', loadout),
    { paint: 'sunset', layout: 'lamp204', l: loadout },
  );
  assert.deepEqual(
    owaProfile('sunset', 'lamp204', loadout, 'coupe'),
    { paint: 'sunset', layout: 'lamp204', l: loadout },
  );
  assert.deepEqual(
    owaProfile('sunset', 'lamp204', loadout, 'supercar'),
    { paint: 'sunset', layout: 'lamp204', l: loadout, v: 'supercar' },
  );
  assert.deepEqual(
    owaProfile('sunset', '', loadout, 'ambulance'),
    { paint: 'sunset', l: loadout, v: 'ambulance' },
  );
  assert.deepEqual(owaProfile('sunset', '', loadout), { paint: 'sunset', l: loadout });
  assert.deepEqual(owaProfile('sunset', '', ''), { paint: 'sunset' });
  assert.deepEqual(
    owaProfile('sunset', '', 'x'.repeat(MP_SYNC.maxCosmeticStrLen + 1)),
    { paint: 'sunset' },
  );
});

test('OWA event parser validates throw and tdet payloads and prioritizes them as tactical combat events', () => {
  const parsedThrow = parseOwaGameEvent({
    k: 'throw',
    tk: 'frag',
    ox: 10,
    oy: 2,
    oz: 20,
    vx: 150,
    vy: -150,
    vz: 12,
    cook: 12,
  });
  assert.deepEqual(parsedThrow, {
    k: 'throw',
    tk: 'frag',
    ox: 10,
    oy: 2,
    oz: 20,
    vx: MP_SYNC.maxThrowSpeed,
    vy: -MP_SYNC.maxThrowSpeed,
    vz: 12,
    cook: MP_SYNC.maxCookSeconds,
  });
  assert.equal(parseOwaGameEvent({ k: 'throw', tk: 'invalid', ox: 0, oy: 0, oz: 0, vx: 1, vy: 1, vz: 1, cook: 0 }), null);
  assert.equal(parseOwaGameEvent({ k: 'throw', tk: 'emp', ox: Number.NaN, oy: 0, oz: 0, vx: 1, vy: 1, vz: 1, cook: 0 }), null);

  const parsedDet = parseOwaGameEvent({ k: 'tdet', tk: 'emp', x: 14, y: 1, z: -22, r: 99 });
  assert.deepEqual(parsedDet, {
    k: 'tdet',
    tk: 'emp',
    x: 14,
    y: 1,
    z: -22,
    r: MP_SYNC.maxDetonateRadius,
  });
  assert.equal(parseOwaGameEvent({ k: 'tdet', tk: 'smoke', x: 0, y: 0, z: 0, r: Number.NaN }), null);

  const queue: OwaGameEvent[] = [];
  enqueueReliableEvent(queue, { k: 'prop', p: [0, 1] }, 3);
  enqueueReliableEvent(queue, { k: 'feat', text: 'Big Air' }, 3);
  enqueueReliableEvent(queue, { k: 'prop', p: [0, 2] }, 3);
  assert.equal(
    enqueueReliableEvent(queue, { k: 'throw', tk: 'frag', ox: 1, oy: 2, oz: 3, vx: 4, vy: 5, vz: 6, cook: 0.4 }, 3),
    true,
  );
  assert.equal(
    enqueueReliableEvent(queue, { k: 'tdet', tk: 'frag', x: 5, y: 0, z: 6, r: 9.5 }, 3),
    true,
  );
  assert.deepEqual(
    queue.map((e) => e.k),
    ['throw', 'tdet', 'prop'],
  );
});

class MockRealtimeSocket {
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  static latest: MockRealtimeSocket | null = null;
  readonly url: string;
  readyState = MockRealtimeSocket.OPEN;
  readonly sent: Record<string, unknown>[] = [];
  private readonly listeners = new Map<string, ((ev: unknown) => void)[]>();

  constructor(url: string) {
    this.url = url;
    MockRealtimeSocket.latest = this;
  }

  addEventListener(type: string, fn: (ev: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  send(raw: string): void {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null) {
      this.sent.push(parsed as Record<string, unknown>);
    }
  }

  close(): void {
    this.readyState = MockRealtimeSocket.CLOSED;
  }

  emit(type: string, ev: unknown = {}): void {
    for (const fn of this.listeners.get(type) ?? []) fn(ev);
  }
}

test('connectOwaRealtime syncs optional loadout and vehicle class in profile updates within rate limits and relays throw/tdet events', () => {
  const prevWs: unknown = Reflect.get(globalThis, 'WebSocket');
  const prevWin: unknown = Reflect.get(globalThis, 'window');
  const prevPerfNow = performance.now.bind(performance);
  let fakeNow = 10_000;
  const outcomes: number[] = [];
  const receivedEvents: { readonly fromId: string; readonly event: OwaGameEvent }[] = [];

  Reflect.set(globalThis, 'WebSocket', MockRealtimeSocket);
  Reflect.set(globalThis, 'window', {
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout: () => 1,
    clearTimeout: () => {},
  });
  performance.now = () => fakeNow;

  try {
    const initialLoadout = 'v1|cyan|1|gold|limo|xenon|0|12|enforcer';
    const client = connectOwaRealtime(
      { server: 'wss://example.test/rt', ticket: 'tok-1' },
      'sunset',
      {
        onOnline() {},
        onDrop() {},
        onResident(result) { outcomes.push(result.id); },
        onEvent(fromId, _fromName, event) {
          receivedEvents.push({ fromId, event });
        },
      },
      'lamp4',
      initialLoadout,
    );
    const sock = MockRealtimeSocket.latest;
    assert.ok(sock !== null);
    sock.emit('open');
    assert.deepEqual(sock.sent[0], {
      t: 'hello',
      v: OWA_RT.version,
      ticket: 'tok-1',
      world: OWA_RT.world,
      profile: { paint: 'sunset', layout: 'lamp4', l: initialLoadout, pursuit: '1', motion: '1', cityOwner: '1', contacts: '1' },
    });

    sock.emit('message', {
      data: JSON.stringify({
        t: 'welcome',
        id: 'p1',
        players: [
          { id: 'p2', name: 'Nova', profile: { paint: 'emerald', l: 'v1|magenta|1|chrome|smoked|amber|1|25|legend', v: 'suv' }, state: [] },
          { id: 'p3', name: 'Legacy', profile: { paint: 'red' }, state: [] },
        ],
      }),
    });
    assert.equal(client.remotes.get('p2')?.paint, 'emerald');
    assert.equal(client.remotes.get('p2')?.loadout, 'v1|magenta|1|chrome|smoked|amber|1|25|legend');
    assert.equal(client.remotes.get('p2')?.vehicleKind, 'suv');
    assert.equal(client.remotes.get('p3')?.paint, 'red');
    assert.equal(client.remotes.get('p3')?.loadout, undefined);
    assert.equal(client.remotes.get('p3')?.vehicleKind, 'coupe');

    sock.emit('message', {
      data: JSON.stringify({
        t: 'profile',
        id: 'p2',
        profile: { paint: 'blue', l: 'v1|off|0|alloy|clear|warm|0|5|rookie', v: 'gt' },
      }),
    });
    assert.equal(client.remotes.get('p2')?.paint, 'blue');
    assert.equal(client.remotes.get('p2')?.loadout, 'v1|off|0|alloy|clear|warm|0|5|rookie');
    assert.equal(client.remotes.get('p2')?.vehicleKind, 'gt');

    sock.emit('message', {
      data: JSON.stringify({
        t: 'profile',
        id: 'p3',
        profile: { paint: 'red', v: 'bogus-tank' },
      }),
    });
    assert.equal(client.remotes.get('p3')?.vehicleKind, 'coupe');

    const sampleState = new Array<number>(OWA_RT.stateLen).fill(0);
    const profileMsgs = (): Record<string, unknown>[] => sock.sent.filter((m) => m['t'] === 'profile');

    client.sendState(sampleState, 'sunset', initialLoadout);
    assert.equal(profileMsgs().length, 0);

    client.sendState(sampleState, 'sunset');
    assert.equal(profileMsgs().length, 0);

    const updatedLoadout = 'v1|amber|1|gold|limo|xenon|1|13|enforcer';
    client.sendState(sampleState, 'sunset', updatedLoadout);
    assert.equal(profileMsgs().length, 1);
    assert.deepEqual(profileMsgs()[0], {
      t: 'profile',
      profile: { paint: 'sunset', layout: 'lamp4', l: updatedLoadout },
    });

    client.sendState(sampleState, 'sunset', updatedLoadout);
    assert.equal(profileMsgs().length, 1);

    fakeNow += 200;
    client.sendState(sampleState, 'midnight', updatedLoadout, 'gt');
    assert.equal(profileMsgs().length, 1);

    fakeNow += 200;
    client.sendState(sampleState, 'midnight', updatedLoadout, 'supercar');
    assert.equal(profileMsgs().length, 1);

    fakeNow = 10_000 + OWA_RT.profileMinIntervalMs;
    client.sendState(sampleState, 'midnight', updatedLoadout, 'supercar');
    assert.equal(profileMsgs().length, 2);
    assert.deepEqual(profileMsgs()[1], {
      t: 'profile',
      profile: { paint: 'midnight', layout: 'lamp4', l: updatedLoadout, v: 'supercar' },
    });

    fakeNow += OWA_RT.profileMinIntervalMs * 2;
    client.sendState(sampleState, 'midnight', updatedLoadout, 'supercar');
    assert.equal(profileMsgs().length, 2);

    client.sendState(sampleState, 'midnight', updatedLoadout, 'coupe');
    assert.equal(profileMsgs().length, 3);
    assert.deepEqual(profileMsgs()[2], {
      t: 'profile',
      profile: { paint: 'midnight', layout: 'lamp4', l: updatedLoadout },
    });

    assert.equal(
      client.sendEvent({ k: 'throw', tk: 'frag', ox: 1.234, oy: 2.345, oz: -3.456, vx: 12.345, vy: 5.1, vz: -9.876, cook: 0.456 }),
      true,
    );
    assert.equal(
      client.sendEvent({ k: 'tdet', tk: 'emp', x: 8.888, y: 1.111, z: -4.444, r: 11.5 }),
      true,
    );
    const sentEvents = sock.sent.filter((m) => m['t'] === 'event');
    assert.deepEqual(sentEvents[0], {
      t: 'event',
      e: { k: 'throw', tk: 'frag', ox: 1.23, oy: 2.35, oz: -3.46, vx: 12.35, vy: 5.1, vz: -9.88, cook: 0.46 },
    });
    assert.deepEqual(sentEvents[1], {
      t: 'event',
      e: { k: 'tdet', tk: 'emp', x: 8.89, y: 1.11, z: -4.44, r: 11.5 },
    });

    sock.emit('message', {
      data: JSON.stringify({
        t: 'event',
        from: 'p2',
        e: { k: 'throw', tk: 'smoke', ox: 5, oy: 2, oz: 6, vx: 10, vy: 4, vz: 8, cook: 0.2 },
      }),
    });
    sock.emit('message', {
      data: JSON.stringify({
        t: 'event',
        from: 'p2',
        e: { k: 'tdet', tk: 'smoke', x: 15, y: 0, z: 14, r: 7.2 },
      }),
    });
    const report = { k: 'shot', w: 'ar', resident: 12, ox: 0, oy: 1, oz: 0, tx: 2, ty: 1, tz: 3, hs: 0, imp: 'a' } as const;
    assert.equal(client.sendEvent(report), true);
    assert.deepEqual(sock.sent.at(-1), { t: 'event', e: report });
    for (const message of [
      { t: 'event', from: 'p2', e: { k: 'resident', result: [5, 2] } },
      { t: 'resident', layout: 'other', result: [9, 2] },
      { t: 'resident', layout: 'lamp4', result: [12, 2] },
    ]) sock.emit('message', { data: JSON.stringify(message) });
    assert.deepEqual(outcomes, [12]);
    assert.equal(receivedEvents.length, 2);
    assert.equal(receivedEvents[0]?.event.k, 'throw');
    assert.equal(receivedEvents[1]?.event.k, 'tdet');

    client.close();
  } finally {
    performance.now = prevPerfNow;
    if (prevWs === undefined) Reflect.deleteProperty(globalThis, 'WebSocket');
    else Reflect.set(globalThis, 'WebSocket', prevWs);
    if (prevWin === undefined) Reflect.deleteProperty(globalThis, 'window');
    else Reflect.set(globalThis, 'window', prevWin);
  }
});

test('connectOwaRealtime measures handshake RTT, suppresses idle state spam, and drops blackholed sockets', () => {
  const prevWs: unknown = Reflect.get(globalThis, 'WebSocket');
  const prevWin: unknown = Reflect.get(globalThis, 'window');
  const prevPerfNow = performance.now.bind(performance);
  let fakeNow = 20_000;
  let drainFn: (() => void) | null = null;
  const dropCodes: number[] = [];

  Reflect.set(globalThis, 'WebSocket', MockRealtimeSocket);
  Reflect.set(globalThis, 'window', {
    setInterval: (fn: () => void) => {
      drainFn = fn;
      return 1;
    },
    clearInterval: () => {},
    setTimeout: () => 1,
    clearTimeout: () => {},
  });
  performance.now = () => fakeNow;

  try {
    const client = connectOwaRealtime(
      { server: 'wss://example.test/rt', ticket: 'tok-rtt' },
      'cobalt',
      {
        onOnline() {},
        onDrop(code) { dropCodes.push(code); },
      },
    );
    const sock = MockRealtimeSocket.latest;
    assert.ok(sock !== null);
    sock.emit('open');
    fakeNow += 140;
    sock.emit('message', { data: JSON.stringify({ t: 'welcome', id: 'p1', players: [] }) });
    assert.equal(client.rttMs, 140);

    const parked = [10, 0, 20, 0, 0, 100, 50, 1, 1, 0, -1, 0, 0, 0];
    client.sendState(parked, 'cobalt');
    const stateMsgs = (): Record<string, unknown>[] => sock.sent.filter((m) => m['t'] === 'state');
    assert.equal(stateMsgs().length, 1);

    fakeNow += 200;
    client.sendState([10.01, 0.01, 20.01, 0, 0, 100, 50, 1, 1, 0, -1, 0, 0, 0], 'cobalt');
    assert.equal(stateMsgs().length, 1, 'parked micro-jitter must not transmit redundant state frames');

    fakeNow += OWA_RT.staleSocketMs;
    if (drainFn) (drainFn as () => void)();
    assert.equal(dropCodes.length, 1, 'unacknowledged socket past staleSocketMs must trigger drop');
    assert.equal(client.connected, false);
  } finally {
    performance.now = prevPerfNow;
    if (prevWs === undefined) Reflect.deleteProperty(globalThis, 'WebSocket');
    else Reflect.set(globalThis, 'WebSocket', prevWs);
    if (prevWin === undefined) Reflect.deleteProperty(globalThis, 'window');
    else Reflect.set(globalThis, 'window', prevWin);
  }
});
