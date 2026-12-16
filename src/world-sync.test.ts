import { createCar } from '../sim/car.ts';
import { collideCar } from '../sim/world/drive.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseOwaGameEvent, parseOwaWorld, type OwaGameEvent } from '../net/owa-realtime.ts';
import { releaseFixture } from '../sim/world/detached.ts';
import { knockLoose, LOOSE_PROPS } from '../sim/world/loose-props.ts';
import { DT } from '../sim/clock.ts';
import { buildWorld, stepBreakableProps } from '../sim/world/world.ts';
import { stepDoors, toggleDoor } from '../sim/world/doors.ts';
import { damageInteriorProp, nudgeInteriorProps, stepInteriorProps } from '../sim/world/interior-props.ts';
import { createLampFall } from '../sim/world/lamp-fall.ts';
import { MALIBU } from '../sim/world/malibu.ts';
import { encodePropState, PROP_SYNC, propLayout, readPropStates } from '../sim/world/prop-sync.ts';
import { createWorldSync, WORLD_SYNC } from './world-sync.ts';

function fakeNet(state: 'offline' | 'connecting' | 'online', accept = true) {
  const sent: OwaGameEvent[] = [];
  return { sent, net: { state, sendEvent: (e: OwaGameEvent) => { if (accept) sent.push(e); return accept; } } };
}

test('a pole broken in one world falls in another, and only once', () => {
  const a = buildWorld(MALIBU);
  const b = buildWorld(MALIBU);
  const out = fakeNet('online');
  const syncA = createWorldSync(a, out.net);
  const inB = fakeNet('online');
  const syncB = createWorldSync(b, inB.net);
  const lamp = a.lampPosts[5];
  assert.ok(lamp);
  a.lampFalls.set(lamp, createLampFall(3, 9, 12));
  syncA.step();
  assert.equal(out.sent.length, 1);
  const event = out.sent[0];
  assert.ok(event);
  assert.equal(syncB.handleEvent(event, { x: lamp.x + 5, z: lamp.z }), true);
  assert.equal(syncB.handleEvent(event, { x: lamp.x + 5, z: lamp.z }), false);
  syncB.step();
  assert.equal(inB.sent.length, 0, 'a remote break is not echoed');
  assert.equal(readPropStates(b).length, 1);
});

test('a far or unknown sender cannot break props, and offline breaks are not sent later', () => {
  const a = buildWorld(MALIBU);
  const lamp = a.lampPosts[2];
  assert.ok(lamp);
  const sync = createWorldSync(a, fakeNet('online').net);
  const event: OwaGameEvent = { k: 'prop', p: [0, 2, 1, 0, 2, 0.4, 0] };
  assert.equal(sync.handleEvent(event, null), false);
  assert.equal(sync.handleEvent(event, { x: lamp.x + WORLD_SYNC.senderReach + 1, z: lamp.z }), false);
  const offline = fakeNet('offline');
  const quiet = createWorldSync(a, offline.net);
  const other = a.lampPosts[7];
  assert.ok(other);
  a.lampFalls.set(other, createLampFall(1, 0, 10));
  quiet.step();
  assert.equal(offline.sent.length, 0);
});

test('a late joiner applies the baseline only from a matching layout', () => {
  const a = buildWorld(MALIBU);
  const lamp = a.lampPosts[1];
  assert.ok(lamp);
  a.lampFalls.set(lamp, createLampFall(0, 1, 10));
  const props = readPropStates(a).map(encodePropState);
  const b = buildWorld(MALIBU);
  const sync = createWorldSync(b, fakeNet('online').net);
  assert.equal(sync.handleBaseline({ layout: 'other', props }), 0);
  assert.equal(sync.handleBaseline({ layout: propLayout(b), props }), 1);
  assert.equal(readPropStates(b).length, 1);
});

