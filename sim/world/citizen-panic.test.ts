import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCitizenSim, stepCitizens } from './citizen-sim.ts';
import { standClear, stepLeisureStroll, stepWalkTowardEndpoint } from './citizen-panic.ts';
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

test('a stroller whose route crosses a building walks around it without passing through or teleporting', () => {
  const block = world.blocks.find((b) => {
    const wide = b.maxX - b.minX, deep = b.maxZ - b.minZ;
    if (wide < 8 || wide > 26 || deep < 8 || deep > 26) return false;
    for (let x = b.minX - 1.5; x <= b.maxX + 1.5; x += 1) for (const z of [b.minZ - 1.5, b.maxZ + 1.5]) if (pushOutOfBlocks(world, x, z, 0.8, 0, 1.8)) return false;
    for (let z = b.minZ - 1.5; z <= b.maxZ + 1.5; z += 1) for (const x of [b.minX - 1.5, b.maxX + 1.5]) if (pushOutOfBlocks(world, x, z, 0.8, 0, 1.8)) return false;
    return true;
  });
  assert.ok(block);
  const x = (block.minX + block.maxX) / 2;
  const agent = walker(x, block.minZ - 1.5), goal = { x: x + 0.7, z: block.maxZ + 1.5, yaw: 0, walking: true };
  let furthestStep = 0, widest = 0, inside = 0, still = 0, ticks = 0;
  for (; ticks < 60 * 60 && Math.hypot(goal.x - agent.x, goal.z - agent.z) > 0.8; ticks++) {
    const { x: fromX, z: fromZ } = agent;
    stepLeisureStroll(world, agent, goal, 1.5, 1 / 60);
    furthestStep = Math.max(furthestStep, Math.hypot(agent.x - fromX, agent.z - fromZ));
    widest = Math.max(widest, Math.abs(agent.x - x));
    if (pushOutOfBlocks(world, agent.x, agent.z, 0.4, 0, 1.8)) inside++;
    if (ticks > 30 && !agent.walking) still++;
  }
  assert.ok(ticks < 60 * 60, 'never arrived');
  assert.equal(inside, 0);
  assert.equal(still, 0);
  assert.ok(widest > (block.maxX - block.minX) / 2, String(widest));
  assert.ok(furthestStep < 0.08, String(furthestStep));
});

test('a stroller who turns back keeps stepping for every metre of ground covered', () => {
  const block = world.blocks.find((b) => {
    for (let along = -8; along <= 8; along += 0.5) if (pushOutOfBlocks(world, b.minX - 6 + along, b.minZ - 6, 0.9, 0, 1.8)) return false;
    return true;
  });
  assert.ok(block);
  const x = block.minX - 6, z = block.minZ - 6, agent = walker(x, z);
  Object.assign(agent, { yaw: Math.PI / 2, walking: true, turn: undefined });
  let ground = 0, sliding = 0;
  const strideBefore = agent.stride;
  for (let i = 0; i < 60 * 8; i++) {
    const { x: fromX, z: fromZ } = agent;
    stepLeisureStroll(world, agent, { x: x + (Math.floor(i / 60) % 2 ? -4 : 4), z, yaw: 0, walking: true }, 1.5, 1 / 60);
    const moved = Math.hypot(agent.x - fromX, agent.z - fromZ);
    ground += moved;
    if (moved * 60 > 0.3 && !agent.walking) sliding++;
  }
  assert.ok(ground > 4, String(ground));
  assert.equal(sliding, 0);
  assert.ok(Math.abs(agent.stride - strideBefore - ground) < 0.02, `${agent.stride - strideBefore} of ${ground}`);
});

test('a commuter who starts inside a building is placed on open ground beside it', () => {
  const block = world.blocks.find((b) => b.maxX - b.minX > 12 && b.maxZ - b.minZ > 12 && pushOutOfBlocks(world, (b.minX + b.maxX) / 2, b.minZ + 2, 0, 0, 1.8));
  assert.ok(block);
  const x = (block.minX + block.maxX) / 2, z = block.minZ + 2, spot = standClear(world, x, z);
  assert.equal(pushOutOfBlocks(world, spot.x, spot.z, 0.45, 0, 1.8), null);
  assert.ok(Math.hypot(spot.x - x, spot.z - z) < 12);
});

test('a commuter squeezed between a car and a building stays out of the wall', () => {
  const block = world.blocks.find((b) => b.maxX - b.minX > 30 && b.maxZ - b.minZ > 30);
  assert.ok(block);
  const x = block.minX - 0.9, base = walker(x, block.minZ + 4), dt = 1 / 30;
  for (let i = 0; i < 6 / dt; i++) {
    const car = { x: x - 1.3 + Math.min(0.9, i * dt * 0.4), z: base.z, yaw: 0, vx: 0, vz: 0, halfWidth: 0.95, halfLength: 2.4 };
    stepWalkTowardEndpoint(world, base, x, block.minZ + 4, x, block.maxZ - 4, 1.5, dt, true, [car], []);
    assert.equal(pushOutOfBlocks(world, base.x, base.z, 0, 0, 1.8), null, `${i}: ${base.x}, ${base.z}`);
  }
});
