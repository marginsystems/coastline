import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCoastlineSim } from '../sim/game.ts';
import { createPlayerState } from '../sim/player.ts';
import type { NetSession, RemoteActorView } from './net-session.ts';
import { createRoomPursuit, readPursuit, stepPoliceShift } from './room-pursuit.ts';

const update = {
  sequence: 7,
  cops: [[1, 'chase', 4, 2, 0, 12, 0, 0.21, 3, 1]],
  heat: {
    level: 1,
    points: 1,
    chaseSeconds: 3,
    nextEscalation: 20,
    evadeSeconds: 0,
    bustSeconds: 0,
    pullOverSeconds: 0,
    wrongLaneSeconds: 0,
    ticketGraceSeconds: 0,
    lastCrime: 'speeding',
  },
  impulse: [0, 0, -2, 1, 4],
  events: [{ kind: 'wanted', level: 1, crime: 'speeding' }],
};

test('room pursuit retains steering, braking and driver-specific contact', () => {
  const result = readPursuit(update);
  assert.equal(result?.units[0]?.steer, 0.21);
  assert.equal(result?.units[0]?.braking, true);
  assert.deepEqual(result?.events, update.events);
  assert.deepEqual(result?.impulse, update.impulse);
});

test('rejects non-finite poses, malformed police modes and excessive corrections', () => {
  assert.equal(readPursuit({ ...update, cops: [[1, 'chase', NaN, 0, 0, 0, 0, 0, 1, 0]] }), null);
  assert.equal(readPursuit({ ...update, cops: [[1, 'fake', 1, 0, 0, 0, 0, 0, 1, 0]] }), null);
  assert.equal(readPursuit({ ...update, impulse: [200, 0, 0, 0, 0] }), null);
});

test('room authority applies each contact once, rejects stale packets and restores offline simulation', () => {
  const sim = createCoastlineSim({ seed: 4242 });
  const mode = sim.primaryHuman().player.mode;
  assert.ok(mode.kind === 'driving');
  const car = sim.vehicles.find((v) => v.id === mode.vehicleId);
  assert.ok(car);
  let state: NetSession['state'] = 'online';
  let receive: Parameters<NetSession['onCitizens']>[0] = () => assert.fail();
  const net = {
    get state() {
      return state;
    },
    onCitizens(handler) {
      receive = handler;
    },
    sendEvent() {
      return true;
    },
  } satisfies Pick<NetSession, 'state' | 'onCitizens' | 'sendEvent'>;
  const step = createRoomPursuit(sim, net);
  const vx = car.car.vx;
  for (const sequence of [7, 7, 6]) receive({ minute: 0, list: [], police: { ...update, sequence } });
  step(1 / 60, car, []);
  assert.equal(car.car.vx, vx - 2);
  assert.equal(sim.police.cops.length, 1);
  assert.ok(sim.police.report);
  step(1 / 60, car, []);
  assert.equal(car.car.vx, vx - 2);
  state = 'offline';
  step(1 / 60, car, []);
  assert.equal(sim.police.report, undefined);
  assert.equal(sim.police.heat.level, 0);
});

test('observer samples police and drivers together without changing the gameplay pose', () => {
  const sim = createCoastlineSim({ seed: 42 });
  let receive: Parameters<NetSession['onCitizens']>[0] = () => assert.fail();
  const step = createRoomPursuit(sim, {
    state: 'online',
    onCitizens(handler) { receive = handler; },
    sendEvent() { return true; },
  });
  const remote = {
    id: 1, owaId: 'a', name: 'Driver', vehicleId: 1, driving: true, speed: 15, steer: 0,
    player: createPlayerState(4, 0, 10, 0), paint: 'cobalt', weapon: 'ar', crouched: false, ads: false,
    reloading: false, reloadProgress: 0, ragdoll: false, hammerActive: false, kills: 0,
  } satisfies RemoteActorView;
  for (const z of [2, 3]) {
    receive({ minute: 0, list: [], ambulances: [[0, 4, z + 7, 0, 10, 0, 25, 1]], police: {
      ...update, events: [], sequence: z, cops: [[1, 'chase', 4, z, 0, 12, 0, 0.21, 3, 1]],
      vehicles: [['a', 4, 0, z + 5, 0, 12, 0.2]],
    } });
  }
  const render = step(0.1, null, []);
  const cop = sim.police.cops[0];
  assert.ok(render && cop && cop.z > 2 && cop.z < 3);
  const ambulance = render.trafficView(-1, { x: 4, z: 10, yaw: 0, speed: 10, steer: 0 });
  assert.ok(Math.abs(ambulance.z - cop.z - 7) < 1e-6);
  const view = render.remoteView(remote);
  assert.ok(Math.abs(view.player.z - cop.z - 5) < 1e-6);
  assert.equal(remote.player.z, 10);
  assert.equal(view.steer, 0.2);
  const walking = { ...remote, driving: false };
  assert.equal(render.remoteView(walking), walking);
});