test('a meter sends one launch and one rest pose per strike, including a distant second strike and a late join', () => {
  const a = buildWorld(MALIBU), b = buildWorld(MALIBU);
  const out = fakeNet('online'), replies = fakeNet('online');
  const syncA = createWorldSync(a, out.net), syncB = createWorldSync(b, replies.net);
  const meter = a.scenery.sidewalk.street.meters.find((i) => Math.hypot(i.x + 6.54, i.z - 165) < 0.01)?.prop;
  assert.ok(meter);
  for (const dx of [0.2, 0, 0]) {
    const dz = -Math.sqrt(1 - dx ** 2);
    const m = knockLoose(meter, dx * 30, dz * 30, -dx, -dz, 30, a.looseMotions.get(meter));
    a.looseMotions.set(meter, m);
    const send = () => {
      syncA.step();
      const event = out.sent.shift();
      assert.ok(event && event.k === 'prop');
      const skipped = event.p.slice();
      skipped[10] = 90000;
      assert.equal(syncB.handleEvent({ k: 'prop', p: skipped }, m), false);
      assert.equal(syncB.handleEvent(event, m), true);
      assert.equal(syncB.handleEvent(event, m), false);
      syncB.step();
      assert.equal(replies.sent.length, 0);
    };
    send();
    for (let i = 0; i < 480; i++) stepBreakableProps(a, DT);
    for (let i = 0; i < 120; i++) stepBreakableProps(b, DT);
    send();
    syncA.step();
    assert.equal(out.sent.length, 0);
    assert.deepEqual(readPropStates(b).map(encodePropState), readPropStates(a).map(encodePropState));
  }
  const c = buildWorld(MALIBU);
  const props = readPropStates(a).map(encodePropState);
  assert.equal(createWorldSync(c, fakeNet('online').net).handleBaseline({ layout: propLayout(a), props }), 1);
  assert.deepEqual(readPropStates(c).map(encodePropState), props);
});

test('a released lamp uses the event budget, requires a nearby sender and keeps its settled movement in a baseline', () => {
  const origin = buildWorld(MALIBU), peer = buildWorld(MALIBU);
  const { net, sent } = fakeNet('online');
  const host = createWorldSync(origin, net), other = createWorldSync(peer, fakeNet('online').net);
  const lamp = origin.lampPosts.find((p) => Math.hypot(p.x - 9.4, p.z - 179) < 0.1);
  assert.ok(lamp);
  releaseFixture(origin, lamp, -4, 11, 0, -1, 11);
  host.step();
  const event = sent[0];
  assert.ok(sent.length === 1 && event && event.k === 'prop' && event.p.length === 12);
  assert.equal(other.handleEvent(event, { x: lamp.x + 100, z: lamp.z }), false);
  assert.equal(peer.released.size, 0);
  assert.equal(other.handleEvent(event, lamp), true);
  assert.equal(other.handleEvent(event, lamp), false);
  for (let i = 0; i < 420; i++) {
    stepBreakableProps(origin, DT);
    stepBreakableProps(peer, DT);
  }
  host.step();
  const props = readPropStates(origin).map(encodePropState);
  assert.equal(other.handleBaseline({ layout: propLayout(origin), props }), props.length);
  assert.deepEqual(readPropStates(peer).map(encodePropState), props);
});

test('each movable family survives peer delivery, duplicate suppression and a fresh client baseline', () => {
  const a = buildWorld(MALIBU), b = buildWorld(MALIBU), c = buildWorld(MALIBU);
  const out = fakeNet('online'), replies = fakeNet('online');
  const sender = createWorldSync(a, out.net), peer = createWorldSync(b, replies.net);
  const joined = createWorldSync(c, fakeNet('online').net);
  const sent = new Set<string>();
  for (const prop of a.scenery.obstacles) {
    if (prop.kind !== 'loose' && prop.kind !== 'bin') continue;
    const model = prop.kind === 'bin' ? 'service-bin' : prop.model;
    if (sent.has(model)) continue;
    sent.add(model);
    a.looseMotions.set(prop, knockLoose(prop, 0, 8, 0, -1, 8));
    sender.step();
    assert.equal(out.sent.length, 1, model);
    const decoded = parseOwaGameEvent(JSON.parse(JSON.stringify(out.sent.shift())));
    assert.ok(decoded && decoded.k === 'prop', model);
    assert.ok(peer.handleEvent(decoded, prop), model);
    assert.equal(peer.handleEvent(decoded, prop), false, model);
  }
  assert.deepEqual(sent, new Set(Object.keys(LOOSE_PROPS.masses)));
  peer.step();
  assert.equal(replies.sent.length, 0);
  const snapshot = readPropStates(a).map(encodePropState);
  const baseline = parseOwaWorld(JSON.parse(JSON.stringify({ layout: propLayout(a), props: snapshot })));
  assert.ok(baseline);
  assert.equal(joined.handleBaseline(baseline), sent.size);
  assert.equal(joined.handleBaseline(baseline), 0);
  for (const recipient of [b, c]) {
    assert.deepEqual(readPropStates(recipient).map(encodePropState), baseline.props);
  }
});

