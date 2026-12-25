import { createWorldPlayback } from '../../../net/world-playback.ts';
import { recordTraffic } from '../../../tools/playback-trace.ts';
import { decodeCitizenSnapshot } from '../../../sim/world/citizen-sync.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCitizenWorld } from '../../../sim/world/citizens.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { nearestSidewalkPoint } from '../../../sim/world/citizen-walk-nav.ts';
import { buildWorld, pushOutOfBlocks } from '../../../sim/world/world.ts';
import {
  applyRemoteCitizenVehicleImpulse,
  spawnEvictedCitizenDriver,
  stepEvictedCitizenDrivers,
  stepRemoteCitizenRenders,
  upsertRemoteCitizenRender,
  type EvictedCitizenDriver,
  type EvictedDriverConfig,
  type RemoteCitizenRender,
} from './citizen-remote-views.ts';

const world = buildWorld(MALIBU);
const registry = buildCitizenWorld(world);
const evCfg: EvictedDriverConfig = {
  kerbSide: -1.65,
  stepBack: -0.35,
  pauseSeconds: 0.7,
  walkSpeed: 1.38,
  legMetres: 6,
  stalledSeconds: 3,
  lifetimeSeconds: 24,
  drawnMetres: 165,
  mostDrivers: 16,
};

test('upsertRemoteCitizenRender spawns evicted driver on wreck and expires stale remote entries', () => {
  const remotes = new Map<number, RemoteCitizenRender>();
  const vehIds = new Set<number>();
  const knownWrecked = new Set<number>();
  const evicted = new Map<number, EvictedCitizenDriver>();

  upsertRemoteCitizenRender(remotes, knownWrecked, evicted, registry, evCfg, {
    id: 0, phase: 'driving-to-work', x: 10, z: 20, yaw: 0, speed: 0, paint: 0xffffff,
    moodTag: 'stressed', energy: 80, stress: 50, aggression: 40,
    inVehicle: true, braking: true, wrecked: true, walking: false, delayMinutes: 10,
    vx: 0, vz: 0, steer: 0, yawRate: 0,
  }, 1.0);

  assert.equal(evicted.size, 1);
  stepEvictedCitizenDrivers(evicted, evCfg, 1.0);
  const driver = evicted.get(0);
  assert.ok(driver && driver.walking);

  stepRemoteCitizenRenders(remotes, vehIds, 3.5, 5.0, 0.1);
  assert.equal(remotes.size, 0);
});

test('remote NPC vehicles predict curved turns and apply frame-0 collision impulse without stale snapshot snap-back', () => {
  const remotes = new Map<number, RemoteCitizenRender>();
  const vehIds = new Set<number>([3]);
  const knownWrecked = new Set<number>();
  const evicted = new Map<number, EvictedCitizenDriver>();

  upsertRemoteCitizenRender(remotes, knownWrecked, evicted, registry, evCfg, {
    id: 3, phase: 'driving-to-work', x: 0, z: 0, yaw: 0, speed: 10, paint: 0x334455,
    moodTag: 'calm', energy: 90, stress: 10, aggression: 10,
    inVehicle: true, braking: false, wrecked: false, walking: false, delayMinutes: 0,
    vx: 0, vz: 10, steer: 0.28, yawRate: 0.55,
  }, 1.0);

  stepRemoteCitizenRenders(remotes, vehIds, 3.5, 1.05, 0.05);
  const r = remotes.get(3);
  assert.ok(r && r.yaw > 0.02 && r.steer > 0.2);

  assert.equal(applyRemoteCitizenVehicleImpulse(remotes, 3, 7, 0, 1.8), true);
  upsertRemoteCitizenRender(remotes, knownWrecked, evicted, registry, evCfg, {
    id: 3, phase: 'driving-to-work', x: 0, z: 0.5, yaw: 0.02, speed: 10, paint: 0x334455,
    moodTag: 'calm', energy: 90, stress: 10, aggression: 10,
    inVehicle: true, braking: false, wrecked: false, walking: false, delayMinutes: 0,
    vx: 0, vz: 10, steer: 0.28, yawRate: 0.55,
  }, 1.08);
  assert.ok(r.vehicle.vx > 5, 'stale pre-crash snapshot during grace window must be rejected before touching vehicle.vx');
  stepRemoteCitizenRenders(remotes, vehIds, 3.5, 1.1, 0.02);
  assert.ok(r.vx > 4.5, 'stepped remote vehicle must preserve local crash knockback during grace window');
});

