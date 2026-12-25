import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCitizenSimFromRegistry, stepCitizens } from './citizen-sim.ts';
import { minObserverDistance } from './citizen-spawn.ts';
import { isParkingManeuverPhase } from './citizen-steps.ts';
import { buildCitizenWorld } from './citizens.ts';
import { MALIBU } from './malibu.ts';
import { townCrossings } from './town.ts';
import { buildWorld } from './world.ts';

const DRIVE = { x: 0, z: 120, metresPerSecond: 18, seconds: 25, startMinute: 495 } as const;

test('no car is created on the road in front of a driving player, and a player who was just moved finds a full street', () => {
  const world = buildWorld(MALIBU);
  const sim = createCitizenSimFromRegistry(buildCitizenWorld(world), townCrossings(world));
  const known = new Set<number>();
  for (let i = 0; i < DRIVE.seconds * 4; i++) {
    const seconds = i / 4, player = { x: DRIVE.x + DRIVE.metresPerSecond * seconds, z: DRIVE.z };
    stepCitizens(sim, world, DRIVE.startMinute + seconds, 10 + seconds, 0.25, [player]);
    for (const agent of sim.active.values()) {
      if (!agent.inVehicle || known.has(agent.id)) continue;
      known.add(agent.id);
      const metres = minObserverDistance(agent.x, agent.z, [player]);
      assert.ok(i === 0 || isParkingManeuverPhase(agent.phase) || metres > 150, `a ${agent.phase} car appeared ${metres.toFixed(0)} m away after ${seconds} seconds`);
    }
  }
  assert.ok(known.size > 20, `${known.size} cars came by`);

  const moved = { x: -400, z: 120 };
  const nearby = (): number => [...sim.active.values()].filter((agent) => agent.inVehicle && minObserverDistance(agent.x, agent.z, [moved]) < 150).length;
  assert.equal(nearby(), 0);
  stepCitizens(sim, world, DRIVE.startMinute + DRIVE.seconds, 10 + DRIVE.seconds, 0.25, [moved]);
  assert.ok(nearby() > 0, 'cars are there at once after the player was moved');
});
