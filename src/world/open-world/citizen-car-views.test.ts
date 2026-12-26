import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CITIZEN_SIM, type CitizenSim } from '../../../sim/world/citizen-sim.ts';
import { evaluateCitizen, isWorkDay, type CitizenPhaseKind } from '../../../sim/world/citizens.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { buildCitizenActivity, CITIZEN_VIEW } from './citizen-activity.ts';
import { drivewayColliderId } from './citizen-activity-queries.ts';
import { listHomeCars, type CitizenCarView } from './citizen-car-views.ts';

const world = buildWorld(MALIBU);
function minuteOfPhase(sim: CitizenSim, id: number, phase: CitizenPhaseKind, from: number): number {
  for (let minute = from; minute < from + 300; minute += 0.05) if (evaluateCitizen(sim.registry, id, minute).phase === phase) return minute;
  return assert.fail(`citizen ${id} is never ${phase}`);
}

for (const hasDriveway of [true, false]) {
  test(`a car that comes home to a house ${hasDriveway ? 'with' : 'without'} a driveway car never leaves the view and ends up parked and solid`, () => {
    const activity = buildCitizenActivity(world, async () => undefined);
    const { sim } = activity;
    const owner = sim.registry.citizens.find((c) => c.id >= 3 && isWorkDay(c.schedule, 0) && world.houseLots[c.homeLotIndex]?.berth && (world.houseLots[c.homeLotIndex]?.car !== null) === hasDriveway);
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
    const owner = sim.registry.citizens.find((c) => c.id >= 3 && isWorkDay(c.schedule, 0) && c.workPark.id >= 0 && world.houseLots[c.homeLotIndex]?.berth);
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

test('parked cars reach as far as moving ones, and none is left out however many there are', () => {
  const activity = buildCitizenActivity(world, async () => undefined);
  const { sim } = activity;
  const parked = sim.registry.citizens.find((c) => c.id >= 3 && isWorkDay(c.schedule, 0) && c.workPark.id >= 0);
  assert.ok(parked);
  const noon = 720, from = (metres: number): readonly CitizenCarView[] => {
    activity.step(noon, 100, 0.25, parked.workPark.x + metres, parked.workPark.z, []);
    return activity.carsNear(parked.workPark.x + metres, parked.workPark.z);
  };
  assert.ok(from(CITIZEN_SIM.despawnRadius - 5).some((car) => car.citizenId === parked.id && car.parked), 'a parked car 250 m away is drawn');
  const crowd = [...sim.active.values()][0];
  assert.ok(crowd);
  for (let i = 0; i < CITIZEN_VIEW.capacity + 40; i++) sim.active.set(10000 + i, { ...crowd, id: 10000 + i, inVehicle: true, x: parked.workPark.x + 200, z: parked.workPark.z });
  const cars = activity.carsNear(parked.workPark.x, parked.workPark.z);
  assert.ok(cars.length > CITIZEN_VIEW.capacity && cars.some((car) => car.citizenId === parked.id), 'the parked car next to the player is offered to the drawing code, which keeps the nearest');
  activity.dispose();
});

test('a drive too short for a car keeps it in the garage instead of across the sidewalk', () => {
  const { sim } = buildCitizenActivity(world, async () => undefined), shown = new Set(listHomeCars(world, sim).map(({ lotIndex }) => lotIndex));
  const short = world.houseLots.flatMap(({ berth }, i) => berth ? [] : [i]);
  assert.ok(short.length > 0 && short.length < 60);
  assert.ok(short.every((lot) => !shown.has(lot)));
  assert.equal(shown.size, world.houseLots.length - short.length);
});