test('a delayed citizen packet cannot coast through a queue for a full second', () => {
  const remotes = new Map<number, RemoteCitizenRender>();
  const ids = new Set([3]);
  upsertRemoteCitizenRender(remotes, new Set(), new Map(), registry, evCfg, {
    id: 3, phase: 'driving-to-work', x: 0, z: 0, yaw: 0, speed: 10, paint: 0,
    moodTag: 'calm', energy: 90, stress: 10, aggression: 10, inVehicle: true,
    braking: false, wrecked: false, walking: false, delayMinutes: 0, vx: 0, vz: 10, steer: 0, yawRate: 0,
  }, 0);
  for (let i = 1; i <= 20; i++) stepRemoteCitizenRenders(remotes, ids, 3.5, i / 20, 0.05);
  const car = remotes.get(3);
  assert.ok(car && car.z > 0.5 && car.z <= 1.31);
});

test('buffered traffic shares local knockback through a queue without moving unrelated cars', () => {
  const remotes = new Map<number, RemoteCitizenRender>();
  const ids = new Set([1, 2, 3, 4, 5]);
  const z = (id: number) => (3 - id) * 4.92;
  const snapshot = (id: number, time: number) => upsertRemoteCitizenRender(remotes, new Set(), new Map(), registry, evCfg, {
    id, phase: 'driving-to-work', x: id > 3 ? 30 : 0, z: id > 3 ? 0 : z(id), yaw: 0, speed: 0, paint: 0,
    moodTag: 'calm', energy: 90, stress: 10, aggression: 10, inVehicle: true,
    braking: true, wrecked: false, walking: false, delayMinutes: 0, vx: 0, vz: 0, steer: 0, yawRate: 0,
  }, time);
  for (const id of ids) snapshot(id, 0);
  const playback = (id: number) => ({ x: id > 3 ? 30 : 0, z: id > 3 ? 0 : z(id) - 2, yaw: 0, speed: 0, steer: 0 });
  stepRemoteCitizenRenders(remotes, ids, 3, 0.01, 0.01, undefined, playback);
  applyRemoteCitizenVehicleImpulse(remotes, 3, 0, 24, 0);
  for (let frame = 1; frame <= 5; frame++) {
    stepRemoteCitizenRenders(remotes, ids, 3, frame / 18, 1 / 18, undefined, playback);
    const a = remotes.get(3), b = remotes.get(2), c = remotes.get(1);
    assert.ok(a && b && c && b.z - a.z >= 4.918 && c.z - b.z >= 4.918 && c.vz > 1);
    assert.equal(remotes.get(4)?.vehicle.localImpulseGrace, 0);
    assert.equal(remotes.get(5)?.z, 0);
    for (const id of ids) snapshot(id, frame / 18);
  }
  for (let frame = 6; frame <= 16; frame++) stepRemoteCitizenRenders(remotes, ids, 3, frame / 18, 1 / 18, undefined, playback);
  for (const r of remotes.values()) assert.equal(r.vehicle.localImpulseGrace, 0);
});

test('a wreck can slide after a secondary impact without displaying driving speed', () => {
  const remotes = new Map<number, RemoteCitizenRender>();
  const ids = new Set([1, 2]);
  for (const id of ids) upsertRemoteCitizenRender(remotes, new Set(), new Map(), registry, evCfg, {
    id, phase: 'driving-to-work', x: 0, z: id * 4.92, yaw: 0, speed: 0, paint: 0,
    moodTag: 'calm', energy: 90, stress: 10, aggression: 10, inVehicle: true,
    braking: true, wrecked: id === 2, walking: false, delayMinutes: 0, vx: 0, vz: 0, steer: 0, yawRate: 0,
  }, 0);
  applyRemoteCitizenVehicleImpulse(remotes, 1, 0, 20, 0);
  stepRemoteCitizenRenders(remotes, ids, 3, 0.05, 0.05);
  const wreck = remotes.get(2);
  assert.ok(wreck && wreck.vz > 0 && wreck.vehicle.speed > 0);
  assert.equal(wreck.renderSpeed, 0);
  assert.equal(wreck.speed, 0);
});

test('the last partial prediction frame transfers momentum before resuming playback', () => {
  const remotes = new Map<number, RemoteCitizenRender>();
  const ids = new Set([1, 2]);
  for (const id of ids) upsertRemoteCitizenRender(remotes, new Set(), new Map(), registry, evCfg, {
    id, phase: 'driving-to-work', x: 0, z: id * 4.92, yaw: 0, speed: 0, paint: 0,
    moodTag: 'calm', energy: 90, stress: 10, aggression: 10, inVehicle: true,
    braking: true, wrecked: false, walking: false, delayMinutes: 0, vx: 0, vz: 0, steer: 0, yawRate: 0,
  }, 0);
  applyRemoteCitizenVehicleImpulse(remotes, 1, 0, 20, 0);
  const striking = remotes.get(1);
  assert.ok(striking);
  striking.vehicle.localImpulseGrace = 0.03;
  stepRemoteCitizenRenders(remotes, ids, 3, 0.05, 0.05, undefined, id => ({ x: 0, z: id * 4.92, yaw: 0, speed: 0, steer: 0 }));
  const struck = remotes.get(2);
  assert.ok(struck && struck.vz > 0 && struck.z - striking.z >= 4.918);
  assert.equal(struck.vehicle.localImpulseGrace, 0);
  assert.equal(striking.vehicle.localImpulseGrace, 0);
});

