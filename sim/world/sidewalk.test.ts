import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCar } from '../car.ts';
import { DT } from '../clock.ts';
import { DRIFT_ZONES } from '../drift-zones.ts';
import { malibuGroundAt } from '../world.ts';
import { VEHICLES } from './vehicle-contact.ts';
import { collideCar } from './drive.ts';
import { looseBox, looseResting, type LooseProp } from './loose-props.ts';
import { MALIBU } from './malibu.ts';
import { applyPropState, decodePropState, encodePropState, readPropStates } from './prop-sync.ts';
import { planShopStreet } from './shopfronts.ts';
import { buildWorld, pushOutOfBlocks, stepBreakableProps } from './world.ts';

const world = buildWorld(MALIBU);
const layout = world.scenery.sidewalk;

test('each freestanding sidewalk placement owns a registered collision body with room at rest', () => {
  const registered = new Set(world.scenery.obstacles);
  const checked = new Set<LooseProp>();
  function check(p: LooseProp) {
    assert.ok(registered.has(p), p.model);
    if (checked.has(p)) return;
    checked.add(p);
    const radius = Math.hypot(p.halfWidth, p.halfLength);
    const overlap = pushOutOfBlocks(world, p.x, p.z, radius, p.y, p.height, p, p);
    assert.equal(overlap, null, p.model + ' at ' + [p.x, p.z]);
  }
  for (const [family, group] of Object.entries(layout.street)) {
    if (family === 'drains' || family === 'treeWells') continue;
    for (const item of group) {
      assert.ok('prop' in item, family + ' missing a body');
      check(item.prop);
    }
  }
  for (const item of [...layout.planters, ...layout.racks, ...layout.delineators, ...planShopStreet(world).patio]) check(item.prop);
  for (const p of [...layout.rails.map(r => r.prop), ...layout.signals.flat(), ...layout.guides, ...layout.cameras, ...layout.bollards]) check(p);
  for (const zone of layout.timing) {
    for (const gate of [zone.a, zone.b]) {
      assert.equal(gate.length, 2);
      for (const post of gate) check(post);
    }
  }
  assert.ok(checked.size > 7000);
  for (const palm of layout.palms) {
    assert.ok(world.scenery.obstacles.some((o) => o.kind === 'tree' && o.x === palm.x && o.z === palm.z));
  }
});

test('the full scoring width clears both timing posts even for a sideways coupe', () => {
  const reach = Math.hypot(VEHICLES.coupe.halfWidth, VEHICLES.coupe.halfLength);
  for (const zone of DRIFT_ZONES) {
    const pair = layout.timing.find(p => p.id === zone.id);
    assert.ok(pair);
    for (const [gate, posts] of [[zone.gateA, pair.a], [zone.gateB, pair.b]] as const) {
      for (const p of posts) {
        const lateral = (p.x - gate.x) * Math.cos(gate.yaw) - (p.z - gate.z) * Math.sin(gate.yaw);
        assert.ok(Math.abs(lateral) > zone.halfWidth + reach + p.halfWidth);
        assert.ok(Math.abs(p.y - malibuGroundAt(world, p.x, p.z)) < 0.025);
      }
    }
  }
});

function drive(p: LooseProp, speed: number, heading: number, reverse = false, sideways = 0) {
  const car = createCar(world.loopTrack);
  const dx = Math.sin(heading), dz = Math.cos(heading);
  Object.assign(car, {
    x: p.x - dx * 2.29, z: p.z - dz * 2.29, yaw: heading + (reverse ? Math.PI : 0),
    vx: dx * speed + dz * sideways, vz: dz * speed - dx * sideways,
  });
  collideCar(car, world, p.y);
  return car;
}

test('Main Street meter, mailbox, flag, speed camera and bench stop a crawl and take forward, reversing and sliding hits', () => {
  const targets = [
    ['parking-meter', -6.54, 165, -Math.PI / 2], ['mailbox', -9.32, 151, -Math.PI / 2],
    ['flagpole', -9.45, 165, Math.PI], ['speed-camera', -6.7, 160, -Math.PI / 2],
    ['bench', -9.28, 171.9, -Math.PI / 2],
  ] as const;
  for (const [model, x, z, heading] of targets) {
    const prop = world.scenery.obstacles.find((p) => p.kind === 'loose' && p.model === model && Math.hypot(p.x - x, p.z - z) < 0.01);
    assert.ok(prop?.kind === 'loose', model);
    assert.ok(drive(prop, 0.7, heading).wallContact, model);
    assert.equal(world.looseMotions.has(prop), false, model);
    for (const [speed, reverse, sideways] of [[4, false, 0], [42, false, 0], [8, true, 0], [3, false, 7]] as const) {
      drive(prop, speed, heading, reverse, sideways);
      const motion = world.looseMotions.get(prop);
      assert.ok(motion?.topples, model + ' speed ' + speed);
      assert.ok(motion.vx * Math.sin(heading) + motion.vz * Math.cos(heading) > 0);
      world.looseMotions.clear();
    }
  }
});

test('a fallen meter moves its walking contact off the original spot and relays to a second world', () => {
  const meter = layout.street.meters.find((p) => Math.hypot(p.x + 6.54, p.z - 165) < 0.01)?.prop;
  assert.ok(meter);
  drive(meter, 3, -Math.PI / 2);
  for (let i = 0; i < 240; i++) stepBreakableProps(world, DT);
  const motion = world.looseMotions.get(meter);
  assert.ok(motion && looseResting(motion));
  const { centre } = looseBox(meter, motion);
  assert.equal(pushOutOfBlocks(world, meter.x, meter.z, 0.25, 0, 1.7), null);
  const peer = buildWorld(MALIBU);
  for (const state of readPropStates(world)) {
    const received = decodePropState(peer, JSON.parse(JSON.stringify(encodePropState(state))));
    assert.ok(received && applyPropState(peer, received));
  }
  for (const sim of [world, peer]) {
    assert.ok(pushOutOfBlocks(sim, centre.x, centre.z, 0.25, 0, 1.7));
    assert.equal(pushOutOfBlocks(sim, meter.x, meter.z, 0.25, 0, 1.7), null);
  }
  world.looseMotions.clear();
});
