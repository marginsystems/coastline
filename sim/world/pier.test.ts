import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCar } from '../car.ts';
import { DT } from '../clock.ts';
import { collideCar } from './drive.ts';
import { looseBox, looseResting, looseShapes } from './loose-props.ts';
import { PIER } from './pier.ts';
import { MALIBU } from './malibu.ts';
import { applyPropState, decodePropState, encodePropState, readPropStates } from './prop-sync.ts';
import { buildWorld, pushOutOfBlocks, stepBreakableProps } from './world.ts';

test('pier bays leave the driving lane and beach crosswalks open and register every member', () => {
  const world = buildWorld(MALIBU);
  const members = new Set(world.scenery.obstacles);
  const bays = world.scenery.pier;
  for (const p of bays) {
    assert.ok(members.has(p));
    if (p.model === 'pier-light') {
      const covers = (y: number, radius: number) => looseShapes(p).some(({ bounds, halfX }) =>
        bounds.minY <= y && bounds.maxY >= y && halfX >= radius);
      assert.ok(covers(0.02, PIER.foot));
      assert.ok(covers(PIER.globeY, PIER.globe));
      assert.ok(covers(3.36, PIER.hood));
      assert.equal(covers(1.4, PIER.globe), false);
    }
    assert.ok(Math.abs(p.x - 700) + p.halfWidth <= 4.5);
    assert.equal(pushOutOfBlocks(world, p.x, p.z, Math.hypot(p.halfLength, p.halfWidth), p.y, p.height, p, p), null);
    for (const { centre } of looseShapes(p)) assert.ok(pushOutOfBlocks(world, centre.x, centre.z, 0.03, centre.y, 0.04));
  }
  assert.ok(bays.some((p) => p.model === 'pier-light') && bays.some((p) => p.model === 'pier-rail'));
  for (let z = 544; z < 790; z++) assert.equal(pushOutOfBlocks(world, 700, z, 2, 0, 1.8), null);
  for (const z of [558, 567, 582, 624]) {
    for (let x = 694; x <= 706; x++) assert.equal(pushOutOfBlocks(world, x, z, 0.35, 0, 1.8), null);
  }
});

test('a lamp struck along the rail transfers momentum and the fallen bays lie flat for a joining client', () => {
  const world = buildWorld(MALIBU);
  const lamp = world.scenery.pier.find((p) => p.model === 'pier-light');
  assert.ok(lamp);
  const car = createCar(world.loopTrack);
  Object.assign(car, { x: lamp.x, z: lamp.z - 2.29, yaw: 0, vx: 0, vz: 9 });
  collideCar(car, world, 0);
  assert.ok(world.looseMotions.has(lamp));
  for (let i = 0; i < 420; i++) stepBreakableProps(world, DT);
  const peer = buildWorld(MALIBU);
  let tipped = 0;
  for (const state of readPropStates(world)) {
    const remote = decodePropState(peer, encodePropState(state));
    assert.ok(remote && applyPropState(peer, remote));
    const p = world.scenery.obstacles[state.i], copy = peer.scenery.obstacles[state.i];
    assert.ok(p?.kind === 'loose' && copy?.kind === 'loose');
    const motion = world.looseMotions.get(p);
    assert.ok(motion && looseResting(motion));
    if (p.model !== 'pier-rail' || !motion.topples) continue;
    tipped++;
    const { bounds, centre } = looseBox(p, motion);
    assert.ok(Math.abs(bounds.minY) < 0.001 && bounds.maxY <= p.halfWidth * 2 + 0.001);
    const other = looseBox(copy, peer.looseMotions.get(copy)).centre;
    assert.ok(Math.hypot(centre.x - other.x, centre.z - other.z) < 0.003);
  }
  assert.ok(tipped);
});

test('a rail stops a crawl and moves on a fast, direct, reversing or glancing strike', () => {
  const world = buildWorld(MALIBU);
  const rail = world.scenery.pier.find((p) => p.model === 'pier-rail' && p.x < 700 && p.z > 677);
  assert.ok(rail);
  for (const [speed, yaw, slide] of [[0.7, -1, 0], [4, -1, 0], [42, -1, 0], [7, 1, 0], [4, -1, 6]] as const) {
    const car = createCar(world.loopTrack);
    Object.assign(car, { x: rail.x + 2.29, z: rail.z, yaw: yaw * Math.PI / 2, vx: -speed, vz: slide });
    collideCar(car, world, 0);
    const m = world.looseMotions.get(rail);
    if (speed < 1) assert.ok(car.wallContact && !m);
    else assert.ok(m?.topples && m.vx < 0);
    world.looseMotions.clear();
  }
});
