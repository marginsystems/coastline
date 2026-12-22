import { resolveFleetContacts, type FleetBody } from '../sim/world/fleet-contacts.ts';
import { VEHICLES } from '../sim/world/vehicle-contact.ts';
import { recordTraffic } from '../tools/playback-trace.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packRows, unpackRows } from './city-codec.ts';
import { createCityStream } from './city-stream.ts';
import { parkingKey, parseOwaCitizensPacket, type OwaCitizensPacket } from './citizen-wire.ts';
import { createWorldPlayback } from './world-playback.ts';

const row = (id: number, z: number, flags = 1) => [id, 3, -10.34, z, 0, 10, 0xff3344, 2, 80, 20, 10, flags, 0, 10, 0.05, 0];
const frame = (tick: number) => ({ tick, simMs: tick * 50, keyframe: true, minute: 100, list: [row(1, tick / 2)] });
const fallback = { x: 0, z: -9, yaw: 0, speed: 0, steer: 0 };

test('packed observer-relative rows round trip and oversized values fall back to JSON', () => {
  const rows = [row(14, 1240.58, 15678), row(250, 1250.06)];
  const packed = packRows(rows, 20, 1240);
  assert.ok('packed' in packed);
  assert.deepEqual(unpackRows(packed.packed), rows);
  assert.deepEqual(packRows(rows, 20, 0), { list: rows });
  assert.equal(unpackRows([0, 0, '%%%']), null);
  assert.equal(unpackRows([0, 0, 'a'.repeat(10000)]), null);
  for (const invalid of [{ simMs: NaN }, { removals: [-1] }, { keyframe: 1 }, { tick: -1 }, { intent: [[1, NaN, 0, 1]] }])
    assert.equal(parseOwaCitizensPacket({ ...frame(1), ...invalid }), null);
});

test('stream retains omitted actors, explicitly removes departing ones and refreshes on keyframes', () => {
  const stream = createCityStream(), city = createWorldPlayback();
  const seen: number[][] = [];
  for (let i = 0; i <= 24; i++) {
    const rows = i < 5 ? [row(1, 0), row(2, 180 + i * 0.5)] : [row(1, 0)];
    const packet = parseOwaCitizensPacket({ ...stream(i, i * 50, rows, 0, 0), minute: 0 });
    assert.ok(packet);
    if (i === 1) assert.equal(packet.list.length, 1);
    if (i === 5) assert.deepEqual(packet.removals, [2]);
    if (i === 20) assert.equal(packet.keyframe, true);
    city.push(packet, i * 50);
    city.advance(i * 50, p => seen.push(p.list.map(r => r[0] ?? -1)));
  }
  assert.deepEqual(seen[1], [1, 2]);
  assert.deepEqual(seen[5], [1]);
});

test('clock preserves ordered events in bursts, rejects duplicates and samples emergency vehicles with traffic', () => {
  const city = createWorldPlayback();
  const delivered: number[] = [];
  const deliver = (p: OwaCitizensPacket) => delivered.push(p.tick ?? -1);
  for (const i of [0, 1, 2, 2, 1, 3, 4]) city.push({ ...frame(i), displaced: [[-1001, 4, i / 2, 0, 0, 10]], ambulances: [[0, 2, i / 2, 0, 10, 0, 100, 1]] }, 125 + (i ? 200 : 0));
  city.advance(370, deliver);
  assert.equal(city.stats.duplicates, 2);
  assert.ok(city.stats.cursor > 0 && city.stats.cursor < 200);
  assert.ok(Math.abs(city.pose(1, fallback).z - city.stats.cursor / 100) < 0.001);
  assert.equal(city.pose(-1, fallback).z, city.pose(1, fallback).z);
  assert.equal(city.pose(parkingKey(-1001), fallback).z, city.pose(1, fallback).z);
  assert.equal(city.pose(parkingKey(-1001), fallback).x, 4);
  city.advance(1500, deliver);
  city.advance(2000, deliver);
  assert.deepEqual(delivered, [0, 1, 2, 3, 4]);
  assert.ok(city.pose(1, fallback).z <= 3.25);
  city.clear();
  assert.equal(city.active, false);
  assert.equal(city.pose(1, fallback), fallback);
});

