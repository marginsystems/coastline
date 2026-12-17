import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCoastlineSim } from '../sim/game.ts';
import type { NetSession } from './net-session.ts';
import { createRoomPursuit, readPursuit } from './room-pursuit.ts';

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
  step(100, 1 / 60, car, []);
  assert.equal(car.car.vx, vx - 2);
  assert.equal(sim.police.cops.length, 1);
  assert.ok(sim.police.report);
  step(117, 1 / 60, car, []);
  assert.equal(car.car.vx, vx - 2);
  state = 'offline';
  step(134, 1 / 60, car, []);
  assert.equal(sim.police.report, undefined);
  assert.equal(sim.police.heat.level, 0);
});
