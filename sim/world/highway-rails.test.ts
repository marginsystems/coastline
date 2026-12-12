import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCar } from '../car.ts';
import { DT } from '../clock.ts';
import { collideCar } from './drive.ts';
import { GUIDE, HIGHWAY_RAIL, highwayRails } from './highway-rails.ts';
import { knockLoose, looseResting, looseShapes, stepLooseMotion } from './loose-props.ts';
import { MALIBU } from './malibu.ts';
import { applyPropState, decodePropState, encodePropState, readPropStates } from './prop-sync.ts';
import { townCrossings } from './town.ts';
import { buildWorld, pushOutOfBlocks, stepBreakableProps } from './world.ts';

test('all highway bays have solid faces and leave the coast crossing landing clear', () => {
  const world = buildWorld(MALIBU);
  const crossings = townCrossings(world);
  const { rails } = world.scenery.sidewalk;
  const crossing = crossings.find(c => c.road === world.loop);
  assert.ok(crossing);
  assert.equal(rails.length, highwayRails(world.loop, crossings).length);
  assert.ok(rails.length >= 90);
  for (const { prop } of rails) {
    assert.ok(Math.hypot(prop.x - crossing.x, prop.z - crossing.z) > 13);
    assert.ok(world.scenery.obstacles.includes(prop));
    const dx = Math.sin(prop.yaw), dz = Math.cos(prop.yaw);
    for (const s of [-0.94, 0.94]) {
      const x = prop.x + s * dx * prop.halfLength + HIGHWAY_RAIL.face * dz;
      const z = prop.z + s * dz * prop.halfLength - HIGHWAY_RAIL.face * dx;
      assert.ok(pushOutOfBlocks(world, x, z, 0.035, 0.4, 0.3));
      assert.equal(pushOutOfBlocks(world, x, z, 0.035, 0, 0.35), null);
    }
  }
});

test('the guardrail stops a crawl and moves under a direct, fast, reverse or sideswiping strike', () => {
  const w = buildWorld(MALIBU);
  const rail = w.scenery.sidewalk.rails.find(r => Math.abs(r.prop.x - 558) < 2 && r.prop.z > 500)?.prop;
  assert.ok(rail);
  const nx = Math.cos(rail.yaw), nz = -Math.sin(rail.yaw);
  for (const [speed, turn, slide] of [[0.6, 0, 0], [4, 0, 0], [42, 0, 0], [8, Math.PI, 0], [5, 0, 8]] as const) {
    const car = createCar(w.loopTrack);
    Object.assign(car, { x: rail.x - nx * 2.24, z: rail.z - nz * 2.24, yaw: rail.yaw + Math.PI / 2 + turn,
      vx: nx * speed + nz * slide, vz: nz * speed - nx * slide });
    collideCar(car, w, 0);
    const m = w.looseMotions.get(rail);
    if (speed < 1) assert.ok(car.wallContact && !m);
    else assert.ok(m?.topples && m.vx * nx + m.vz * nz > 0);
    if (!slide) w.looseMotions.clear();
  }
  for (let step = 0; step < 500; step++) stepBreakableProps(w, DT);
  const m = w.looseMotions.get(rail);
  assert.ok(m && looseResting(m));
  const panel = looseShapes(rail, m)[0];
  assert.ok(panel && panel.bounds.maxY - panel.bounds.minY < 2 * HIGHWAY_RAIL.halfWidth + 0.001);
  const peer = buildWorld(MALIBU);
  for (const message of readPropStates(w)) {
    const packet = decodePropState(peer, encodePropState(message));
    assert.ok(packet && applyPropState(peer, packet));
  }
  const twin = peer.scenery.obstacles[w.scenery.obstacles.indexOf(rail)];
  assert.ok(twin?.kind === 'loose');
  const remote = looseShapes(twin, peer.looseMotions.get(twin))[0];
  assert.ok(remote && Math.abs(panel.bounds.minY - remote.bounds.minY) < 0.003);
});

test('the elevated panels have solid outer corners, room below and flat contact after either direction of fall', () => {
  const world = buildWorld(MALIBU);
  const guides = world.scenery.sidewalk.guides;
  assert.equal(guides.length, 6);
  for (const p of guides) {
    const board = looseShapes(p)[2];
    assert.ok(board && p.sweepRadius);
    assert.ok(Math.abs(board.bounds.maxY - GUIDE.y - GUIDE.height / 2) < 0.0001);
    for (const side of [-1, 1]) {
      const x: number = board.centre.x + board.right.x * side * (GUIDE.width / 2 - 0.025);
      const z: number = board.centre.z + board.right.z * side * (GUIDE.width / 2 - 0.025);
      const probe = { yaw: 0, halfWidth: 0.02, halfLength: 0.02 };
      assert.equal(pushOutOfBlocks(world, x, z, 0.03, GUIDE.y, 0.1, probe)?.loose, p);
      assert.notEqual(pushOutOfBlocks(world, x, z, 0.03, 0, 1.85, probe)?.loose, p);
      const nx = Math.sin(p.yaw + 0.71) * side, nz = Math.cos(p.yaw + 0.71) * side;
      const fall = knockLoose(p, 9 * nx, 9 * nz, -nx, -nz, 9);
      for (let i = 0; i < 300; i++) {
        stepLooseMotion(p, fall, DT);
        const panel = looseShapes(p, fall)[2];
        assert.ok(panel);
        for (const dx of [-panel.halfX, panel.halfX]) for (const dy of [-panel.halfY, panel.halfY]) {
          const edge = (a: 'x' | 'z'): number => panel.centre[a] - fall[a] + dx * panel.right[a] + dy * panel.up[a];
          assert.ok(Math.hypot(edge('x'), edge('z')) + panel.halfZ <= p.sweepRadius);
        }
      }
      const boxes = looseShapes(p, fall);
      assert.ok(Math.abs(Math.min(...boxes.map(b => b.bounds.minY))) < 0.001);
      assert.ok(Math.max(...boxes.map(b => b.bounds.maxY)) < 0.5);
      world.looseMotions.set(p, fall);
      const face = boxes[2];
      assert.ok(face);
      const tip = (axis: 'x' | 'z') => face.centre[axis] + face.right[axis] * side * 3.69 + face.up[axis] * 1.02;
      assert.equal(pushOutOfBlocks(world, tip('x'), tip('z'), 0.03, face.centre.y, 0.01, probe)?.loose, p);
      world.looseMotions.delete(p);
    }
  }
});
