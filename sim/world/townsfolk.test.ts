import assert from 'node:assert/strict';
import test from 'node:test';
import { createCitizenSim, encodeCitizenSnapshots, stepCitizens } from './citizen-sim.ts';
import { CITIZEN_SYNC, decodeCitizenSnapshot } from './citizen-sync.ts';
import { buildCitizenWorld, evaluateCitizen } from './citizens.ts';
import { householdOf } from './households.ts';
import { MALIBU } from './malibu.ts';
import { onAnyRoad } from './roads.ts';
import { TOWNSFOLK } from './townsfolk.ts';
import { WORLD_CLOCK } from './world-clock.ts';
import { buildWorld, pushOutOfBlocks, sandStartAt } from './world.ts';

const DT = 1 / 60;
const world = buildWorld(MALIBU);
const registry = buildCitizenWorld(world);
const folk = registry.citizens.slice(registry.residents);

test('townspeople fill the streets and the shoreline, on foot and without cars', () => {
  assert.ok(folk.length > 800, `${folk.length} townspeople`);
  assert.ok(folk.filter(({ homeDoorX, homeDoorZ }) => homeDoorZ > sandStartAt(world, homeDoorX)).length > 40);
  for (const [index, profile] of folk.entries()) {
    assert.equal(profile.id, registry.residents + index);
    assert.equal(profile.weekendRouteId, null);
    assert.ok(profile.outing);
  }
});

test('every walk keeps off the road and out of walls and street furniture', () => {
  for (const { leisureLoop } of folk) {
    for (const [i, from] of leisureLoop.waypoints.entries()) {
      const to = leisureLoop.waypoints[i + 1];
      if (!to) continue;
      const steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z));
      for (let k = 0; k <= steps; k++) {
        const x: number = from.x + (to.x - from.x) * k / Math.max(1, steps), z: number = from.z + (to.z - from.z) * k / Math.max(1, steps);
        assert.ok(!onAnyRoad(world.index, x, z, 0), `${x},${z} is on a road`);
        assert.equal(pushOutOfBlocks(world, x, z, 0.2, 0, TOWNSFOLK.bodyHeight), null, `${x},${z} is inside something`);
      }
    }
  }
});

test('poles and planters do not empty the shopping streets', () => {
  for (const [name, x, z] of [['Surfrider', 18, 318], ['Main Street', 0, -80], ['Harbor Boulevard', 400, 120], ['Canyon Crest', -300, -480]] as const) {
    const near = folk.filter(({ leisureLoop }) => leisureLoop.waypoints.some((point) => Math.hypot(point.x - x, point.z - z) < 80));
    assert.ok(near.length >= 10, `${near.length} walks near ${name}`);
  }
});

test('people are about in the morning when the game opens, and gone in the dead of night', () => {
  const outAt = (hour: number): number => folk.filter(({ id }) => evaluateCitizen(registry, id, hour * 60).phase === 'at-leisure').length;
  const breakfast = folk.filter(({ id }) => evaluateCitizen(registry, id, 7.8 * 60).phase === 'at-home');
  assert.ok(breakfast.length > 0 && breakfast.length < folk.length * 0.25);
  assert.ok(breakfast.every((profile) => profile.familyRole && householdOf(registry, profile.id).length > 1));
  assert.equal(outAt(7.8) + breakfast.length, folk.length);
  assert.equal(outAt(14), folk.length);
  assert.equal(outAt(3), 0);
  const evening = outAt(22);
  assert.ok(evening > folk.length * 0.3 && evening < folk.length * 0.8, `${evening} out at 22:00`);
});

test('walkers in view stroll at a steady pace and never vanish at bedtime', () => {
  const sim = createCitizenSim(world), observers = [{ x: 0, z: 165 }];
  const last = new Map<number, { x: number; z: number }>();
  let steps = 0, moving = 0;
  for (let i = 0; i < 900; i++) {
    stepCitizens(sim, world, 13 * 60 + i * DT, i * DT, DT, observers);
    for (const agent of sim.active.values()) {
      if (!agent.profile.outing) continue;
      const before = last.get(agent.id);
      if (before) {
        const moved = Math.hypot(agent.x - before.x, agent.z - before.z);
        assert.ok(moved < 0.12, `walker ${agent.id} jumped ${moved}`);
        steps++;
        if (moved > 0.005) moving++;
      }
      last.set(agent.id, { x: agent.x, z: agent.z });
    }
  }
  assert.ok(last.size > 20, `${last.size} walkers near Main Street`);
  assert.ok(moving > steps * 0.6, `${moving} of ${steps} steps moved`);
  stepCitizens(sim, world, 24 * 60 + 200, 20, DT, observers);
  const kept = [...last.keys()].filter((id) => sim.active.get(id)?.phase === 'at-leisure');
  assert.equal(kept.length, last.size);
});

