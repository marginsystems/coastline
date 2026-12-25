import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CitizenSim } from '../../../sim/world/citizen-sim.ts';
import { evaluateCitizen, isWorkDay, type CitizenPhaseKind } from '../../../sim/world/citizens.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { buildCitizenActivity } from './citizen-activity.ts';
import { drivewayColliderId } from './citizen-activity-queries.ts';
import type { CitizenCarView } from './citizen-car-views.ts';

const world = buildWorld(MALIBU);
function minuteOfPhase(sim: CitizenSim, id: number, phase: CitizenPhaseKind, from: number): number {
  for (let minute = from; minute < from + 300; minute += 0.05) if (evaluateCitizen(sim.registry, id, minute).phase === phase) return minute;
  return assert.fail(`citizen ${id} is never ${phase}`);
}

for (const hasDriveway of [true, false]) {
  test(`a car that comes home to a house ${hasDriveway ? 'with' : 'without'} a driveway car never leaves the view and ends up parked and solid`, () => {
    const activity = buildCitizenActivity(world, async () => undefined);
    const { sim } = activity;
    const owner = sim.registry.citizens.find((c) => c.id >= 3 && isWorkDay(c.schedule, 0) && (world.houseLots[c.homeLotIndex]?.car !== null) === hasDriveway);
    assert.ok(owner);
    const { homeDrive: home } = owner, start = minuteOfPhase(sim, owner.id, 'pulling-in', owner.schedule.workEndMin);
    let arrived = 0, seen = false;
    for (let i = 0; i < 600 && arrived < 30; i++) {
      const seconds = i / 10;
      activity.step(start + seconds, 100 + seconds, 0.1, home.x + 25, home.z, []);
      const mine: readonly CitizenCarView[] = activity.carsNear(home.x + 25, home.z).filter((car) => car.citizenId === owner.id);
      seen ||= mine.length > 0;
      if (seen) assert.equal(mine.length, 1, `${mine.length} cars of the owner after ${seconds} seconds`);
      if (mine[0]?.parked) {
        arrived++;
        assert.ok(Math.hypot(mine[0].x - home.x, mine[0].z - home.z) < 0.01);
      }
    }
    assert.equal(arrived, 30, 'the car stands at home');
    const solid: Parameters<typeof activity.collectColliders>[0] = [];
    activity.collectColliders(solid);
    const id = hasDriveway ? drivewayColliderId(owner.homeLotIndex) : owner.id;
    assert.equal(solid.filter((car) => car.id === id && car.parked).length, 1);
    activity.dispose();
  });
}

for (const [place, metres] of [['home', 60], ['work', 60], ['work', 6]] as const) {
  test(`a car parked at ${place} ${metres} m from the player drives off from its own space`, () => {
    const activity = buildCitizenActivity(world, async () => undefined);
    const { sim } = activity;
    const owner = sim.registry.citizens.find((c) => c.id >= 3 && isWorkDay(c.schedule, 0) && c.workPark.id >= 0);
    assert.ok(owner);
    const space = place === 'home' ? owner.homeDrive : owner.workPark;
    const leaves = minuteOfPhase(sim, owner.id, place === 'home' ? 'backing-out' : 'leaving-work-parking', place === 'home' ? owner.schedule.departMin - 5 : owner.schedule.workEndMin - 5);
    let last: { x: number; z: number } = space, driving = false;
    for (let i = 0; i < 150; i++) {
      const seconds = i / 10;
      activity.step(leaves - 5 + seconds, 100 + seconds, 0.1, space.x + metres, space.z, []);
      const mine: readonly CitizenCarView[] = activity.carsNear(space.x, space.z).filter((car) => car.citizenId === owner.id);
      const car = mine[0];
      assert.ok(car && mine.length === 1, `${mine.length} cars of the owner after ${seconds} seconds`);
      assert.ok(Math.hypot(car.x - last.x, car.z - last.z) < 2, `the car jumps from ${last.x}, ${last.z} to ${car.x}, ${car.z}`);
      driving ||= !car.parked;
      last = { x: car.x, z: car.z };
    }
    assert.equal(driving, true);
    activity.dispose();
  });
}
