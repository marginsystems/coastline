import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCitizenSimFromRegistry, stepCitizens } from './citizen-sim.ts';
import { minObserverDistance } from './citizen-spawn.ts';
import { buildCitizenWorld, type CitizenPhaseKind } from './citizens.ts';
import { MALIBU } from './malibu.ts';
import { townCrossings } from './town.ts';
import { buildWorld } from './world.ts';

const LEAVING: readonly CitizenPhaseKind[] = ['backing-out', 'leaving-work-parking', 'leaving-leisure-parking'];
const DRIVE = { x: 0, z: 120, metresPerSecond: 18, seconds: 25, startMinute: 495 } as const;

test('no car is created on the road in front of a driving player, and the street is full at once after a move or a restart', () => {
  const world = buildWorld(MALIBU);
  const sim = createCitizenSimFromRegistry(buildCitizenWorld(world), townCrossings(world));
  let before = new Set<number>(), created = 0;
  for (let i = 0; i < DRIVE.seconds * 4; i++) {
    const seconds = i / 4, player = { x: DRIVE.x + DRIVE.metresPerSecond * seconds, z: DRIVE.z };
    stepCitizens(sim, world, DRIVE.startMinute + seconds, 10 + seconds, 0.25, [player]);
    for (const agent of sim.active.values()) {
      if (!agent.inVehicle || before.has(agent.id)) continue;
      created++;
      const metres = minObserverDistance(agent.x, agent.z, [player]);
      assert.ok(i === 0 || LEAVING.includes(agent.phase) || metres > 150, `a ${agent.phase} car appeared ${metres.toFixed(0)} m away after ${seconds} seconds`);
    }
    before = new Set(sim.activeVehicleIds);
  }
  assert.ok(created > 20, `${created} cars came by`);

  const moved = { x: -400, z: 120 };
  const nearby = (): number => [...sim.active.values()].filter((agent) => agent.inVehicle && minObserverDistance(agent.x, agent.z, [moved]) < 150).length;
  assert.equal(nearby(), 0);
  stepCitizens(sim, world, DRIVE.startMinute + DRIVE.seconds, 10 + DRIVE.seconds, 0.25, [moved]);
  const full = nearby();
  assert.ok(full > 0, 'cars are there at once after the player was moved');
  sim.active.clear();
  sim.activeVehicleIds.clear();
  stepCitizens(sim, world, DRIVE.startMinute + DRIVE.seconds + 0.25, 10.25 + DRIVE.seconds, 0.25, [moved]);
  assert.ok(nearby() >= full - 2, `${nearby()} of ${full} cars came back in the same place after the town was cleared`);

  const handedOver = { x: 200, z: -280 }, there = new Set(sim.activeVehicleIds);
  sim.promotedObservers = null;
  stepCitizens(sim, world, DRIVE.startMinute + DRIVE.seconds + 0.5, 10.5 + DRIVE.seconds, 0.25, [handedOver]);
  const popped = [...sim.active.values()].filter((agent) => agent.inVehicle && !there.has(agent.id) && !LEAVING.includes(agent.phase)
    && minObserverDistance(agent.x, agent.z, [handedOver]) < 150);
  assert.equal(popped.length, 0, 'a city that is handed over with its cars gets no new ones in view');
});