test('the Main Street flagpole follows the meter driver across asymmetric stepping and a late join', () => {
  const a = buildWorld(MALIBU), b = buildWorld(MALIBU), c = buildWorld(MALIBU);
  const out = fakeNet('online'), replies = fakeNet('online');
  const sender = createWorldSync(a, out.net), peer = createWorldSync(b, replies.net);
  const joined = createWorldSync(c, fakeNet('online').net);
  const car = createCar(a.loopTrack);
  const meter = a.scenery.sidewalk.street.meters.find(i => Math.hypot(i.x + 6.54, i.z - 165) < 0.01)?.prop;
  const pole = a.scenery.sidewalk.street.flags.find(i => Math.hypot(i.x + 9.45, i.z - 165) < 0.01)?.prop;
  assert.ok(meter && pole);
  Object.assign(car, { x: meter.x + 2.29, z: meter.z, yaw: -Math.PI / 2, vx: -11, vz: 0 });
  collideCar(car, a, meter.y);
  assert.ok(a.looseMotions.has(meter));
  sender.step();
  const launch = out.sent.shift();
  assert.ok(launch && peer.handleEvent(launch, car));
  for (let i = 0; i < 120; i++) {
    stepBreakableProps(b, DT);
    peer.step();
  }
  assert.equal(replies.sent.length, 0);
  for (let i = 0; i < 600; i++) stepBreakableProps(a, DT);
  assert.ok(a.looseMotions.has(pole));
  sender.step();
  for (const outbound of out.sent) {
    const event = parseOwaGameEvent(JSON.parse(JSON.stringify(outbound)));
    assert.ok(event);
    assert.equal(peer.handleEvent(event, car), true);
    assert.equal(peer.handleEvent(event, car), false);
  }
  assert.equal(peer.handleEvent(launch, car), false);
  peer.step();
  assert.equal(replies.sent.length, 0);
  const props = readPropStates(a).map(encodePropState);
  assert.equal(joined.handleBaseline({ layout: propLayout(a), props }), props.length);
  for (const w of [b, c]) assert.deepEqual(readPropStates(w).map(encodePropState), props);
  const replica = b.scenery.sidewalk.street.meters.find(i => i.x === meter.x && i.z === meter.z)?.prop;
  assert.ok(replica);
  const rest = b.looseMotions.get(replica);
  assert.ok(rest);
  b.looseMotions.set(replica, knockLoose(replica, 0, 9, 0, -1, 9, rest));
  peer.step();
  const repeat = replies.sent.shift();
  assert.ok(repeat && sender.handleEvent(repeat, rest));
  assert.equal(sender.handleEvent(launch, car), false);
});

test('a pole broken while reconnecting is reported once the link is back', () => {
  const world = buildWorld(MALIBU);
  const { sent, net } = fakeNet('connecting');
  const sync = createWorldSync(world, net);
  const lamp = world.lampPosts[7];
  assert.ok(lamp);
  world.lampFalls.set(lamp, createLampFall(1, 0, 10));
  sync.step();
  assert.equal(sent.length, 0);
  net.state = 'online';
  sync.step();
  assert.equal(sent.length, 1);
});

test('doors sync live across peers, enforce sender reach and revision skip bounds, and snap on late join', () => {
  const a = buildWorld(MALIBU), b = buildWorld(MALIBU), c = buildWorld(MALIBU);
  const outA = fakeNet('online'), outB = fakeNet('online'), outC = fakeNet('online');
  const syncA = createWorldSync(a, outA.net);
  const syncB = createWorldSync(b, outB.net);
  const syncC = createWorldSync(c, outC.net);
  const door = a.doors.defs.find((d) => d.kind === 'hinged');
  assert.ok(door);

  toggleDoor(a.doors, door.id);
  syncA.step();
  const openEvent = outA.sent.shift();
  assert.ok(openEvent && openEvent.k === 'prop');
  assert.equal(syncB.handleEvent(openEvent, { x: door.x + WORLD_SYNC.senderReach + 5, z: door.z }), false);
  const skipped = openEvent.p.slice();
  skipped[3] = PROP_SYNC.maxSkip + 2;
  assert.equal(syncB.handleEvent({ k: 'prop', p: skipped }, door), false);
  assert.equal(syncB.handleEvent(openEvent, door), true);
  assert.equal(syncB.handleEvent(openEvent, door), false);
  assert.equal(b.doors.states[door.id]?.targetOpen, true);
  assert.equal(b.doors.states[door.id]?.open, 0);
  for (let i = 0; i < 60; i++) stepDoors(b.doors, DT);
  assert.equal(b.doors.states[door.id]?.open, 1);
  syncB.step();
  assert.equal(outB.sent.length, 0);

  const baselineProps = readPropStates(a).map(encodePropState);
  assert.equal(syncC.handleBaseline({ layout: propLayout(a), props: baselineProps }), 1);
  assert.equal(c.doors.states[door.id]?.targetOpen, true);
  assert.equal(c.doors.states[door.id]?.open, 1);
  assert.equal(c.doors.states[door.id]?.revision, 1);

  toggleDoor(c.doors, door.id);
  syncC.step();
  const closeEvent = outC.sent.shift();
  assert.ok(closeEvent && closeEvent.k === 'prop');
  assert.equal(syncA.handleEvent(closeEvent, door), true);
  assert.equal(syncB.handleEvent(closeEvent, door), true);
  assert.equal(a.doors.states[door.id]?.targetOpen, false);
  assert.equal(b.doors.states[door.id]?.revision, 2);
});

