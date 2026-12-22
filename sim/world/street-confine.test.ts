import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FleetBody } from './fleet-contacts.ts';
import { MALIBU } from './malibu.ts';
import { confineToStreet } from './street-confine.ts';
import { VEHICLES } from './vehicle-contact.ts';
import { buildWorld } from './world.ts';
import { blockCellKey, pushOutOfBlocks, WORLD_CELL_METRES } from './world-collision.ts';

const world = buildWorld(MALIBU);
const wall = world.blocks.find((block) => block.height > 2 && !world.storefronts.get(block) && block.maxX - block.minX > 12);

function beside(gap: number, bottom = 0): FleetBody {
  assert.ok(wall);
  return {
    id: 1, kind: 'coupe', inVehicle: true, bottom, x: (wall.minX + wall.maxX) / 2, z: wall.minZ - VEHICLES.coupe.halfWidth - gap,
    yaw: Math.PI / 2, vx: 3, vz: 12, speed: 12.4, yawRate: 0, shoveTimer: 0,
  };
}

test('a car shoved into a building comes back out and keeps only its motion along the wall', () => {
  const car = beside(-0.6);
  assert.ok(Math.abs(confineToStreet(world, car) - 0.6) < 0.01);
  assert.equal(confineToStreet(world, car), 0);
  assert.ok(Math.abs(car.vz) < 1e-6);
  assert.ok(Math.abs(car.vx - 3) < 1e-6);
  assert.ok(Math.abs(car.speed - 3) < 1e-6);
});

test('a prop caught deeper than the wall does not hide the wall', () => {
  const car = beside(-0.3), extent = Math.hypot(VEHICLES.coupe.halfWidth, VEHICLES.coupe.halfLength);
  const crowded = buildWorld(MALIBU), lamp = crowded.lampPosts[0];
  assert.ok(lamp);
  const key = blockCellKey(Math.floor(car.x / WORLD_CELL_METRES), Math.floor(car.z / WORLD_CELL_METRES));
  const lamps = new Map(crowded.lampCells).set(key, [0]);
  const posts = crowded.lampPosts.with(0, { ...lamp, x: car.x, z: car.z });
  const scene = { ...crowded, lampPosts: posts, lampCells: lamps };
  const box = { yaw: car.yaw, halfWidth: VEHICLES.coupe.halfWidth, halfLength: VEHICLES.coupe.halfLength };
  assert.ok(pushOutOfBlocks(scene, car.x, car.z, extent, 0.35, 0.9, box)?.lamp);
  assert.ok(Math.abs(confineToStreet(scene, car) - 0.3) < 0.01);
});

test('a car clear of the building or above its roof is left alone', () => {
  const clear = beside(0.3), above = beside(-0.6, (wall?.height ?? 0) + 2);
  assert.equal(confineToStreet(world, clear), 0);
  assert.equal(confineToStreet(world, above), 0);
  assert.equal(clear.vz, 12);
});
