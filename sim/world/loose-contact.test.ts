import { supportLoose } from './loose-contact.ts';
import { hillsHeightAt } from './mound-height.ts';
import { FALLEN_LOGS } from './fallen-logs.ts';
import { createPropTracker } from './prop-sync.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT } from '../clock.ts';
import { knockLoose, looseBox, looseResting } from './loose-props.ts';
import { horizontalFootprint } from './oriented-box.ts';
import { MALIBU } from './malibu.ts';
import { buildWorld, pushOutOfBlocks, stepBreakableProps } from './world.ts';

test('a service cart stays on its plinth at low speed then drops to the apron after clearing it', () => {
  const world = buildWorld(MALIBU);
  const bin = world.scenery.obstacles.find(o => o.kind === 'bin' && Math.hypot(o.x - 13.56, o.z - 163.58) < 0.01);
  assert.ok(bin?.kind === 'bin');
  const motion = knockLoose(bin, -1.3, 0, 1, 0, 1.3);
  world.looseMotions.set(bin, motion);
  for (let tick = 0; tick < 120; tick++) stepBreakableProps(world, DT);
  assert.ok(looseResting(motion) && motion.x < bin.x && motion.grade === bin.y);
  const next = knockLoose(bin, -2.2, 0, 1, 0, 2.2, motion);
  world.looseMotions.set(bin, next);
  for (let tick = 0; tick < 120; tick++) stepBreakableProps(world, DT);
  assert.ok(looseResting(next) && next.x < bin.x - 0.6);
  assert.ok(next.grade !== undefined && next.grade < bin.y);
  assert.equal(looseBox(bin, next).bounds.minY.toFixed(3), '0.055');
});

test('a fast meter transfers momentum to the flagpole and leaves the two solids separated', () => {
  const world = buildWorld(MALIBU);
  const street = world.scenery.sidewalk.street;
  const meter = street.meters.find((i) => Math.hypot(i.x + 6.54, i.z - 165) < 0.01)?.prop;
  const pole = street.flags.find((i) => Math.hypot(i.x + 9.45, i.z - 165) < 0.01)?.prop;
  assert.ok(meter && pole);
  const launch = knockLoose(meter, -12, 0, 1, 0, 12);
  world.looseMotions.set(meter, launch);
  for (let i = 0; i < 40 && !world.looseMotions.has(pole); i++) stepBreakableProps(world, DT);
  const struck = world.looseMotions.get(pole);
  assert.ok(struck && struck.vx < 0);
  assert.ok(launch.vx > struck.vx);
  for (let i = 0; i < 480; i++) stepBreakableProps(world, DT);
  for (const [prop, m] of world.looseMotions) {
    assert.ok(looseResting(m));
    const solid = looseBox(prop, m);
    const { centre, bounds } = solid;
    const foot = horizontalFootprint(solid);
    const contact = pushOutOfBlocks(world, foot.x, foot.z, Math.hypot(foot.halfWidth, foot.halfLength), bounds.minY, bounds.maxY - bounds.minY, foot, prop);
    assert.equal(contact, null);
    assert.ok(pushOutOfBlocks(world, centre.x, centre.z, 0.1, centre.y, 1.7));
  }
});

test('a meter sliding into the roadway loses the sidewalk height and rests on the pavement', () => {
  const world = buildWorld(MALIBU);
  const meter = world.scenery.sidewalk.street.meters.find((i) => Math.hypot(i.x + 6.54, i.z - 165) < 0.01)?.prop;
  assert.ok(meter && meter.y > 0.1);
  const m = knockLoose(meter, 5, 0, -1, 0, 5);
  world.looseMotions.set(meter, m);
  for (let i = 0; i < 240; i++) stepBreakableProps(world, DT);
  assert.ok(looseResting(m));
  assert.ok(Math.abs(looseBox(meter, m).bounds.minY) < 0.001);
});

test('repeat impacts can carry a meter across grid cells without leaving a ghost behind', () => {
  const world = buildWorld(MALIBU);
  const meter = world.scenery.sidewalk.street.meters.find((i) => Math.hypot(i.x + 6.54, i.z - 165) < 0.01)?.prop;
  assert.ok(meter);
  let contact = { x: meter.x, z: meter.z };
  for (const dx of [0.2, 0, 0]) {
    const dz = -Math.sqrt(1 - dx ** 2);
    const m = knockLoose(meter, dx * 30, dz * 30, -dx, -dz, 30, world.looseMotions.get(meter));
    world.looseMotions.set(meter, m);
    for (let i = 0; i < 480; i++) stepBreakableProps(world, DT);
    assert.ok(looseResting(m));
    const { centre } = looseBox(meter, m);
    assert.ok(contact.z - centre.z > 30);
    assert.equal(pushOutOfBlocks(world, contact.x, contact.z, 0.15, 0, 1.7), null);
    assert.ok(pushOutOfBlocks(world, centre.x, centre.z, 0.15, 0, 1.7));
    contact = centre;
  }
});

test('a secondary hit on a moving post publishes a fresh motion before rest', () => {
  const world = buildWorld(MALIBU);
  const street = world.scenery.sidewalk.street;
  const meter = street.meters.find((i) => Math.hypot(i.x + 6.54, i.z - 165) < 0.01)?.prop;
  const pole = street.flags.find((i) => Math.hypot(i.x + 9.45, i.z - 165) < 0.01)?.prop;
  assert.ok(meter && pole);
  const original = knockLoose(pole, -5, 0, 1, 0, 5);
  world.looseMotions.set(meter, knockLoose(meter, -23, 0, 1, 0, 23));
  world.looseMotions.set(pole, original);
  const tracker = createPropTracker(world);
  for (let i = 0; i < 60 && world.looseMotions.get(pole) === original; i++) stepBreakableProps(world, DT);
  const next = world.looseMotions.get(pole);
  assert.ok(next && !looseResting(next));
  assert.ok(next.revision > original.revision);
  assert.ok(tracker.changes().some((s) => s.c === 'loose' && s.revision === next.revision && s.vx === next.vx));
});

test('log support follows the hill surface even on a remote correction across a ridge', () => {
  const world = buildWorld(MALIBU);
  const log = world.scenery.logs[0]?.prop;
  const hill = world.mounds.find((m) => m.height >= 4);
  assert.ok(log && hill);
  const motion = knockLoose(log, 6, 0, -1, 0, 6);
  motion.x = hill.x;
  motion.z = hill.z;
  supportLoose(world, log, motion);
  const surface = hillsHeightAt(world.mounds, hill.x, hill.z);
  assert.ok(surface > 0);
  assert.equal(motion.grade, surface - log.height * FALLEN_LOGS.sinkShare);
});
