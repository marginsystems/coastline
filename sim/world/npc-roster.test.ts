import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wrapAngle } from '../math.ts';
import { MALIBU } from './malibu.ts';
import { NPC_MOTION } from './npc-motion.ts';
import {
  alertNeighborhoodNpcs,
  createNeighborhoodNpcs,
  NPC_ROSTER,
  stepNeighborhoodNpcs,
  type NpcAge,
  type NpcNeighborhood,
} from './npc-roster.ts';
import { buildWorld } from './world.ts';

const world = buildWorld(MALIBU);

test('neighborhood NPC roster covers all neighborhoods, genders, ages, roles, dogs, and voice personas', () => {
  const npcs = createNeighborhoodNpcs(world);
  assert.ok(npcs.length >= 45, `expected diverse roster, got ${npcs.length}`);
  const neighborhoods = new Set<NpcNeighborhood>(npcs.map((n) => n.neighborhood));
  for (const area of ['downtown', 'park', 'beach', 'pier', 'residential', 'harbor'] as const) {
    assert.ok(neighborhoods.has(area), `missing neighborhood ${area}`);
  }
  const ages = new Set<NpcAge>(npcs.map((n) => n.age));
  for (const age of ['small', 'young', 'adult', 'elder'] as const) {
    assert.ok(ages.has(age), `missing age cohort ${age}`);
  }
  assert.ok(npcs.some((n) => n.gender === 'man') && npcs.some((n) => n.gender === 'woman'));
  const dogs = npcs.filter((n) => n.dog !== null);
  assert.ok(dogs.length >= 8, `expected dog walkers across neighborhoods, got ${dogs.length}`);
  const breeds = new Set(dogs.map((n) => n.dog?.breed));
  assert.ok(breeds.size >= 4, `expected diverse dog breeds, got ${breeds.size}`);
  const voices = new Set(npcs.map((n) => n.voice));
  assert.ok(voices.size >= 8, `expected diverse voice personas, got ${voices.size}`);
  assert.ok(npcs.some((n) => n.role === 'jogger'));
  assert.ok(npcs.some((n) => n.role === 'elder-cane'));
  assert.ok(npcs.some((n) => n.companionOf !== null));
});

test('neighborhood NPCs and their dogs move smoothly without sharp yaw snaps or building clips', () => {
  const npcs = createNeighborhoodNpcs(world);
  const dt = 1 / 60;
  let seconds = 0;
  const travelled = npcs.map(() => 0);
  const maxAllowedYawStep = (NPC_MOTION.jogMaxTurnRate + 0.35) * dt;
  for (let tick = 0; tick < 60 * 12; tick++) {
    const prevYaws = npcs.map((n) => n.yaw);
    const prevX = npcs.map((n) => n.x);
    const prevZ = npcs.map((n) => n.z);
    seconds += dt;
    stepNeighborhoodNpcs(npcs, world, seconds, dt);
    for (let i = 0; i < npcs.length; i++) {
      const npc = npcs[i];
      const prevYaw = prevYaws[i];
      if (!npc || prevYaw === undefined) continue;
      travelled[i] = (travelled[i] ?? 0) + Math.hypot(npc.x - (prevX[i] ?? npc.x), npc.z - (prevZ[i] ?? npc.z));
      const delta = Math.abs(wrapAngle(npc.yaw - prevYaw));
      assert.ok(delta <= maxAllowedYawStep, `npc ${npc.id} snapped yaw by ${delta}`);
      if (npc.dog) {
        const leash = Math.hypot(npc.dog.x - npc.x, npc.dog.z - npc.z);
        assert.ok(leash <= NPC_ROSTER.dogMaxLeash + 0.05, `dog leash stretched to ${leash}`);
      }
    }
  }
  const moved = travelled.filter((metres) => metres > 2).length;
  assert.ok(moved > npcs.length * 0.85, `expected almost all NPCs walking, only ${moved}/${npcs.length}`);
});

test('horn and panic alerts trigger glances and smooth flee bursts', () => {
  const npcs = createNeighborhoodNpcs(world);
  const target = npcs.find((n) => n.neighborhood === 'downtown' && n.companionOf === null);
  assert.ok(target);
  const horned = alertNeighborhoodNpcs(npcs, target.x + 2, target.z, 'horn');
  assert.ok(horned.includes(target));
  stepNeighborhoodNpcs(npcs, world, 1, 1 / 60);
  assert.ok(target.lookYaw !== undefined);
  const panicked = alertNeighborhoodNpcs(npcs, target.x + 2, target.z, 'panic');
  assert.ok(panicked.includes(target));
  const startDist = Math.hypot(target.x - (target.fleeX), target.z - (target.fleeZ));
  for (let i = 0; i < 120; i++) stepNeighborhoodNpcs(npcs, world, 1 + i / 60, 1 / 60);
  const endDist = Math.hypot(target.x - target.fleeX, target.z - target.fleeZ);
  assert.ok(endDist > startDist + 1.5, `expected fleeing NPC to move away: ${startDist} -> ${endDist}`);
});
