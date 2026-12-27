import assert from 'node:assert/strict';
import test from 'node:test';
import { createCitizenSim, stepCitizens } from './citizen-sim.ts';
import { createHomeVisits, type HomeResponse } from './home-visits.ts';
import { MALIBU } from './malibu.ts';
import { buildWorld } from './world.ts';
import { WORLD_CLOCK } from './world-clock.ts';

const world = buildWorld(MALIBU);
const sim = createCitizenSim(world);
const visits = createHomeVisits(world, sim);
const dt = 1 / 30;

test('a family warns a visitor, calls for help and only shoves within reach on its own floor', () => {
  const owner = sim.registry.citizens[769];
  assert.ok(owner);
  const guest = { x: owner.homeDoorX, z: owner.homeDoorZ - 0.8, y: owner.homeFloorY, aiming: false, vulnerable: true };
  let elapsed = 0;
  const stay = (seconds: number) => {
    const events: HomeResponse[] = [];
    for (let i = 0; i < seconds / dt; i++) {
      elapsed += dt;
      stepCitizens(sim, world, WORLD_CLOCK.defaultStartMinutes, elapsed, dt, [guest]);
      const response = visits.step(sim.active.values(), guest, dt);
      if (response) events.push(response);
    }
    return events;
  };
  const [warning] = stay(1.5);
  assert.ok(warning?.line && !warning.shove);
  assert.ok([...sim.active.values()].some((other) => other.activityLabel === 'Taking cover'));
  const ignored = stay(11);
  assert.equal(ignored.filter((e) => e.callPolice).length, 1);
  const strike = ignored.find((e) => e.shove);
  assert.ok(strike && Math.hypot(strike.x - guest.x, strike.z - guest.z) < 1.3);
  guest.y += 3;
  assert.equal(stay(4).length, 0);
  guest.y -= 3;
  guest.z = owner.homeDoorZ + 0.8;
  assert.equal(stay(1).length, 0);
  guest.z = owner.homeDoorZ - 0.8;
  const [again] = stay(1.5);
  assert.ok(again);
  assert.ok(visits.apologize(again.id));
  assert.equal(visits.apologize(again.id), false);
  assert.equal(stay(10).some((e) => e.callPolice), false);
  guest.aiming = true;
  assert.ok(stay(2).some((e) => e.callPolice));
});