test('old servers remain usable and reconnect discards old history', () => {
  const city = createWorldPlayback();
  assert.equal(city.push({ minute: 0, list: [] }, 0), false);
  city.record(true);
  assert.ok(city.push({ minute: 0, list: [], police: { sequence: 99 } }, 0));
  city.advance(200, () => {});
  assert.equal(city.capture().length, 1);
  city.clear();
  assert.equal(city.capture().length, 0);
  city.push(frame(1), 500);
  city.advance(700, () => {});
  assert.equal(city.stats.last, 50);
});

test('state changes override rate limiting and congestion reduces only noncritical updates', () => {
  const stream = createCityStream();
  const snapshot = (i: number, flags: number) => parseOwaCitizensPacket({ minute: 0,
    ...stream(i, i * 50, [row(1, i / 2), row(2, 200 + i / 2, flags)], 0, 0, undefined, true) });
  assert.equal(snapshot(0, 1)?.list.length, 2);
  assert.equal(snapshot(3, 1)?.list.length, 1);
  assert.equal(snapshot(4, 3)?.list.length, 2);
});

test('teleports and phase changes do not interpolate across buildings', () => {
  const city = createWorldPlayback();
  city.push(frame(0), 0);
  city.push({ ...frame(1), list: [row(1, 150)] }, 50);
  city.advance(135, () => {});
  assert.equal(city.pose(1, fallback).z < 1, true);
  city.advance(220, () => {});
  assert.ok(city.pose(1, fallback).z >= 150);
});

test('resynchronization delivers queued gameplay events once before replacing the timeline', () => {
  const city = createWorldPlayback();
  const seen: number[] = [];
  const accept = (p: OwaCitizensPacket) => seen.push(p.tick ?? -1);
  city.push(frame(1), 10, accept);
  city.push(frame(2), 60, accept);
  city.push(frame(45), 2300, accept);
  city.advance(2600, accept);
  assert.deepEqual(seen, [1, 2, 45]);
});

test('a stationary pedestrian stays still and a short prediction stops at the intended endpoint', () => {
  const city = createWorldPlayback();
  city.push({ ...frame(0), list: [row(1, 0, 8)], intent: [[1, -10.34, 0.2, -1]] }, 0);
  city.advance(600, () => {});
  assert.ok(Math.abs(city.pose(1, fallback).z - 0.2) < 0.001);
});

test('a burst at startup skips the empty backlog while retaining packet order', () => {
  const city = createWorldPlayback();
  const seen: number[] = [];
  for (let i = 0; i < 24; i++) city.push(frame(i), 500);
  city.advance(500, packet => seen.push(packet.tick ?? -1));
  assert.ok(city.stats.last - city.stats.cursor <= 2 * city.stats.delay + 1);
  assert.ok(seen.length >= 10);
  assert.deepEqual(seen, seen.map((_, i) => i));
});

test('tiny back-and-forth walking loops settle and sustained forward walking resumes', () => {
  const city = createWorldPlayback();
  for (let i = 0; i < 20; i++) {
    city.push({ ...frame(i), list: [row(1, i % 2 * 0.08, 8)] }, i * 50);
    city.advance(i * 50, () => {});
  }
  assert.equal(city.pose(1, fallback).speed, 0);
  for (let i = 20; i < 30; i++) {
    city.push({ ...frame(i), list: [row(1, (i - 20) * 0.1, 8)] }, i * 50);
    city.advance(i * 50, () => {});
  }
  assert.ok(city.pose(1, fallback).z > 0.35);
});

test('legacy fallback delivers timed events before processing an untimed list', () => {
  const city = createWorldPlayback();
  const seen: number[] = [];
  const accept = (p: OwaCitizensPacket) => seen.push(p.tick ?? -1);
  city.push(frame(5), 300, accept);
  city.push(frame(6), 350, accept);
  const plain = { minute: 1, list: [] };
  if (!city.push(plain, 400, accept)) accept(plain);
  city.advance(800, accept);
  assert.deepEqual(seen, [5, 6, -1]);
});

