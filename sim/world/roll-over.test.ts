import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCar } from '../car.ts';
import { DT } from '../clock.ts';
import { createAir, placeCar, stepFreeCar } from './drive.ts';
import { looseBox, looseResting, type LooseMotion } from './loose-props.ts';
import { MALIBU } from './malibu.ts';
import { ROLL_OVER, dragUnderCar, passesUnder, propBumps } from './roll-over.ts';
import type { WheelHeights } from './wheel-ground.ts';
import { buildWorld, indexLoose, pushOutOfBlocks, stepBreakableProps } from './world.ts';

function laidSign() {
  const world = buildWorld(MALIBU);
  const sign = world.scenery.obstacles.find((obstacle) => obstacle.kind === 'loose' && obstacle.model === 'street-sign');
  assert.ok(sign?.kind === 'loose');
  const road = world.roads.find((candidate) => candidate.id === 'street-120');
  const at = road?.samples[Math.round(426 / road.spacing)];
  assert.ok(at);
  const motion: LooseMotion = {
    x: at.x, z: at.z, yaw: 0, vx: 0, vz: 0, spin: 0, fallX: at.nx, fallZ: at.nz, topples: true, elapsed: 2, grade: 0, revision: 1,
  };
  world.looseMotions.set(sign, motion);
  indexLoose(world, sign, motion);
  const { centre } = looseBox(sign, motion);
  return { world, sign, motion, centre, yaw: Math.atan2(at.tx, at.tz) };
}

test('a fallen sign passes under the hull while a standing one and a person on foot still touch it', () => {
  const { sign, motion, world, centre } = laidSign();
  const lying = looseBox(sign, motion);
  assert.ok(passesUnder(sign, motion, lying, 0, ROLL_OVER.clearance));
  assert.equal(passesUnder(sign, undefined, looseBox(sign), 0, ROLL_OVER.clearance), false);
  assert.equal(passesUnder(sign, { ...motion, elapsed: 0 }, looseBox(sign, { ...motion, elapsed: 0 }), 0, ROLL_OVER.clearance), false);
  assert.ok(pushOutOfBlocks(world, centre.x, centre.z, 0.2, 0, 1.7));
});

test('a wheel on a fallen sign is lifted by it', () => {
  const { world, centre, yaw } = laidSign();
  const car = createCar(world.loopTrack);
  Object.assign(car, { x: centre.x - Math.sin(yaw) * 1.25, z: centre.z - Math.cos(yaw) * 1.25, yaw });
  const heights: WheelHeights = [0, 0, 0, 0];
  propBumps(world, car, heights);
  assert.ok(heights[0] > 0.05 && heights[1] > 0.05);
  assert.deepEqual(heights.slice(2), [0, 0]);
});

test('tyres drag and spin a fallen sign once, not on every tick, and leave it alone at walking pace', () => {
  const { world, sign, motion, centre, yaw } = laidSign();
  const car = createCar(world.loopTrack);
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  Object.assign(car, { x: centre.x + dz * 0.5, z: centre.z - dx * 0.5, yaw, vx: dx * 2, vz: dz * 2 });
  dragUnderCar(world, car, 0);
  assert.equal(world.looseMotions.get(sign), motion);
  Object.assign(car, { vx: dx * 20, vz: dz * 20 });
  dragUnderCar(world, car, 0);
  const pulled = world.looseMotions.get(sign);
  assert.ok(pulled && pulled.revision === 2 && pulled.vx * dx + pulled.vz * dz > 4 && pulled.spin !== 0);
  assert.ok(Math.hypot(car.vx, car.vz) > 19.8);
  dragUnderCar(world, car, 0);
  assert.equal(world.looseMotions.get(sign), pulled);
});

test('a car rolls over a fallen sign with a bump, and the sign slides, turns and settles', () => {
  const { world, sign, motion, centre, yaw } = laidSign();
  const car = createCar(world.loopTrack);
  const air = createAir();
  const dx = Math.sin(yaw), dz = Math.cos(yaw), speed = 15;
  placeCar(car, air, centre.x - dx * 7 + dz * 0.4, centre.z - dz * 7 - dx * 0.4, yaw);
  Object.assign(car, { vx: dx * speed, vz: dz * speed, speed, forwardSpeed: speed });
  let lift = 0, revisions = 0;
  for (let i = 0; i < 400; i++) {
    const before = world.looseMotions.get(sign)?.revision;
    if (i < 70) stepFreeCar(car, air, { throttle: 0.3, brake: 0, steer: 0, handbrake: false, boost: false }, world, DT);
    stepBreakableProps(world, DT);
    if (world.looseMotions.get(sign)?.revision !== before) revisions++;
    lift = Math.max(lift, air.curb);
    assert.equal(air.airborne, false);
  }
  const rest = world.looseMotions.get(sign);
  assert.ok(rest && looseResting(rest));
  assert.ok(lift > 0.02 && car.speed > speed * 0.9, `lift ${lift} speed ${car.speed}`);
  assert.equal(car.damage, 0);
  assert.ok(revisions > 0 && revisions < 6, `${revisions} revisions`);
  assert.ok(Math.hypot(rest.x - centre.x, rest.z - centre.z) > 0.5);
  assert.ok(Math.abs(rest.fallX * motion.fallX + rest.fallZ * motion.fallZ) < 0.99, 'the sign turned');
});
