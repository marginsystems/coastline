import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT } from '../clock.ts';
import { knockLoose, looseBox, looseResting } from './loose-props.ts';
import { MALIBU } from './malibu.ts';
import { applyPropState, decodePropState, encodePropState, readPropStates } from './prop-sync.ts';
import { shopPavingHeight } from './shopfronts.ts';
import { buildWorld, pushOutOfBlocks, stepBreakableProps } from './world.ts';

test('each concrete bed, sedan and parking stop has one clear, supported and walkable perimeter', () => {
  const world = buildWorld(MALIBU);
  const { beds, obstacles, planting, furniture } = world.scenery;
  const sources = [...beds, ...furniture.fixtures];
  const kinds = ['concrete-planter', 'parked-sedan', 'wheel-stop'];
  assert.equal(beds.length, planting.beds.length);
  assert.equal(furniture.fixtures.filter((p) => p.model === 'parked-sedan').length, 1);
  assert.equal(furniture.fixtures.filter((p) => p.model === 'wheel-stop').length, 2);
  const lotCars = new Set<unknown>(world.scenery.lotLife.cars.map(({ prop }) => prop));
  const placed = obstacles.filter((p) => p.kind === 'loose' && kinds.includes(p.model) && !lotCars.has(p));
  assert.equal(placed.length, sources.length);
  const bodies = new Set(placed);
  for (const p of sources) {
    assert.ok(bodies.delete(p));
    assert.ok(p.y >= shopPavingHeight(world, p.x, p.z));
    assert.equal(pushOutOfBlocks(world, p.x, p.z, Math.hypot(p.halfWidth, p.halfLength), p.y, p.height, p, p), null, p.model + ' at ' + [p.x, p.z]);
    assert.ok(pushOutOfBlocks(world, p.x, p.z, 0.18, p.y, 1.78));
  }
  assert.equal(bodies.size, 0);
});

test('Latigo parking and concrete beds share repeated strikes and settled contact with a late arrival', () => {
  const a = buildWorld(MALIBU), b = buildWorld(MALIBU);
  const props = [a.scenery.beds[0], ...a.scenery.furniture.fixtures];
  for (const prop of props) {
    assert.ok(prop);
    for (const speed of [8, -12]) {
      const m = knockLoose(prop, 0, speed, 0, -Math.sign(speed), Math.abs(speed), a.looseMotions.get(prop));
      a.looseMotions.set(prop, m);
      for (let i = 0; i < 600; i++) stepBreakableProps(a, DT);
      const result = a.looseMotions.get(prop);
      assert.ok(result && looseResting(result));
      if (prop.model === 'parked-sedan') assert.equal(result.topples, false);
    }
  }
  for (const state of readPropStates(a)) {
    const decoded = decodePropState(b, encodePropState(state));
    assert.ok(decoded && applyPropState(b, decoded));
  }
  for (const prop of props) {
    assert.ok(prop);
    const peer = b.scenery.obstacles[a.scenery.obstacles.indexOf(prop)];
    assert.ok(peer?.kind === 'loose' && peer.model === prop.model);
    const m = b.looseMotions.get(peer);
    assert.ok(m && looseResting(m) && m.revision >= 2);
    const box = looseBox(peer, m), local = looseBox(prop, a.looseMotions.get(prop));
    const { x, y, z } = box.centre;
    assert.ok(Math.hypot(x - local.centre.x, y - local.centre.y, z - local.centre.z) < 0.01);
    assert.ok(pushOutOfBlocks(b, x, z, 0.1, y, 0.5));
  }
});
