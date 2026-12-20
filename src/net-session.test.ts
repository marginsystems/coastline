import assert from 'node:assert/strict';
import { mock, test, type TestContext } from 'node:test';
import { CLOSE, RECONNECT } from '../net/reconnect.ts';
import { createPlayerState } from '../sim/player.ts';
import { blendAngle, createNetSession, formatPeerChangeFeed, NET_BLEND, NET_STATUS, stepRemotePose, type RemoteActorView, type RemotePoseSample } from './net-session.ts';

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

type SocketListener = (event: { readonly data?: string; readonly code?: number }) => void;

class FakeSocket {
  static readonly OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 1;
  readonly sent: string[] = [];
  readonly url: string;
  private readonly listeners = new Map<string, SocketListener[]>();
  constructor(url: string) {
    this.url = url;
    FakeSocket.all.push(this);
  }
  addEventListener(type: string, listener: SocketListener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  emit(type: string, event: { readonly data?: string; readonly code?: number } = {}): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
  send(text: string): void {
    this.sent.push(text);
  }
  close(): void {
    this.drop(1005);
  }
  drop(code: number): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.emit('close', { code });
  }
  welcome(id: string, players: readonly unknown[] = []): void {
    this.emit('open');
    this.emit('message', { data: JSON.stringify({ t: 'welcome', id, room: 'coastline/malibu', tickMs: 50, players }) });
  }
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

async function startOnline(t: TestContext) {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
  const random = mock.method(Math, 'random', () => 0);
  const before = { window: Object.getOwnPropertyDescriptor(globalThis, 'window'), socket: Object.getOwnPropertyDescriptor(globalThis, 'WebSocket') };
  FakeSocket.all = [];
  let tickets = 0;
  const desk = { open: true, silent: false, get issued() { return tickets; } };
  const session = async (): Promise<unknown> => desk.silent ? new Promise(() => undefined) : (desk.open ? { server: 'wss://rt.test/v1/coastline-world', ticket: `t${++tickets}` } : null);
  const fakeWindow = {
    location: { hostname: 'coastline.openwebarcade.com' },
    OWA: { realtime: { session } },
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
    clearTimeout: (id: NodeJS.Timeout) => clearTimeout(id),
    setInterval: (run: () => void, ms: number) => setInterval(run, ms),
    clearInterval: (id: NodeJS.Timeout) => clearInterval(id),
  };
  Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true });
  Object.defineProperty(globalThis, 'WebSocket', { value: FakeSocket, configurable: true });
  t.after(() => {
    net.disconnect();
    mock.timers.reset();
    random.mock.restore();
    for (const [key, was] of [['window', before.window], ['WebSocket', before.socket]] as const) {
      if (was) Object.defineProperty(globalThis, key, was);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  const labels: string[] = [];
  const welcomes: number[] = [];
  const net = createNetSession(null, 'Driver', (label) => labels.push(label), (slot) => welcomes.push(slot));
  const last = (): FakeSocket => {
    const socket = FakeSocket.all.at(-1);
    assert.ok(socket);
    return socket;
  };
  const after = async (ms: number): Promise<void> => {
    mock.timers.tick(ms);
    await settle();
  };
  await settle();
  last().welcome('1', [{ id: '9', name: 'Maya', profile: {}, state: [] }]);
  assert.equal(net.state, 'online');
  return { net, labels, welcomes, desk, last, after };
}

test('a dropped connection comes back by itself, keeps the car where it is and reports each state once', async (t) => {
  const game = await startOnline(t);
  await game.after(RECONNECT.ticketReuseMs);
  game.last().drop(1006);
  assert.equal(game.net.state, 'connecting');
  assert.equal(game.net.statusLabel, NET_STATUS.reconnecting);
  assert.equal(FakeSocket.all.length, 1, 'the retry waits for the backoff');
  await game.after(RECONNECT.firstDelayMs);
  assert.equal(FakeSocket.all.length, 2);
  game.last().welcome('2', [{ id: '9', name: 'Maya', profile: {}, state: [] }]);
  assert.equal(game.net.state, 'online');
  assert.equal(game.desk.issued, 2, 'an old ticket is replaced');
  assert.deepEqual(game.welcomes, [11], 'only the first join may move the spawn');
  const online = 'ONLINE · 2 PLAYERS · CLICK TO LEAVE';
  assert.deepEqual(game.labels.filter((label, i) => label !== game.labels[i - 1]), [NET_STATUS.connecting, online, NET_STATUS.reconnecting, online]);
});

test('retries back off through failed sockets and missing tickets until the server answers', async (t) => {
  const game = await startOnline(t);
  game.last().drop(1006);
  await game.after(RECONNECT.firstDelayMs);
  game.last().drop(1006);
  await game.after(RECONNECT.firstDelayMs);
  assert.equal(FakeSocket.all.length, 2, 'the second wait is longer');
  await game.after(RECONNECT.firstDelayMs);
  assert.equal(FakeSocket.all.length, 3);
  assert.equal(game.desk.issued, 1, 'a fresh ticket is reused');
  game.desk.open = false;
  game.last().drop(CLOSE.expired);
  await game.after(RECONNECT.firstDelayMs * 4);
  assert.equal(FakeSocket.all.length, 3);
  assert.equal(game.net.state, 'connecting');
  game.desk.open = true;
  await game.after(RECONNECT.firstDelayMs * 8);
  assert.equal(FakeSocket.all.length, 4);
  assert.equal(game.desk.issued, 2);
  game.last().welcome('5');
  assert.equal(game.net.state, 'online');
});

test('a socket that never gets welcomed counts as a drop', async (t) => {
  const game = await startOnline(t);
  game.last().drop(1006);
  await game.after(RECONNECT.firstDelayMs);
  await game.after(10_000);
  assert.equal(game.net.state, 'connecting');
  await game.after(RECONNECT.firstDelayMs * 2);
  assert.equal(FakeSocket.all.length, 3);
});

test('leaving on purpose, before or during a retry, stays solo', async (t) => {
  const game = await startOnline(t);
  game.net.toggle();
  await game.after(RECONNECT.maxDelayMs);
  assert.equal(game.net.statusLabel, NET_STATUS.solo);
  assert.equal(FakeSocket.all.length, 1);
  game.net.toggle();
  await settle();
  game.last().welcome('3');
  game.last().drop(1006);
  game.net.toggle();
  await game.after(RECONNECT.maxDelayMs);
  assert.equal(game.net.state, 'offline');
  assert.equal(FakeSocket.all.length, 2);
});

test('another tab taking the seat does not start a tug of war', async (t) => {
  const game = await startOnline(t);
  game.last().drop(CLOSE.replaced);
  await game.after(RECONNECT.maxDelayMs);
  assert.equal(game.net.statusLabel, NET_STATUS.replaced);
  assert.equal(FakeSocket.all.length, 1);
});

test('prop reports wait until other players have seen the returning driver', async (t) => {
  const game = await startOnline(t);
  assert.equal(game.net.sendEvent({ k: 'prop', p: [0, 1] }), false);
  await game.after(NET_STATUS.propHoldMs);
  assert.equal(game.net.sendEvent({ k: 'prop', p: [0, 1] }), true);
});

test('a site that never answers a ticket request does not stall the retries', async (t) => {
  const game = await startOnline(t);
  game.desk.silent = true;
  await game.after(RECONNECT.ticketReuseMs);
  game.last().drop(1006);
  await game.after(RECONNECT.firstDelayMs);
  game.desk.silent = false;
  await game.after(9_000);
  await game.after(RECONNECT.firstDelayMs * 2);
  assert.equal(FakeSocket.all.length, 2);
  game.last().welcome('2');
  assert.equal(game.net.state, 'online');
});

test('a sender is placed by the network alone, so a tab that stopped drawing still accepts their events', async (t) => {
  const game = await startOnline(t);
  assert.equal(game.net.lastReported('9'), null);
  game.last().emit('message', { data: JSON.stringify({ t: 'snap', tick: 1, time: 0, players: [['9', 12, 0, -40, 0, 0, 100, 0, 1, 1, 20, -1, 0, 0, 0]] }) });
  const at = game.net.lastReported('9');
  assert.deepEqual([at?.x, at?.z], [12, -40]);
  game.last().drop(1006);
  assert.equal(game.net.lastReported('9'), null);
});

test('brief reconnect keeps remote cars coasting during grace window and flushes live pose immediately on welcome', async (t) => {
  const game = await startOnline(t);
  game.net.sendPose({
    x: 40, y: 0, z: 80, yaw: 0.4, pitch: 0, hp: 100, shield: 50,
    alive: true, driving: true, speed: 24, paint: 'sunset', vehicleKind: 'supercar',
  });
  game.last().emit('message', { data: JSON.stringify({ t: 'snap', tick: 1, time: 100, players: [['9', 12, 0, -40, 0, 0, 100, 0, 1, 1, 20, -1, 0, 0, 0]] }) });
  assert.equal(game.net.remoteActors(1 / 60).length, 1);

  game.last().drop(1006);
  assert.equal(game.net.state, 'connecting');
  assert.equal(game.net.remoteActors(1 / 60).length, 1, 'peers must not vanish during brief reconnect grace window');

  await game.after(RECONNECT.firstDelayMs);
  const reconnected = game.last();
  reconnected.welcome('2', [{ id: '9', name: 'Maya', profile: { paint: 'red', v: 'suv' }, state: [12, 0, -30, 0, 0, 100, 0, 1, 1, 20, -1, 0, 0, 0] }]);
  assert.equal(game.net.state, 'online');
  const sentOnWelcome = reconnected.sent.map((raw) => JSON.parse(raw) as Record<string, unknown>);
  assert.ok(sentOnWelcome.some((m) => m['t'] === 'state'), 'reconnected session must flush last known pose immediately on welcome');
});

test('AI Lab stays local on a hosted origin even with an explicit server or manual join', async (t) => {
  const game = await startOnline(t);
  game.net.disconnect();
  const sockets = FakeSocket.all.length;
  const tickets = game.desk.issued;
  const lab = createNetSession('ws://localhost:1234/play', 'Driver', () => undefined, undefined, undefined, '', true);
  lab.connect();
  lab.toggle();
  await settle();
  assert.equal(lab.state, 'offline');
  assert.equal(FakeSocket.all.length, sockets);
  assert.equal(game.desk.issued, tickets);
  lab.disconnect();
});
