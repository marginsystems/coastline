import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCitizenSimFromRegistry, stepCitizens } from './citizen-sim.ts';
import { minObserverDistance } from './citizen-spawn.ts';
import { CITIZEN_SIM } from './citizen-state.ts';
import { isParkingManeuverPhase } from './citizen-steps.ts';
import { buildCitizenWorld } from './citizens.ts';
import { MALIBU } from './malibu.ts';
import { townCrossings } from './town.ts';
import { buildWorld } from './world.ts';

test('cars on the road are only created out of sight, and a player who was just moved finds a full street', () => {
  const world = buildWorld(MALIBU), registry = buildCitizenWorld(world);
  const sim = createCitizenSimFromRegistry(registry, townCrossings(world));
  const homes = registry.citizens.filter((c) => c.id >= 3);
  const here = { x: homes[0]?.workRoadX ?? 0, z: homes[0]?.workRoadZ ?? 0 };
  const known = new Set<number>();
  const drivers = (): number => [...sim.active.values()].filter((agent) => agent.inVehicle).length;
  for (let i = 0; i < 160; i++) {
    const seconds = i / 4;
    stepCitizens(sim, world, 495 + seconds, 10 + seconds, 0.25, [here]);
    for (const agent of sim.active.values()) {
      if (!agent.inVehicle || known.has(agent.id)) continue;
      known.add(agent.id);
      const metres = minObserverDistance(agent.x, agent.z, [here]);
      assert.ok(i === 0 || isParkingManeuverPhase(agent.phase) || metres > CITIZEN_SIM.sightMetres - 10, `${agent.phase} car appeared ${metres.toFixed(0)} m away after ${seconds} seconds`);
    }
  }
  assert.ok(known.size > 20, `${known.size} cars came by`);
  const far = homes.find((c) => Math.hypot(c.workRoadX - here.x, c.workRoadZ - here.z) > 600);
  assert.ok(far);
  const there = { x: far.workRoadX, z: far.workRoadZ };
  stepCitizens(sim, world, 535, 50, 0.25, [there]);
  assert.ok([...sim.active.values()].some((agent) => agent.inVehicle && minObserverDistance(agent.x, agent.z, [there]) < CITIZEN_SIM.sightMetres), `${drivers()} cars, none near the new place`);
});