test('interior props sync live across peers, enforce sender reach and skip bounds, and snap on late join without echo', () => {
  const a = buildWorld(MALIBU), b = buildWorld(MALIBU), c = buildWorld(MALIBU);
  const outA = fakeNet('online'), outB = fakeNet('online'), outC = fakeNet('online');
  const syncA = createWorldSync(a, outA.net);
  const syncB = createWorldSync(b, outB.net);
  const syncC = createWorldSync(c, outC.net);
  const crate = a.interiorProps.defs.find((d) => d.behavior === 'movable');
  const drum = a.interiorProps.defs.find((d) => d.behavior === 'explosive');
  assert.ok(crate && drum);

  assert.equal(nudgeInteriorProps(a.interiorProps, crate.spawnX - 0.5, crate.floorY, crate.spawnZ, 4.5, 0, 0.38, 1.78), true);
  syncA.step();
  const launchEvent = outA.sent.find((e) => e.k === 'prop' && e.p[1] === crate.id);
  assert.ok(launchEvent && launchEvent.k === 'prop');
  const sender = { x: crate.spawnX, z: crate.spawnZ };
  assert.equal(syncB.handleEvent(launchEvent, { x: crate.spawnX + WORLD_SYNC.senderReach + 5, z: crate.spawnZ }), false);
  const skipped = launchEvent.p.slice();
  skipped[9] = (PROP_SYNC.maxSkip + 2) * 4;
  assert.equal(syncB.handleEvent({ k: 'prop', p: skipped }, sender), false);

  assert.equal(syncB.handleEvent(launchEvent, sender), true);
  assert.equal(syncB.handleEvent(launchEvent, sender), false);
  for (let i = 0; i < 180; i++) {
    stepInteriorProps(a.interiorProps, () => null, DT, []);
    stepInteriorProps(b.interiorProps, () => null, DT, []);
  }
  syncB.step();
  assert.equal(outB.sent.length, 0, 'remote interior prop settling must not echo');

  assert.equal(damageInteriorProp(a.interiorProps, drum.id, 100, 1, 0, 0, 1).detonated, true);
  const baselineProps = readPropStates(a).map(encodePropState);
  assert.ok(syncC.handleBaseline({ layout: propLayout(a), props: baselineProps }) >= 2);
  assert.equal(c.interiorProps.states[drum.id]?.exploded, true);
  assert.equal(c.interiorProps.states[crate.id]?.replicated, true);
  syncC.step();
  assert.equal(outC.sent.length, 0, 'late-joiner baseline interior props must never echo');
});

test('applyServerProp animates authoritative server door swings without echoing prop events back', () => {
  const world = buildWorld(MALIBU);
  const out = fakeNet('online');
  const sync = createWorldSync(world, out.net);
  const door = world.doors.defs.find((d) => d.kind === 'hinged');
  assert.ok(door);

  assert.equal(sync.applyServerProp({ c: 'door', i: door.id, open: true, revision: 1 }, false), true);
  assert.equal(world.doors.states[door.id]?.targetOpen, true);
  assert.equal(world.doors.states[door.id]?.open, 0);
  for (let i = 0; i < 60; i++) stepDoors(world.doors, DT);
  assert.equal(world.doors.states[door.id]?.open, 1);
  sync.step();
  assert.equal(out.sent.length, 0, 'server-authoritative citizen doors must not echo back to server');

  assert.equal(sync.applyServerProp({ c: 'door', i: door.id, open: false, revision: 2 }, false), true);
  assert.equal(world.doors.states[door.id]?.targetOpen, false);
  sync.step();
  assert.equal(out.sent.length, 0);
});
