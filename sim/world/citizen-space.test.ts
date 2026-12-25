import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stepLeisureStroll, stepWalkTowardEndpoint } from './citizen-panic.ts';
import { createCitizenSim, stepCitizens } from './citizen-sim.ts';
import { crowdOf, CITIZEN_SPACE } from './citizen-space.ts';
import type { MaterializedCitizen } from './citizen-state.ts';
import { MALIBU } from './malibu.ts';
import { buildWorld, pushOutOfBlocks, sandStartAt } from './world.ts';

const world = buildWorld(MALIBU);
const DT = 1 / 30, PACE = 1.4, SHOULDERS = 0.4;
const sand = { x: 0, z: sandStartAt(world, 0) + 12 };

function people(count: number): MaterializedCitizen[] {
  const sim = createCitizenSim(world);
  stepCitizens(sim, world, 13 * 60, 0, DT, [{ x: 0, z: 165 }]);
  const picked = [...sim.active.values()].filter((agent) => agent.profile.outing).slice(0, count);
  assert.equal(picked.length, count);
  return picked.map((agent) => Object.assign(agent, { x: sand.x, z: sand.z, yaw: 0, vx: 0, vz: 0, walking: true, turn: undefined }));
}

const gapOf = (a: MaterializedCitizen, b: MaterializedCitizen): number => Math.hypot(a.x - b.x, a.z - b.z);

test('the sand used here is open ground', () => {
  for (let x = -3; x <= 12; x++) for (let z = -3; z <= 3; z++) assert.equal(pushOutOfBlocks(world, sand.x + x, sand.z + z, 0.6, 0, 1.8), null);
});

test('two strollers on the same line walk side by side instead of inside each other', () => {
  const pair = people(2);
  let touching = 0, turned = 0;
  for (let i = 0; i < 8 / DT; i++) {
    const crowd = crowdOf(pair);
    for (const agent of pair) {
      const yaw = agent.yaw;
      stepLeisureStroll(world, agent, { x: sand.x + i * DT * PACE * 0.8 + 0.85, z: sand.z, yaw: Math.PI / 2, walking: true }, PACE, DT, [], [], crowd);
      if (i > 3 / DT) turned = Math.max(turned, Math.abs(agent.yaw - yaw) / DT);
    }
    const [a, b] = pair;
    assert.ok(a && b);
    if (i > 2 / DT && gapOf(a, b) < SHOULDERS) touching++;
  }
  assert.equal(touching, 0);
  assert.ok(turned < 0.6, `still turning at ${turned.toFixed(2)} rad/s`);
});

test('two people who meet head on both keep right and pass', () => {
  const [a, b] = people(2);
  assert.ok(a && b);
  Object.assign(a, { x: sand.x, yaw: Math.PI / 2 });
  Object.assign(b, { x: sand.x + 9, yaw: -Math.PI / 2 });
  let nearest = 9;
  for (let i = 0; i < 9 / DT && a.x < sand.x + 8.5; i++) {
    const crowd = crowdOf([a, b]);
    stepWalkTowardEndpoint(world, a, sand.x, sand.z, sand.x + 9, sand.z, PACE, DT, true, [], [], crowd);
    stepWalkTowardEndpoint(world, b, sand.x + 9, sand.z, sand.x, sand.z, PACE, DT, true, [], [], crowd);
    nearest = Math.min(nearest, gapOf(a, b));
  }
  assert.ok(nearest > SHOULDERS, `passed with ${nearest.toFixed(2)} m between them`);
  assert.ok(a.x > sand.x + 8, `stopped at ${(a.x - sand.x).toFixed(1)} m`);
});

test('a walker goes round someone who stands in the way', () => {
  const [walker, standing] = people(2);
  assert.ok(walker && standing);
  Object.assign(standing, { x: sand.x + 4, walking: false });
  let nearest = 9;
  for (let i = 0; i < 9 / DT && walker.x < sand.x + 8.5; i++) {
    stepWalkTowardEndpoint(world, walker, sand.x, sand.z, sand.x + 9, sand.z, PACE, DT, true, [], [], crowdOf([walker, standing]));
    nearest = Math.min(nearest, gapOf(walker, standing));
  }
  assert.ok(nearest > SHOULDERS, `passed with ${nearest.toFixed(2)} m between them`);
  assert.ok(walker.x > sand.x + 8);
});

