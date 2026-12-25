import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitTraffic } from './traffic-occupancy.ts';

const car = { x: 10, z: 20, yaw: 1, speed: 0, inVehicle: true, wrecked: false, phase: 'leaving-work-parking', transitionProgress: 0 } as const;

test('a car that has not set off counts as parked and everything else as traffic', () => {
  const active = new Map([
    { ...car, id: 1 },
    { ...car, id: 2, transitionProgress: 0.1 },
    { ...car, id: 3, phase: 'driving-home' as const },
    { ...car, id: 4, inVehicle: false, phase: 'at-work' as const },
  ].map((agent) => [agent.id, agent]));
  const { moving, waiting } = splitTraffic(active);
  assert.deepEqual([...moving.keys()], [2, 3, 4]);
  assert.deepEqual(waiting.map(({ id, parked, x, z, yaw }) => ({ id, parked, x, z, yaw })), [{ id: 1, parked: true, x: 10, z: 20, yaw: 1 }]);
  assert.equal(active.size, 4);
});
