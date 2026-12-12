import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT } from '../clock.ts';
import { knockLoose, looseResting, looseShapes } from './loose-props.ts';
import { MALIBU } from './malibu.ts';
import { applyPropState, decodePropState, encodePropState, readPropStates } from './prop-sync.ts';
import { buildWorld, pushOutOfBlocks, stepBreakableProps } from './world.ts';

test('every guard cabin and log starts clear and the space between the tower legs stays open', () => {
  const world = buildWorld(MALIBU);
  const { logs, stands, obstacles } = world.scenery;
  assert.ok(stands.length && logs.length);
  for (const { prop } of [...stands, ...logs]) {
    assert.ok(obstacles.includes(prop));
    assert.equal(pushOutOfBlocks(world, prop.x, prop.z, Math.hypot(prop.halfWidth, prop.halfLength), prop.y, prop.height, prop, prop), null, prop.model + ' at ' + [prop.x, prop.z]);
    for (const box of looseShapes(prop)) {
      const { x, y, z } = box.centre;
      assert.ok(pushOutOfBlocks(world, x, z, 0.05, y, 0.04));
    }
  }
  for (const { x, y, z } of stands) {
    assert.equal(pushOutOfBlocks(world, x, z, 0.22, y, 1.3), null);
    assert.ok(pushOutOfBlocks(world, x, z, 0.22, y, 1.84));
  }
});

test('post-impact deck, stair and timber solids match for a late arrival', () => {
  const a = buildWorld(MALIBU), b = buildWorld(MALIBU);
  for (const collection of ['stands', 'logs'] as const) {
    const prop = a.scenery[collection][0]?.prop;
    assert.ok(prop);
    a.looseMotions.set(prop, knockLoose(prop, 16, 0, -1, 0, 16));
  }
  for (let i = 0; i < 600; i++) stepBreakableProps(a, DT);
  for (const state of readPropStates(a)) {
    const decoded = decodePropState(b, encodePropState(state));
    assert.ok(decoded && applyPropState(b, decoded));
  }
  for (const collection of ['stands', 'logs'] as const) {
    const prop = a.scenery[collection][0]?.prop, remote = b.scenery[collection][0]?.prop;
    assert.ok(prop && remote);
    const atRest = a.looseMotions.get(prop), received = b.looseMotions.get(remote);
    assert.ok(atRest && received && looseResting(atRest) && looseResting(received));
    assert.ok(atRest.topples && received.topples);
    const peer = looseShapes(remote, received);
    looseShapes(prop, atRest).forEach(({ centre }, i) => {
      const p = peer[i]?.centre;
      assert.ok(p && Math.hypot(p.x - centre.x, p.y - centre.y, p.z - centre.z) < 0.01);
      assert.ok(pushOutOfBlocks(b, p.x, p.z, 0.1, p.y, 0.1));
    });
    assert.equal(pushOutOfBlocks(b, remote.x, remote.z, 0.15, remote.y, remote.height), null);
  }
});