test('a live stream accepts restarted server and pursuit clocks after a rollback', () => {
  for (const legacy of [false, true]) {
    const city = createWorldPlayback();
    const emit = (n: number, now: number) => city.push(legacy ? { minute: 1, list: [], police: { sequence: n } } : frame(n), now);
    emit(100, 10);
    city.advance(200, () => {});
    emit(1, 250);
    emit(2, 300);
    city.advance(600, () => {});
    assert.equal(city.epoch, 1);
    assert.equal(city.stats.last, 100);
    assert.equal(city.active, true);
  }
});

test('short clock rollback restores the new keyframe before sparse rows and excludes stale actors', () => {
  const city = createWorldPlayback();
  city.push({ ...frame(10), list: [row(7, 0)] }, 0);
  city.advance(200, () => {});
  city.push(frame(1), 250);
  city.push({ ...frame(2), keyframe: false, list: [row(2, 1)] }, 300);
  let ids: number[] = [];
  city.advance(600, p => { ids = p.list.map(r => r[0] ?? -1); });
  assert.deepEqual(ids, [1, 2]);
  const stream = createCityStream();
  stream(10, 500, [row(7, 0)], 0, 0);
  assert.ok(stream(1, 50, [row(1, 0)], 0, 0).keyframe);
});

test('confirmed sparse-only restart starts with the changed actors until the full refresh', () => {
  const city = createWorldPlayback();
  city.push({ ...frame(10), list: [row(7, 0)] }, 0);
  city.advance(200, () => {});
  city.push({ ...frame(1), keyframe: false, list: [row(3, 0)] }, 250);
  city.push({ ...frame(2), keyframe: false }, 300);
  city.advance(600, () => {});
  assert.equal(city.stats.entities, 2);
  assert.equal(city.stats.last, 100);
  assert.equal(city.pose(7, fallback), fallback);
});

test('debug separates delay, forecast misses and sparse actor ages without replaying stale state', () => {
  const city = createWorldPlayback();
  city.record(true);
  city.push(frame(1), 100, undefined, 'é');
  city.push(frame(2), 150);
  city.push({ ...frame(3), keyframe: false, list: [] }, 200);
  city.advance(250, () => {});
  city.pose.rendered?.(new Map([[1, { x: -10.34, z: 0.2 }]]));
  const report = city.inspect(250);
  const a = report.actors[0];
  assert.ok(a);
  assert.equal(report.bytes, 2);
  assert.equal(a.gap, 0.8);
  assert.equal(a.age, 100);
  assert.equal(a.error, 0);
  assert.equal(a.updates, 2);
  city.push({ ...frame(4), list: [row(1, 5)] }, 260);
  assert.equal(city.inspect(260).actors[0]?.corrections, 1);
  assert.equal(city.inspect(1600).actors[0]?.state, 'stale');
  assert.equal(city.inspect(1600).actors[0]?.rendered, undefined);
  city.push({ ...frame(5), keyframe: false, list: [], removals: [1] }, 1610);
  assert.equal(city.inspect(1610).actors.length, 0);
  city.push(frame(6), 1660);
  assert.equal(city.inspect(1660).actors[0]?.corrections, 0);
  city.clear();
  assert.deepEqual(city.inspect(1700), { bytes: 0, actors: [] });
  city.record(false);
  city.push(frame(7), 1710);
  assert.equal(city.pose.rendered, undefined);
  assert.equal(city.inspect(1710).actors.length, 0);
});

test('forecast misses use the raw walker sample even when playback smooths a reversal', () => {
  const city = createWorldPlayback();
  city.record(true);
  for (const [tick, x] of [0, 0.6, 0, 0.02, 0.02].entries()) {
    const walker = row(1, 0, 8);
    walker[2] = x;
    walker[5] = walker[13] = 0;
    city.push({ ...frame(tick), list: [walker] }, tick * 50);
  }
  const walker = city.inspect(200).actors[0];
  assert.equal(walker?.server.x, 0.02);
  assert.equal(walker?.error, 0);
  assert.equal(walker?.predictions, 4);
});