test('a buffered driver hit neither jumps back at grace expiry nor stays ahead of the delayed car', () => {
  const trace = recordTraffic().frames;
  for (const fps of [18, 60]) for (const dv of [6, 12, 18]) {
    const city = createWorldPlayback(), remotes = new Map<number, RemoteCitizenRender>(), ids = new Set([0]);
    let tick = 0, z = 0, speed = 0, last = 0;
    for (let frame = 0; frame <= fps * 6; frame++) {
      const t = frame / fps;
      while ((trace[tick]?.arrival ?? Infinity) <= t * 1000) {
        const packet = trace[tick++];
        assert.ok(packet);
        if (packet.ms === 3150) speed = dv;
        if (packet.ms > 3150) { speed *= Math.exp(-2.35 / 20); z += speed / 20; }
        const row = packet.list[0]?.slice();
        assert.ok(row);
        Object.assign(row, { 2: 0, 3: z, 4: 0, 5: speed, 12: 0, 13: speed, 14: 0, 15: 0 });
        city.push({ tick: packet.tick, simMs: packet.ms, minute: 500, list: [row] }, packet.arrival);
      }
      city.advance(t * 1000, p => {
        const row = p.list[0];
        assert.ok(row);
        const snap = decodeCitizenSnapshot(row);
        assert.ok(snap);
        upsertRemoteCitizenRender(remotes, new Set(), new Map(), registry, evCfg, snap, t, undefined, undefined, p.simMs);
      });
      if (frame === 3 * fps) applyRemoteCitizenVehicleImpulse(remotes, 0, 0, dv, 0);
      stepRemoteCitizenRenders(remotes, ids, 3.5, t, 1 / fps, undefined, city.active ? city.pose : undefined);
      const current = remotes.get(0)?.z ?? 0;
      assert.ok(last - current < 0.025 && current - last < dv / fps + 0.05, JSON.stringify({ dv, fps, frame, last, current }));
      if (t > 3.65 && city.pose(0, { x: 0, z: 0, yaw: 0, speed: 0, steer: 0 }).speed > 1) {
        assert.ok((current - last) * fps > 0.02, JSON.stringify({ dv, fps, t, last, current }));
      }
      last = current;
    }
    assert.ok(last > 1 && Math.abs(last - z) < 0.1);
  }
});

test('similar stale speeds cannot release grace and a second hit rebases the returning chain', () => {
  const remotes = new Map<number, RemoteCitizenRender>(), ids = new Set([1, 2, 3]);
  const snapshot = (id: number, t: number) => upsertRemoteCitizenRender(remotes, new Set(), new Map(), registry, evCfg, {
    id, phase: 'driving-to-work', x: 0, z: id * 4.92, yaw: 0, speed: 0, paint: 0, moodTag: 'calm', energy: 80,
    stress: 0, aggression: 0, inVehicle: true, walking: false, wrecked: false, braking: true, delayMinutes: 0,
    vx: 0, vz: 0, steer: 0, yawRate: 0,
  }, t);
  for (const id of ids) snapshot(id, 0);
  const view = Object.assign((id: number) => ({ x: 0, z: id * 4.92, yaw: 0, speed: 0, steer: 0 }), { buffered: true });
  applyRemoteCitizenVehicleImpulse(remotes, 1, 0, 1, 0);
  snapshot(1, 0.01);
  const a = remotes.get(1), b = remotes.get(2), c = remotes.get(3);
  assert.ok(a && b && c && a.vehicle.localImpulseGrace > 0);
  applyRemoteCitizenVehicleImpulse(remotes, 1, 0, 15, 0);
  for (let f = 1; f <= 35; f++) {
    const start: number = a.z;
    if (f === 15) {
      applyRemoteCitizenVehicleImpulse(remotes, 1, 0, 4, 0);
      assert.equal(a.z, start);
    }
    stepRemoteCitizenRenders(remotes, ids, 3, f / 18, 1 / 18, undefined, view);
    assert.ok(a.z >= start - 0.05 && b.z - a.z >= 4.918 && c.z - b.z >= 4.918);
    for (const id of ids) snapshot(id, f / 18);
  }
});

const WALK = { tick: 1 / 30, seconds: 110, settle: 12 } as const;

function driversOnFoot(spots: readonly { readonly x: number; readonly z: number }[]) {
  const drivers = new Map<number, EvictedCitizenDriver>();
  spots.forEach(({ x, z }, id) => spawnEvictedCitizenDriver(drivers, registry, evCfg, id, x, z, 0, world));
  return drivers;
}

