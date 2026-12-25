import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildVehicleSpatialGrid,
  CITIZEN_TRAFFIC,
  evaluateTrafficAhead,
  isSignalRedAhead,
  stepBypassOffset,
  type TrafficAgentView,
  wrecksToClear,
} from './citizen-traffic.ts';
import type { Crossing } from './town.ts';

function makeAgent(id: number, overrides: Partial<TrafficAgentView> = {}): TrafficAgentView {
  return {
    id,
    x: 0,
    z: 0,
    yaw: 0,
    speed: 10,
    inVehicle: true,
    wrecked: false,
    blockedSeconds: 0,
    ...overrides,
  };
}

test('sidewalk or adjacent-lane player obstacle does not halt traffic while in-lane obstacle stops it', () => {
  const agent = makeAgent(1);
  const active = new Map<number, TrafficAgentView>([[1, agent]]);

  const curbside = evaluateTrafficAhead(agent, 13, 8, 8.5, [{ x: 2.6, z: 8, radius: 1.15 }], active);
  assert.equal(curbside.blocked, false);
  assert.equal(curbside.speedLimit, 13);

  const inLane = evaluateTrafficAhead(agent, 13, 8, 8.5, [{ x: 0.3, z: 8, radius: 1.15 }], active);
  assert.equal(inLane.blocked, true);
  assert.equal(inLane.byPlayerOrDynamic, true);
  assert.ok(inLane.speedLimit < 13);
});

test('trailing commuter smoothly initiates lateral bypass around a wrecked car instead of piling up', () => {
  const trailer = makeAgent(2, { x: 0, z: 0, yaw: 0, speed: 0, blockedSeconds: 3.0 });
  const wreckedLead = makeAgent(1, { x: 0.2, z: 7, yaw: 0, speed: 0, wrecked: true });
  const active = new Map<number, TrafficAgentView>([[1, wreckedLead], [2, trailer]]);

  const res = evaluateTrafficAhead(trailer, 13, 8, 8.5, [], active);
  assert.equal(res.blocked, false);
  assert.ok(Math.abs(res.wantBypass) > 1.5, `expected lateral bypass around wreck, got ${res.wantBypass}`);
  assert.ok(res.speedLimit >= 7);

  const stepped = stepBypassOffset(0, res.wantBypass, 0.5);
  assert.ok(Math.abs(stepped) > 1.0);
});

test('mutual intersection deadlock resolves deterministically in favor of lower citizen id', () => {
  const a = makeAgent(3, { x: 0, z: 0, yaw: 0, speed: 0, blockedSeconds: 6.0 });
  const b = makeAgent(8, { x: 0.4, z: 6, yaw: Math.PI / 2, speed: 0, blockedSeconds: 6.0 });
  const active = new Map<number, TrafficAgentView>([[3, a], [8, b]]);

  const resA = evaluateTrafficAhead(a, 13, 8, 8.5, [], active);
  assert.equal(resA.blocked, false);
  assert.ok(resA.speedLimit > 6, 'lower id should receive right-of-way to break crossing deadlock');
});

test('isSignalRedAhead checks stop-line range and lateral alignment without freezing cars inside crossings', () => {
  const crossing: Crossing = { x: 0, z: 10, offset: 0 } as Crossing;
  let redSecond = 0;
  for (let t = 0; t < 40; t += 0.5) {
    if (isSignalRedAhead({ x: 0, z: 0, yaw: 0 }, [crossing], t)) {
      redSecond = t;
      break;
    }
  }
  assert.equal(isSignalRedAhead({ x: 0, z: 0, yaw: 0 }, [crossing], redSecond), true);
  assert.equal(isSignalRedAhead({ x: 0, z: 7, yaw: 0 }, [crossing], redSecond), false);
  assert.equal(isSignalRedAhead({ x: CITIZEN_TRAFFIC.crossingLateralLimit + 2, z: 0, yaw: 0 }, [crossing], redSecond), false);
});

test('buildVehicleSpatialGrid produces identical lookahead results to full map scan', () => {
  const ego = makeAgent(1, { x: 0, z: 0, yaw: 0, speed: 12 });
  const active = new Map<number, TrafficAgentView>([[1, ego]]);
  for (let i = 2; i <= 60; i++) {
    active.set(i, makeAgent(i, { x: ((i % 7) - 3) * 14, z: (i - 1) * 5, yaw: 0, speed: i === 4 ? 2 : 11 }));
  }
  const grid = buildVehicleSpatialGrid(active);
  const brute = evaluateTrafficAhead(ego, 13.5, 10, 8.5, [], active);
  const fast = evaluateTrafficAhead(ego, 13.5, 10, 8.5, [], active, grid);
  assert.deepEqual(fast, brute);
});

test('wrecks in sight stay until there are too many, then the farthest go first', () => {
  const { maxStandingWrecks, wreckSightMetres } = CITIZEN_TRAFFIC;
  const near = Array.from({ length: maxStandingWrecks }, (_, i) => ({ id: i, metres: 10 + i }));
  assert.deepEqual(wrecksToClear(near, near.length), []);
  assert.deepEqual(wrecksToClear(near, near.length + 2), [maxStandingWrecks - 1, maxStandingWrecks - 2]);
  assert.deepEqual(wrecksToClear([...near.slice(1), { id: 99, metres: wreckSightMetres + 1 }], near.length), [99]);
});
