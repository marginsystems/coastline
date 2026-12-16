import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  collectCitizenWalkers,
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
