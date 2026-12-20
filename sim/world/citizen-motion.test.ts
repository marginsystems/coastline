import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localMotion, type CitizenMotion } from './citizen-motion.ts';
import { createCitizenSimFromRegistry, stepCitizens } from './citizen-sim.ts';
import { buildCitizenWorld } from './citizens.ts';
import { MALIBU } from './malibu.ts';
import { townCrossings } from './town.ts';
import { buildWorld } from './world.ts';

test('commuters dispatch route and foot plans to the selected executor, then demote when unobserved', () => {
  const world = buildWorld(MALIBU);
  const registry = buildCitizenWorld(world);
  const sim = createCitizenSimFromRegistry(registry, townCrossings(world));
  const observers = registry.citizens.slice(0, 80).map(c => ({ x: c.workPark.roadX, z: c.workPark.roadZ }));
  const calls = new Set<string>();
  const motion: CitizenMotion = {
    drive(step) {
      calls.add(step.plan.kind);
      assert.ok(step.agent.inVehicle);
      localMotion.drive(step);
    },
    walk(step) {
      calls.add(step.plan.kind);
      assert.ok(!step.agent.inVehicle);
      localMotion.walk(step);
    },
    panic: localMotion.panic,
  };
  for (let i = 0; i < 20; i++) stepCitizens(sim, world, 500 + i, i, 0.25, observers, [], undefined, motion);
  assert.ok(calls.has('route'));
  assert.ok(calls.has('walk'));
  calls.clear();
  stepCitizens(sim, world, 520, 20, 0.25, [], [], undefined, motion);
  assert.equal(sim.active.size, 0);
  assert.equal(calls.size, 0);
});