test('a walker leaves a shoulder of room to someone standing beside the line, and no more', () => {
  for (const beside of [0.3, -0.3]) {
    const [walker, standing] = people(2);
    assert.ok(walker && standing);
    Object.assign(standing, { x: sand.x + 4, z: sand.z + beside, walking: false });
    let widest = 0;
    for (let i = 0; i < 9 / DT && walker.x < sand.x + 8.5; i++) {
      stepWalkTowardEndpoint(world, walker, sand.x, sand.z, sand.x + 9, sand.z, PACE, DT, true, [], [], crowdOf([walker, standing]));
      widest = Math.max(widest, (sand.z - walker.z) * Math.sign(beside));
    }
    assert.ok(widest > 0.25 && widest < 0.5, `went ${widest.toFixed(2)} m aside`);
  }
});

test('someone who only waits near a lunch spot does not take it', () => {
  const [walker, waiting] = people(2), spot = { x: sand.x + 3, z: sand.z };
  assert.ok(walker && waiting);
  Object.assign(walker, { phase: 'walking-to-lunch', transitionProgress: 0 });
  Object.assign(waiting, { x: spot.x - 0.9, z: sand.z + 0.6, phase: 'walking-to-lunch', walking: false });
  for (let i = 0; i < 6 / DT && walker.transitionProgress < 1; i++) {
    stepWalkTowardEndpoint(world, walker, sand.x, sand.z, spot.x, spot.z, PACE, DT, true, [], [], crowdOf([walker, waiting]));
  }
  assert.ok(Math.hypot(walker.x - spot.x, walker.z - spot.z) < 0.5);
});

test('people who share a lunch spot stand beside each other', () => {
  const group = people(3), spot = { x: sand.x + 6, z: sand.z };
  for (const [i, agent] of group.entries()) Object.assign(agent, { x: sand.x - i * 1.2, phase: 'walking-to-lunch', transitionProgress: 0 });
  for (let i = 0; i < 12 / DT; i++) {
    const crowd = crowdOf(group);
    for (const agent of group) {
      if (agent.transitionProgress < 1) stepWalkTowardEndpoint(world, agent, sand.x, sand.z, spot.x, spot.z, PACE, DT, true, [], [], crowd);
      else Object.assign(agent, { walking: false, phase: 'at-lunch' });
    }
  }
  for (const [i, a] of group.entries()) {
    assert.equal(a.transitionProgress, 1);
    assert.ok(Math.hypot(a.x - spot.x, a.z - spot.z) < 2.5);
    for (const b of group.slice(i + 1)) assert.ok(gapOf(a, b) > SHOULDERS, `${gapOf(a, b).toFixed(2)} m apart`);
  }
});

test('it makes no difference in which order people are stepped', () => {
  const walk = (backwards: boolean): string[] => {
    const group = people(4);
    for (const [i, agent] of group.entries()) Object.assign(agent, { x: sand.x + i * 1.2, z: sand.z + (i % 2) * 0.2, yaw: i % 2 ? -Math.PI / 2 : Math.PI / 2 });
    const order = backwards ? [...group].reverse() : group;
    for (let i = 0; i < 4 / DT; i++) {
      const crowd = crowdOf(group);
      for (const agent of order) {
        const west = group.indexOf(agent) % 2 === 1, near = west ? sand.x + 9 : sand.x - 3, far = west ? sand.x - 3 : sand.x + 9;
        stepWalkTowardEndpoint(world, agent, near, sand.z, far, sand.z, PACE, DT, true, [], [], crowd);
      }
    }
    return group.map(({ x, z }) => `${x}, ${z}`);
  };
  assert.deepEqual(walk(true), walk(false));
});

test('people indoors and in cars take no room on the pavement', () => {
  const [a, b, c] = people(3);
  assert.ok(a && b && c);
  a.indoor = true;
  b.inVehicle = true;
  assert.deepEqual([...crowdOf([a, b, c]).values()].flat().map(({ id }) => id), [c.id]);
  assert.ok(CITIZEN_SPACE.gap > SHOULDERS);
});
