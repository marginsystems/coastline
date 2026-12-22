import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCitizenSim, stepCitizens } from './citizen-sim.ts';
import { stepWalkTowardEndpoint } from './citizen-panic.ts';
import { MALIBU } from './malibu.ts';
import { buildWorld, pushOutOfBlocks } from './world.ts';

const world = buildWorld(MALIBU);
const TICK = 1 / 20;

function walker(x: number, z: number) {
  const sim = createCitizenSim(world);
  const observers = sim.registry.citizens.slice(0, 80).map((c) => ({ x: c.workPark.roadX, z: c.workPark.roadZ }));
  for (let i = 0; i < 4; i++) stepCitizens(sim, world, 500 + i, i, 0.25, observers);
  const agent = [...sim.active.values()][0];
  assert.ok(agent);
  return Object.assign(agent, { x, z, inVehicle: false, indoor: false, transitionProgress: 0, panicDisplaced: true });
}

test('a walker who appears where two solids overlap walks out instead of bouncing between them', () => {
  const push = pushOutOfBlocks(world, -37.06, -320.46, 0.5, 0, 1.8);
  assert.ok(push);
  const agent = walker(-37.06, -320.46);
  let fastest = 0;
  for (let i = 0; i < 40; i++) {
    const { x, z } = agent;
    stepWalkTowardEndpoint(world, agent, -94, -273.67, -16, -333.09, 1.55, TICK, true);
    if (i > 0) fastest = Math.max(fastest, Math.hypot(agent.x - x, agent.z - z) / TICK);
  }
  assert.ok(fastest < 4, `moved at ${fastest.toFixed(1)} m/s`);
});

test('a walker in a gap narrower than its body never steps into the houses beside it', () => {
  const [near, far] = [world.blocks.find((b) => Math.abs(b.maxZ - 378.28) < 0.01 && b.minX > 890), world.blocks.find((b) => Math.abs(b.minZ - 378.75) < 0.01 && b.minX > 890)];
  assert.ok(near && far);
  const x = (Math.max(near.minX, far.minX) + Math.min(near.maxX, far.maxX)) / 2;
  const z = (near.maxZ + far.minZ) / 2;
  assert.equal(pushOutOfBlocks(world, x, z, 0.1, 0, 1.8), null);
  for (const side of [-1, 1]) {
    const agent = walker(x, z);
    for (let i = 0; i < 60; i++) {
      const from = { x: agent.x, z: agent.z };
      stepWalkTowardEndpoint(world, agent, x, z, x + 1, z + side * 20, 1.55, TICK, true);
      assert.equal(pushOutOfBlocks(world, agent.x, agent.z, 0, 0, 1.8), null, `inside a house at ${agent.x.toFixed(2)}, ${agent.z.toFixed(2)}`);
      assert.ok(Math.hypot(agent.x - from.x, agent.z - from.z) / TICK < 4);
    }
  }
});

test('a walker still slides around the outside of a building', () => {
  const block = world.blocks.find((b) => !world.structures.towers.upperSolids.has(b) && b.maxX - b.minX > 12 && b.maxZ - b.minZ > 12);
  assert.ok(block);
  const z = (block.minZ + block.maxZ) / 2;
  const agent = walker(block.minX - 0.6, z);
  for (let i = 0; i < 20; i++) stepWalkTowardEndpoint(world, agent, block.minX - 5, z, block.maxX + 5, z + 1, 1.55, TICK, true);
  assert.ok(agent.x < block.minX, `walked to ${agent.x.toFixed(2)} through ${block.minX.toFixed(2)}`);
});
