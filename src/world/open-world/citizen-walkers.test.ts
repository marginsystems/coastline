import assert from 'node:assert/strict';
import { stepCitizenWalkerFalls } from './citizen-vehicle-state.ts';
import { test } from 'node:test';
import { buildCitizenWorld } from '../../../sim/world/citizens.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { createCitizenDogs, dogOf } from './citizen-dogs.ts';
import { citizenLook } from './citizen-looks.ts';
import {
  collectCitizenWalkers,
  createSpeakerList,
  SPEAKER_DOG_ID,
  type CitizenWalkerSource,
  type EvictedWalkerSource,
  type WalkerFallSource,
  type WalkerPoint,
} from './citizen-walkers.ts';

test('collectCitizenWalkers filters outdoor walkers, includes evicted drivers and fallen poses, and reuses slots', () => {
  const remotes = new Map<number, CitizenWalkerSource>([
    [1, { id: 1, phase: 'walking-to-work', x: 10, z: 20, inVehicle: false }],
    [2, { id: 2, phase: 'driving-to-work', x: 30, z: 40, inVehicle: true }],
    [3, { id: 3, phase: 'at-home', x: 50, z: 60, inVehicle: false }],
    [4, { id: 4, phase: 'at-work', x: 70, z: 80, inVehicle: false }],
    [5, { id: 5, phase: 'sleeping', x: 90, z: 100, inVehicle: false }],
    [6, { id: 6, phase: 'walking-home', x: 110, z: 120, inVehicle: false }],
  ]);
  const active = new Map<number, CitizenWalkerSource>([
    [10, { id: 10, phase: 'walking-to-car', x: 15, z: 25, inVehicle: false }],
    [11, { id: 11, phase: 'driving-home', x: 35, z: 45, inVehicle: true }],
    [12, { id: 12, phase: 'at-home', x: 55, z: 65, inVehicle: false }],
  ]);
  const evicted = new Map<number, EvictedWalkerSource>([
    [99, { id: 99, x: 200, z: 210 }],
  ]);
  const falls = new Map<number, WalkerFallSource>([
    [6, { x: 112, z: 123, down: 1.5 }],
  ]);

  const out: WalkerPoint[] = [];
  collectCitizenWalkers(true, remotes, active, evicted, falls, out);
  assert.deepEqual(out, [
    { x: 10, z: 20 },
    { x: 112, z: 123 },
    { x: 200, z: 210 },
  ]);

  const firstSlot = out[0];
  collectCitizenWalkers(false, remotes, active, evicted, falls, out);
  assert.equal(out.length, 2);
  assert.equal(out[0], firstSlot);
  assert.deepEqual(out, [
    { x: 15, z: 25 },
    { x: 200, z: 210 },
  ]);
});

test('recovery receives the final fallen pose exactly once before grace expires', () => {
  const falls = new Map([[5, { id: 5, x: 4, z: 2, y: 0, vx: 3, vz: -2, vy: 0, yaw: 0, spin: 0, down: 0.05, duration: 1, grace: 0.4 }]]);
  const recovered: number[][] = [];
  for (let i = 0; i < 10; i++) {
    stepCitizenWalkerFalls(falls, () => 0, 0.1, (id, fall) => recovered.push([id, fall.x, fall.z]));
  }
  assert.deepEqual(recovered, [[5, 4.3, 1.8]]);
});

test('people who can talk are near, awake, outside and on their feet, and their dogs speak for themselves', () => {
  const world = buildWorld(MALIBU), { citizens } = buildCitizenWorld(world), dogs = createCitizenDogs(citizens);
  const looks = citizens.map((profile) => citizenLook(profile, MALIBU.districts));
  const [owner, second] = citizens.filter((profile) => dogOf(profile) !== null), [alone, driver, fallen, robbed] = citizens.filter((profile) => dogOf(profile) === null);
  assert.ok(owner && second && alone && driver && fallen && robbed);
  const at = (id: number, x: number, more = {}) => ({ id, phase: 'at-leisure' as const, x, z: 0, yaw: 0, inVehicle: false, panicSeconds: 0, moodTag: 'calm', ...more });
  const walkers = [
    at(owner.id, 2), at(second.id, 90), at(alone.id, 3, { moodTag: 'aggressive' }), at(driver.id, 1, { inVehicle: true }), at(fallen.id, 4),
  ];
  dogs.step(walkers, 0, 1 / 60, { world, vehicles: [], obstacles: [], heightAt: () => 0 });
  const list = createSpeakerList(citizens, looks, MALIBU.districts, dogs, new Map([[fallen.id, { x: 4, z: 0, down: 2 }]]));
  const near = list(walkers, [{ id: robbed.id, x: 5, z: 0, yaw: 1 }], 0, 0, 20);
  assert.deepEqual(near.map(({ id }) => id), [owner.id, SPEAKER_DOG_ID + owner.id, alone.id, robbed.id]);
  assert.deepEqual(near.map(({ calm }) => calm), [true, true, false, false]);
  assert.deepEqual(near.map(({ name }) => name), [owner.name, `${owner.name}'s dog`, alone.name, robbed.name]);
  assert.ok(near.every(({ atHarbor }) => !atHarbor));
  assert.equal(list([at(owner.id, 700)], [], 700, 0, 20)[0]?.atHarbor, true);
});