test('local impacts wait for their exact displayed tick and survive packet bursts only once', () => {
  const sim = createCoastlineSim({ seed: 42 });
  const mode = sim.primaryHuman().player.mode;
  assert.ok(mode.kind === 'driving');
  const car = sim.vehicles.find((v) => v.id === mode.vehicleId);
  assert.ok(car);
  let receive: Parameters<NetSession['onCitizens']>[0] = () => assert.fail();
  const step = createRoomPursuit(sim, {
    state: 'online',
    onCitizens(handler) { receive = handler; },
    sendEvent() { return true; },
  });
  const vx = car.car.vx;
  for (const sequence of [7, 8, 8, 9]) {
    receive({ minute: 0, list: [], police: {
      ...update, events: [], sequence, driver: [4, sequence, 0],
      cops: [[1, 'chase', 4, sequence - 5, 0, 12, 0, 0.21, 3, 1]],
      impulse: sequence === 7 ? [0, 0, 0, 0, 0] : update.impulse,
    } });
  }
  step(1 / 60, car, []);
  assert.equal(car.car.vx, vx);
  for (const sequence of [8, 9]) {
    const view = step(0.2, car, []);
    assert.equal(view?.driver?.z, sequence);
    assert.equal(sim.police.cops[0]?.z, sequence - 5);
    assert.equal(car.car.vx, vx - 2 * (sequence - 7));
  }
  step(0.2, car, []);
  assert.equal(car.car.vx, vx - 4);
});

test('buffered pursuit plays an impact only once on the same clock as citizen and ambulance motion', async () => {
  const { createWorldPlayback } = await import('../net/world-playback.ts');
  const city = createWorldPlayback();
  const sim = createCoastlineSim({ seed: 42 });
  const mode = sim.primaryHuman().player.mode;
  assert.ok(mode.kind === 'driving');
  const car = sim.vehicles.find(v => v.id === mode.vehicleId);
  assert.ok(car);
  let receive: Parameters<NetSession['onCitizens']>[0] = () => assert.fail();
  const step = createRoomPursuit(sim, { city, state: 'online', onCitizens(h) { receive = h; }, sendEvent: () => true });
  const initial = car.car.vx;
  for (let i = 0; i < 4; i++) {
    city.push({ tick: i, simMs: i * 50, keyframe: true, minute: 0,
      list: [[1, 3, 0, i / 2, 0, 10, 1, 0, 0, 0, 0, 1]], ambulances: [[0, 2, i / 2, 0, 10, 0, 1, 1]],
      police: { ...update, sequence: i + 1, cops: [[1, 'chase', 4, i / 2, 0, 10, 0, 0, 3, 0]], impulse: i === 2 ? update.impulse : [0, 0, 0, 0, 0] } }, i * 50);
  }
  city.advance(185, receive);
  step(1 / 18, car, []);
  assert.equal(car.car.vx, initial);
  assert.equal(sim.police.cops[0]?.z, city.pose(-1, { x: 0, z: 0, yaw: 0, speed: 0, steer: 0 }).z);
  city.advance(240, receive);
  step(1 / 18, car, []);
  step(1 / 18, car, []);
  assert.equal(car.car.vx, initial - 2);
});

test('police separation pays down once over several frames and stops at solids', () => {
  const sim = createCoastlineSim({ seed: 42 });
  const v = sim.vehicles[0];
  assert.ok(v);
  const world = sim.world.malibu, start = v.car.x;
  const debt = { x: 0.6, z: 0 };
  stepPoliceShift(world, v, debt, 1 / 60);
  assert.ok(Math.abs(v.car.x - start - 0.1) < 0.001);
  for (let i = 0; i < 10; i++) stepPoliceShift(world, v, debt, 1 / 60);
  assert.ok(Math.abs(v.car.x - start - 0.6) < 0.001);
  const block = world.blocks[0];
  assert.ok(block);
  const center = (block.minX + block.maxX) / 2;
  v.car.x = center; v.car.z = (block.minZ + block.maxZ) / 2; v.air.y = 0;
  debt.x = 3;
  stepPoliceShift(world, v, debt, 1 / 18);
  assert.equal(v.car.x, center);
  assert.equal(debt.x, 0);
});
