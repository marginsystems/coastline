import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from './malibu.ts';
import { roadIndexAt, roadSample } from './roads.ts';
import { createTownTraffic } from './town.ts';
import { buildWorld } from './world.ts';

const world = buildWorld(MALIBU);

test('every garage lets the car out into the lane that runs the way it faces', () => {
  const traffic = createTownTraffic(world);
  for (const garage of world.garages) {
    const spec = MALIBU.garages.find(({ id }) => id === garage.id);
    assert.ok(spec);
    const road = world.roads.find(({ id }) => id === spec.road);
    assert.ok(road);
    const sample = roadSample(road, roadIndexAt(road, spec.at));
    const heading = { x: Math.sin(garage.exitYaw), z: Math.cos(garage.exitYaw) };
    const lateral = (garage.exitX - sample.x) * sample.nx + (garage.exitZ - sample.z) * sample.nz;
    for (const car of traffic.filter((other) => other.road === road)) {
      const along = Math.sin(car.yaw) * heading.x + Math.cos(car.yaw) * heading.z;
      const side = (car.x - roadPointX(car)) * sample.nx + (car.z - roadPointZ(car)) * sample.nz;
      if (along > 0.9) assert.ok(Math.sign(side) === Math.sign(lateral), `${garage.id} exits into its own lane`);
      if (along < -0.9) assert.ok(Math.sign(side) !== Math.sign(lateral), `${garage.id} exits clear of oncoming cars`);
    }
  }
});

function roadPointX(car: { readonly road: Parameters<typeof roadSample>[0]; readonly s: number }): number {
  return roadSample(car.road, Math.round(car.s / car.road.spacing)).x;
}

function roadPointZ(car: { readonly road: Parameters<typeof roadSample>[0]; readonly s: number }): number {
  return roadSample(car.road, Math.round(car.s / car.road.spacing)).z;
}
