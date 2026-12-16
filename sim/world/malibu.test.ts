import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DRIFT_ZONES } from '../drift-zones.ts';
import { SPEED_TRAPS } from '../speed-traps.ts';
import { MALIBU } from './malibu.ts';
import { buildWorld, nearestRoadTo, pushOutOfBlocks } from './world.ts';

const world = buildWorld(MALIBU);
const RUN = { runUp: 30, landing: 50, band: 3.5 } as const;

test('the Dolphin Way jump has a clear run-up and landing down its own street', () => {
  const ramp = MALIBU.ramps.find(({ id }) => id === 'dolphin-kicker');
  assert.ok(ramp);
  const fx = Math.sin(ramp.yaw), fz = Math.cos(ramp.yaw);
  const things = [
    ...world.scenery.obstacles.map(({ x, z }) => ({ x, z })),
    ...world.scenery.trees.map(({ x, z }) => ({ x, z })),
    ...world.lampPosts.map(({ x, z }) => ({ x, z })),
  ].filter(({ x, z }) => Math.hypot(x - ramp.x, z - ramp.z) < ramp.length + RUN.runUp + RUN.landing);
  for (let along = -ramp.length / 2 - RUN.runUp; along <= ramp.length / 2 + RUN.landing; along += 1) {
    const px: number = ramp.x + fx * along, pz: number = ramp.z + fz * along;
    const near = nearestRoadTo(world, px, pz);
    assert.ok(near && near.road.id === 'dolphin' && near.distance < 1, `on Dolphin Way at ${along} m`);
    for (const side of [-RUN.band, 0, RUN.band]) {
      assert.equal(pushOutOfBlocks(world, px + fz * side, pz - fx * side, 0.8), null, `nothing solid at ${along} m`);
    }
    assert.ok(!things.some((thing) => Math.hypot(thing.x - px, thing.z - pz) < RUN.band), `no street object at ${along} m`);
  }
  for (const lot of world.houseLots) {
    const { garden } = lot;
    const inside = garden.minX < ramp.x + ramp.width && garden.maxX > ramp.x - ramp.width && garden.minZ < ramp.z + ramp.length && garden.maxZ > ramp.z - ramp.length;
    assert.ok(!inside, 'no garden reaches the ramp');
  }
});

test('every speed trap and drift gate sits on a road and faces along it', () => {
  const spots = [...SPEED_TRAPS, ...DRIFT_ZONES.flatMap(({ gateA, gateB }) => [gateA, gateB])];
  for (const spot of spots) {
    const near = nearestRoadTo(world, spot.x, spot.z);
    assert.ok(near && near.distance < 1.5, `on a road at ${spot.x}, ${spot.z}`);
    const sample = near.road.samples[near.index];
    assert.ok(sample);
    assert.ok(Math.abs(Math.sin(spot.yaw) * sample.tx + Math.cos(spot.yaw) * sample.tz) > 0.95, `faces along the road at ${spot.x}, ${spot.z}`);
  }
});