test('a driver who lost the car walks on along the pavement for as long as somebody can see them', () => {
  for (const road of world.roads.slice(0, 6)) {
    const start = road.samples[Math.floor(road.samples.length / 3)];
    assert.ok(start);
    const drivers = driversOnFoot([start]);
    const first = drivers.get(0);
    assert.ok(first);
    let walked = 0, x = first.x, z = first.z;
    for (let i = 0; i < WALK.seconds / WALK.tick; i++) {
      stepEvictedCitizenDrivers(drivers, evCfg, WALK.tick, world, [], [], start);
      const driver = drivers.get(0);
      assert.ok(driver, `gone from ${road.id} after ${(i * WALK.tick).toFixed(1)} s in plain view`);
      walked += Math.hypot(driver.x - x, driver.z - z);
      ({ x, z } = driver);
      if (i * WALK.tick < WALK.settle) continue;
      assert.equal(pushOutOfBlocks(world, x, z, 0, 0, 1.8), null, 'they never walk through a wall');
      const pavement = nearestSidewalkPoint(world, x, z);
      assert.ok(Math.hypot(pavement.x - x, pavement.z - z) < 7, `off the pavement of ${road.id} at ${x.toFixed(0)}, ${z.toFixed(0)}`);
    }
    assert.ok(walked > WALK.seconds, `walked only ${walked.toFixed(0)} m along ${road.id}`);
  }
});

test('a driver on foot goes only when too far away to be drawn, and not at once', () => {
  const start = { x: 10, z: 20 };
  const drivers = driversOnFoot([start]);
  const far = { x: start.x + evCfg.drawnMetres + 60, z: start.z };
  const walk = (seconds: number, observer: { readonly x: number; readonly z: number }) => {
    for (let i = 0; i < seconds / WALK.tick; i++) stepEvictedCitizenDrivers(drivers, evCfg, WALK.tick, world, [], [], observer);
  };
  walk(evCfg.lifetimeSeconds - 2, far);
  assert.equal(drivers.size, 1, 'a wreck you drive up to still has its driver');
  walk(20, start);
  assert.equal(drivers.size, 1);
  walk(1, far);
  assert.equal(drivers.size, 0);
});

test('only so many drivers walk about, and the farthest one goes first', () => {
  const spots = Array.from({ length: evCfg.mostDrivers + 3 }, (_, i) => ({ x: 10 + ((i * 7) % 19) * 6, z: 20 }));
  const drivers = driversOnFoot(spots);
  const observer = { x: 10, z: 20 };
  const nearest = [...drivers.values()].sort((a, b) => Math.hypot(a.x - observer.x, a.z - observer.z) - Math.hypot(b.x - observer.x, b.z - observer.z))
    .slice(0, evCfg.mostDrivers).map((d) => d.id).sort((a, b) => a - b);
  stepEvictedCitizenDrivers(drivers, evCfg, WALK.tick, world, [], [], observer);
  assert.deepEqual([...drivers.keys()].sort((a, b) => a - b), nearest);
});

test('at the limit somebody behind a building goes before somebody in plain view further away', () => {
  const observer = { x: 400, z: -20 }, behindBuilding = { x: 442, z: 12 }, downTheRoad = { x: 400, z: -100 };
  const drivers = new Map<number, EvictedCitizenDriver>();
  [behindBuilding, downTheRoad].forEach(({ x, z }, id) => spawnEvictedCitizenDriver(drivers, registry, evCfg, id, x, z, 0, world, true));
  stepEvictedCitizenDrivers(drivers, { ...evCfg, mostDrivers: 1 }, WALK.tick, world, [], [], observer);
  assert.deepEqual([...drivers.keys()], [1]);
});

test('a driver on foot never paces on the spot, neither behind the rail of the pier nor at a street corner', () => {
  for (const { place, start } of [{ place: 'pier', start: { x: 698, z: 588 } }, { place: 'corner', start: { x: -594, z: 527 } }]) {
    const drivers = new Map<number, EvictedCitizenDriver>();
    spawnEvictedCitizenDriver(drivers, registry, evCfg, 0, start.x, start.z, 0, world, true);
    const xs: number[] = [], zs: number[] = [];
    for (let i = 0; i < 60 / WALK.tick; i++) {
      stepEvictedCitizenDrivers(drivers, evCfg, WALK.tick, world, [], [], start);
      const driver = drivers.get(0);
      assert.ok(driver);
      if (i * WALK.tick < 30) continue;
      xs.push(driver.x);
      zs.push(driver.z);
    }
    const roamed = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
    assert.ok(roamed > 12, `stayed within ${roamed.toFixed(1)} m at the ${place}`);
  }
});