test('three jittered observers see the same mixed pileup at 18 FPS and 250 ms RTT', () => {
  const runs = [[16, 0, 0.1], [24, 0.05, 0.5], [36, 0.35, 0.9], [24, 0, 0.95], [36, 0, 0.05]] as const;
  for (const [run, [speed, gap, phase]] of runs.entries()) {
    const make = (id: number, kind: FleetBody['kind'], z: number, vz = 0): FleetBody =>
      ({ id, kind, inVehicle: true, x: 0, z, yaw: 0, vx: 0, vz, speed: vz, yawRate: 0, shoveTimer: 0 });
    const origin = 10.31 + gap * 2;
    const sedan = make(0, 'sedan', -5.01 - speed * (3 + phase / 20), speed);
    const cop = make(1, 'cruiser', 0), van = make(2, 'ambulance', 5.2 + gap), parked = make(3, 'sedan', origin);
    parked.sleeping = true;
    const bodies = new Map([sedan, cop, van, parked].map(b => [b.id, b]));
    const packets: OwaCitizensPacket[] = Array.from({ length: 161 }, (_, tick) => {
      if (tick) {
        const starts = new Map([...bodies].map(([id, b]) => [id, { x: b.x, z: b.z }]));
        parked.vz *= Math.exp(-2.35 / 20);
        for (const b of bodies.values()) b.z += b.vz / 20;
        resolveFleetContacts(bodies, starts, 1 / 20);
      }
      return { ...frame(tick), list: [sedan, cop].map(b => [b.id, 3, 0, b.z, 0, b.vz, 1, 0, 0, 0, 0, 1]),
        ambulances: [[0, 0, van.z, 0, van.vz, 0, 1, 1]], displaced: parked.sleeping ? [] : [[100, 0, parked.z, 0, 0, parked.vz]] };
    });
    const observers = [0, 1, 2].map(i => ({
      city: createWorldPlayback(), arrivals: recordTraffic(false, 9018 + (run + 1) * 17 + i * 117).frames, next: 0, wake: -1,
    }));
    let overlap = 0, skew = 0;
    for (let f = 0; f < 144; f++) {
      const now = f * 1000 / 18;
      for (const o of observers) {
        while ((o.arrivals[o.next]?.arrival ?? Infinity) <= now) {
          const p = packets[o.next], arrival = o.arrivals[o.next++]?.arrival;
          assert.ok(p && arrival !== undefined);
          o.city.push(p, arrival);
        }
        o.city.advance(now, () => {});
        if (f < 36) continue;
        const rear = o.city.pose(0, fallback).z, middle = o.city.pose(1, fallback).z;
        const front = o.city.pose(-1, fallback).z, end = o.city.pose(parkingKey(100), { ...fallback, z: origin }).z;
        if (end > origin + 0.01 && o.wake < 0) o.wake = f;
        overlap = Math.max(overlap, rear + VEHICLES.sedan.halfLength + VEHICLES.cruiser.halfLength - middle,
          middle + VEHICLES.cruiser.halfLength + VEHICLES.ambulance.halfLength - front,
          front + VEHICLES.ambulance.halfLength + VEHICLES.sedan.halfLength - end);
      }
      const cursors = observers.map(o => o.city.stats.cursor);
      if (f >= 36) skew = Math.max(skew, Math.max(...cursors) - Math.min(...cursors));
    }
    assert.ok(overlap < 0.02 && skew < 10, JSON.stringify({ run, overlap, skew }));
    assert.ok(observers.every(o => o.wake > 0 && o.wake === observers[0]?.wake && !o.city.stats.underruns));
  }
});

test('idle delta frames hold a parked-in-traffic car until the impact interval', () => {
  const playback = createWorldPlayback();
  const still = row(1, 0);
  still[5] = still[13] = 0;
  let observed = 0;
  for (let tick = 0; tick <= 12; tick++) {
    const list = tick === 0 ? [still] : tick < 6 ? [] : [row(1, (tick - 5) / 2)];
    playback.push({ tick, simMs: tick * 50, minute: 100, keyframe: tick === 0, list }, tick * 50 + 125);
    playback.advance(tick * 50 + 125, () => {});
    if (playback.stats.cursor > 100 && playback.stats.cursor <= 250) {
      assert.equal(playback.pose(1, fallback).z, 0);
      observed++;
    }
  }
  assert.ok(observed > 0 && playback.pose(1, fallback).z > 0);
});