test('two townspeople on the same walk go side by side, not inside each other', () => {
  const sim = createCitizenSim(world);
  stepCitizens(sim, world, 13 * 60, 0, DT, [{ x: 0, z: 165 }]);
  const one = [...sim.active.values()].find(({ profile, walking, transitionProgress: at }) => profile.outing && walking && at < 0.2);
  assert.ok(one);
  const two = { ...one, id: 100_000, turn: undefined };
  sim.active.set(two.id, two);
  let together = 0;
  for (let i = 0; i < 240; i++) {
    stepCitizens(sim, world, 13 * 60 + i * DT, i * DT, DT, [{ x: one.x, z: one.z }]);
    if (i >= 180 && Math.hypot(one.x - two.x, one.z - two.z) < 0.4) together++;
  }
  assert.equal(together, 0);
});

test('a crowd never pushes a nearby car out of what a player is sent', () => {
  const sim = createCitizenSim(world), at = { x: 1000, z: 100 };
  for (let i = 0; i < 60; i++) stepCitizens(sim, world, 7.85 * 60 + i * DT, i * DT, DT, [at]);
  const walker = [...sim.active.values()].find((agent) => agent.profile.outing);
  assert.ok(walker);
  assert.ok([...sim.active.values()].filter((agent) => agent.inVehicle).length > 10);
  for (let i = 0; i < CITIZEN_SYNC.maxSnapCount; i++) {
    const turn = i * 2.4, away = 105 + i * 0.4, id = 100_000 + i;
    sim.active.set(id, { ...walker, id, x: at.x + Math.cos(turn) * away, z: at.z + Math.sin(turn) * away });
  }
  const sent = new Set(encodeCitizenSnapshots(sim, at.x, at.z).map((tuple) => decodeCitizenSnapshot(tuple)?.id));
  assert.equal(sent.size, CITIZEN_SYNC.maxSnapCount);
  for (const agent of sim.active.values()) {
    if (agent.inVehicle && Math.hypot(agent.x - at.x, agent.z - at.z) < 170) assert.ok(sent.has(agent.id), `car ${agent.id} was dropped`);
  }
});

test('a walker out of sight covers ground at walking speed on the game clock', () => {
  const profile = folk.find(({ id }) => evaluateCitizen(registry, id, 12 * 60).phase === 'at-leisure');
  assert.ok(profile);
  const progress = (minutes: number): number => evaluateCitizen(registry, profile.id, 12 * 60 + minutes).progress;
  const seconds = 5, share = (progress(seconds * WORLD_CLOCK.defaultScale / 60) - progress(0) + 1) % 1;
  assert.ok(Math.abs(share * profile.leisureLoop.totalLength / seconds - TOWNSFOLK.walkSpeedMs) < 0.01);
});

test('partners, siblings and adult children have their own identities, places and daily walks', () => {
  assert.ok(registry.households.size > 200);
  const roles = new Set<string>();
  for (const [lot, members] of registry.households) {
    assert.equal(members[0]?.id, registry.homePrimaryByLot.get(lot));
    assert.equal(new Set(members.map((p) => p.name)).size, members.length);
    assert.equal(new Set(members.map((p) => p.seed)).size, members.length);
    for (const member of members.slice(1)) {
      assert.ok(member.familyRole);
      roles.add(member.familyRole);
      assert.equal(householdOf(registry, member.id), members);
      assert.equal(member.homeLotIndex, lot);
      assert.equal(member.homeDoorId, members[0]?.homeDoorId);
      const home = evaluateCitizen(registry, member.id, 3 * 60);
      assert.equal(home.phase, 'sleeping');
      assert.equal(home.x, member.homeInsideX);
      assert.equal(home.z, member.homeInsideZ);
      assert.equal(evaluateCitizen(registry, member.id, 14 * 60).phase, 'at-leisure');
    }
  }
  assert.deepEqual(roles, new Set(['spouse', 'sibling', 'adult-child']));
});
