import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from './malibu.ts';
import { knockLoose, looseShapes, type LooseProp } from './loose-props.ts';
import { applyPropState, decodePropState, encodePropState, readPropStates } from './prop-sync.ts';
import { buildWorld, pushOutOfBlocks, stepBreakableProps } from './world.ts';

test('shoreline panels clear the walk, cafe frontage and one another and each piece has a body', () => {
  const world = buildWorld(MALIBU);
  const { access, cafePanels, cafePatios, beachLots, obstacles } = world.scenery;
  const registered = new Set(obstacles);
  const seen = new Set<LooseProp>();
  function check(prop: LooseProp) {
    assert.ok(registered.has(prop));
    assert.ok(!seen.has(prop));
    seen.add(prop);
    assert.equal(pushOutOfBlocks(world, prop.x, prop.z, Math.hypot(prop.halfWidth, prop.halfLength), prop.y, prop.height, prop, prop), null, prop.model + ' at ' + [prop.x, prop.z]);
  }
  assert.ok(access.length && beachLots.length && cafePatios.length);
  for (const { x, width, sign } of access) {
    check(sign);
    assert.ok(Math.abs(sign.x - x) - sign.halfWidth >= width / 2);
  }
  for (const { panels, planter, bin } of beachLots) {
    assert.ok(panels.length > 1);
    panels.forEach(check);
    check(planter);
    if (bin) check(bin);
  }
  for (const { index, bodies, parts, umbrellas } of cafePatios) {
    const sign = cafePanels[index];
    assert.ok(sign);
    check(sign);
    bodies.forEach(check);
    for (const p of [...parts, ...umbrellas]) assert.ok(bodies.includes(p.prop));
    for (const prop of bodies) assert.equal(looseShapes(prop).length, parts.filter((p) => p.prop === prop).length);
  }
});

test('a second client joining after an impact matches every picnic table part', () => {
  const a = buildWorld(MALIBU), b = buildWorld(MALIBU);
  const table = a.scenery.cafePatios[1]?.umbrellas[0]?.prop;
  assert.ok(table);
  a.looseMotions.set(table, knockLoose(table, 9, -2, -1, 0, 9));
  for (let step = 0; step < 300; step++) stepBreakableProps(a, 1 / 60);
  const remote = b.scenery.cafePatios[1]?.umbrellas[0]?.prop;
  assert.ok(remote);
  for (const state of readPropStates(a)) {
    const decoded = decodePropState(b, encodePropState(state));
    assert.ok(decoded && applyPropState(b, decoded));
  }
  assert.ok(b.looseMotions.has(remote));
  const poses = looseShapes(table, a.looseMotions.get(table));
  looseShapes(remote, b.looseMotions.get(remote)).forEach(({ centre }, i) => {
    const p = poses[i]?.centre;
    assert.ok(p && Math.hypot(p.x - centre.x, p.y - centre.y, p.z - centre.z) < 0.002);
  });
});

test('a panel has working posts and a raised board with clear space underneath', () => {
  const world = buildWorld(MALIBU);
  for (const panel of [...world.scenery.access.map(({ sign }) => sign), ...world.scenery.cafePanels]) {
    const [face, left, right] = looseShapes(panel);
    assert.ok(face && left && right);
    assert.ok(face.bounds.maxZ <= left.bounds.minZ + 1e-6);
    assert.equal(pushOutOfBlocks(world, panel.x, panel.z, 0.23, panel.y, 0.5), null);
    for (const box of [face, left, right]) {
      const { x, y, z } = box.centre;
      assert.ok(pushOutOfBlocks(world, x, z, 0.04, y, 0.05));
    }
  }
});
