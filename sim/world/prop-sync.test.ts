import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildWorld, type World } from './world.ts';
import { applyDoorSync, cloneDoorRegistry, shatterDoor, toggleDoor } from './doors.ts';
import { shatterInteriorGlass } from './interior-glass.ts';
import { damageInteriorProp, nudgeInteriorProps, stepInteriorProps } from './interior-props.ts';
import { createLampFall } from './lamp-fall.ts';
import { knockLoose } from './loose-props.ts';
import { MALIBU } from './malibu.ts';
import { applyPropState, createPropTracker, decodePropState, encodePropState, PROP_CLASSES, PROP_SYNC, propLayout, readPropStates, type PropState } from './prop-sync.ts';
import { createSignalFall } from './traffic-signals.ts';

const source = buildWorld(MALIBU);

function obstacleIndex(world: World, kind: string): number {
  const i = world.scenery.obstacles.findIndex((o) => o.kind === kind);
  assert.ok(i >= 0, `no ${kind}`);
  return i;
}

function relay(from: World, to: World): number {
  let applied = 0;
  for (const state of readPropStates(from)) {
    const decoded = decodePropState(to, JSON.parse(JSON.stringify(encodePropState(state))));
    assert.ok(decoded, `decodes ${state.c}`);
    if (applyPropState(to, decoded)) applied++;
  }
  return applied;
}

test('two builds of the same map share a prop layout', () => {
  assert.equal(propLayout(source), propLayout(buildWorld(MALIBU)));
  assert.match(propLayout(source), /^lamp\d+\./);
});

test('every breakable class survives the wire and lands on the same prop in another world', () => {
  const a = buildWorld(MALIBU);
  const b = buildWorld(MALIBU);
  const lamp = a.lampPosts[3];
  assert.ok(lamp);
  a.lampFalls.set(lamp, createLampFall(12, 4, 14));
  const mastAt = obstacleIndex(a, 'signal-mast');
  const mast = a.scenery.obstacles[mastAt];
  assert.ok(mast?.kind === 'signal-mast');
  a.signalFalls.set(mast, createSignalFall(mast, -8, 3, 12));
  const sign = a.scenery.obstacles[obstacleIndex(a, 'beach-sign')];
  assert.ok(sign?.kind === 'beach-sign');
  a.signFalls.set(sign, { x: 0, z: 1, elapsed: 0.2 });
  const barrel = a.scenery.obstacles[obstacleIndex(a, 'beach-barrel')];
  assert.ok(barrel?.kind === 'beach-barrel');
  a.barrelFalls.set(barrel, { x: 1, z: 0, elapsed: 0.4 });
  const hydrant = a.scenery.obstacles[obstacleIndex(a, 'hydrant')];
  assert.ok(hydrant?.kind === 'hydrant');
  a.hydrantFalls.set(hydrant, { x: -1, z: 0, elapsed: 0.1 });
  const bench = a.scenery.obstacles.find((o) => o.kind === 'loose' && o.model === 'picnic-bench');
  assert.ok(bench?.kind === 'loose');
  a.looseMotions.set(bench, knockLoose(bench, 0, 8, 0, -1, 8));
  const loose = a.scenery.obstacles.find((o) => o.kind === 'loose' || o.kind === 'bin');
  assert.ok(loose && (loose.kind === 'loose' || loose.kind === 'bin'));
  a.looseMotions.set(loose, knockLoose(loose, 10, 0, -1, 0, 8));

  assert.equal(relay(a, b), 7);
  const round = (states: readonly PropState[]): string => JSON.stringify(states.map(encodePropState).sort());
  assert.equal(round(readPropStates(b)), round(readPropStates(a)));
  assert.equal(relay(a, b), 0, 'a prop already down or moving keeps its own motion');
});

test('the tracker reports local breaks once and never echoes remote ones', () => {
  const a = buildWorld(MALIBU);
  const tracker = createPropTracker(a);
  assert.deepEqual(tracker.changes(), []);
  const local = a.lampPosts[0];
  assert.ok(local);
  a.lampFalls.set(local, createLampFall(0, 9, 10));
  const remote: PropState = { c: 'lamp', i: 1, x: 1, z: 0, rate: 2, contactTime: 0.5, t: 0 };
  assert.equal(tracker.apply(remote), true);
  assert.equal(tracker.apply(remote), false);
  const changes = tracker.changes();
  assert.equal(changes.length, 1);
  assert.equal(changes[0]?.c === 'lamp' ? changes[0].i : -1, 0);
  assert.deepEqual(tracker.changes(), []);
});

test('decoding rejects mismatched classes and clamps knocked props near home', () => {
  const hydrantAt = obstacleIndex(source, 'hydrant');
  const mastCode = PROP_CLASSES.indexOf('mast');
  assert.equal(decodePropState(source, [mastCode, hydrantAt, 1, 0, 2, 0.5, 0, 0]), null);
  assert.equal(decodePropState(source, [PROP_CLASSES.indexOf('lamp'), source.lampPosts.length, 1, 0, 2, 0.5, 0]), null);
  assert.equal(decodePropState(source, [99, 0, 1, 0, 0]), null);
  assert.equal(decodePropState(source, 'lamp'), null);
  const looseAt = source.scenery.obstacles.findIndex((o) => o.kind === 'loose' || o.kind === 'bin');
  const home = source.scenery.obstacles[looseAt];
  assert.ok(home);
  const far = decodePropState(source, [PROP_CLASSES.indexOf('loose'), looseAt, home.x + 500, home.z, 0, 900, 0, 99, 1, 0, 1, 2]);
  assert.ok(far?.c === 'loose');
  assert.ok(Math.hypot(far.x - home.x, far.z - home.z) <= PROP_SYNC.reach + 1e-9);
  assert.ok(Math.hypot(far.vx, far.vz) <= PROP_SYNC.maxLaunch + 1e-9);
  assert.equal(far.spin, PROP_SYNC.maxSpin);
});

test('a newer meter hit replaces a prior motion once, without echo or stale rewinds', () => {
  const a = buildWorld(MALIBU), b = buildWorld(MALIBU);
  const meter = a.scenery.sidewalk.street.meters[0]?.prop;
  const remote = b.scenery.sidewalk.street.meters[0]?.prop;
  assert.ok(meter && remote);
  const receiver = createPropTracker(b);
  const transfer = (speed: number) => {
    a.looseMotions.set(meter, knockLoose(meter, speed, 0, -Math.sign(speed), 0, Math.abs(speed), a.looseMotions.get(meter)));
    const next = readPropStates(a)[0];
    assert.ok(next && next.c === 'loose');
    const row = encodePropState(next);
    assert.equal(row.length, 12);
    const state = decodePropState(b, row);
    assert.ok(state);
    return state;
  };
  const first = transfer(5);
  assert.equal(receiver.apply(first), true);
  assert.equal(receiver.apply(first), false);
  assert.equal(receiver.apply(transfer(-8)), true);
  const settled = b.looseMotions.get(remote);
  assert.ok(settled && settled.vx < 0);
  settled.elapsed = 3;
  settled.vx = settled.vz = settled.spin = 0;
  const latest = transfer(4);
  assert.equal(receiver.apply(latest), true);
  assert.equal(receiver.apply(first), false);
  assert.equal(receiver.apply(latest), false);
  const final = b.looseMotions.get(remote);
  assert.ok(final && final.vx > 0 && final.revision === 3);
  assert.deepEqual(receiver.changes(), []);
});

test('toggled and shattered doors encode cleanly, reject invalid or elevator payloads, and never echo', () => {
  const a = buildWorld(MALIBU);
  const b = buildWorld(MALIBU);
  const doorDef = a.doors.defs.find((d) => d.kind !== 'elevator' && d.style === 'glass');
  const woodDef = a.doors.defs.find((d) => d.kind !== 'elevator' && d.style === 'wood');
  const elevDef = a.doors.defs.find((d) => d.kind === 'elevator');
  assert.ok(doorDef && woodDef && elevDef);

  const doorCode = PROP_CLASSES.indexOf('door');
  assert.equal(decodePropState(b, [doorCode, elevDef.id, 1, 1]), null);
  assert.equal(decodePropState(b, [doorCode, a.doors.defs.length, 1, 1]), null);
  assert.equal(decodePropState(b, [doorCode, doorDef.id, 3, 1]), null);
  assert.equal(decodePropState(b, [doorCode, woodDef.id, 2, 1]), null);
  assert.equal(decodePropState(b, [doorCode, doorDef.id, 1, 0]), null);
  assert.equal(decodePropState(b, [doorCode, doorDef.id, 1, 1, 0]), null);

  const trackerA = createPropTracker(a);
  const trackerB = createPropTracker(b);
  assert.deepEqual(trackerA.changes(), []);

  toggleDoor(a.doors, doorDef.id);
  const changes = trackerA.changes();
  assert.equal(changes.length, 1);
  assert.deepEqual(changes[0], { c: 'door', i: doorDef.id, open: true, revision: 1 });
  assert.deepEqual(trackerA.changes(), []);

  const first = changes[0];
  assert.ok(first);
  const row = encodePropState(first);
  assert.deepEqual(row, [doorCode, doorDef.id, 1, 1]);
  const decoded = decodePropState(b, row);
  assert.deepEqual(decoded, first);
  assert.ok(decoded);
  assert.equal(trackerB.apply(decoded, false), true);
  assert.equal(trackerB.apply(decoded, false), false);
  assert.deepEqual(trackerB.changes(), []);
  assert.equal(b.doors.states[doorDef.id]?.targetOpen, true);
  assert.equal(b.doors.states[doorDef.id]?.open, 0);

  const cloned = cloneDoorRegistry(a.doors);
  toggleDoor(cloned, doorDef.id);
  assert.equal(a.doors.states[doorDef.id]?.revision, 1);
  assert.equal(cloned.states[doorDef.id]?.revision, 2);

  assert.equal(trackerB.apply({ c: 'door', i: doorDef.id, open: false, revision: 2 }, false), true);
  assert.equal(trackerB.apply({ c: 'door', i: doorDef.id, open: true, revision: 2 }, false), true);
  assert.equal(trackerB.apply({ c: 'door', i: doorDef.id, open: false, revision: 2 }, false), false);
  assert.equal(b.doors.states[doorDef.id]?.targetOpen, true);
  assert.deepEqual(trackerB.changes(), []);

  assert.equal(shatterDoor(a.doors, doorDef.id), true);
  const shatterChanges = trackerA.changes();
  assert.equal(shatterChanges.length, 1);
  const shatterItem = shatterChanges[0];
  assert.ok(shatterItem);
  assert.deepEqual(shatterItem, { c: 'door', i: doorDef.id, open: true, shattered: true, revision: 2 });
  assert.deepEqual(trackerA.changes(), []);
  const shatterRow = encodePropState(shatterItem);
  assert.deepEqual(shatterRow, [doorCode, doorDef.id, 2, 2]);
  const shatterDecoded = decodePropState(b, shatterRow);
  assert.deepEqual(shatterDecoded, shatterItem);
  assert.ok(shatterDecoded);
  assert.equal(trackerB.apply(shatterDecoded, false), true);
  assert.equal(b.doors.states[doorDef.id]?.shattered, true);
  assert.equal(b.doors.states[doorDef.id]?.open, 1);
  assert.deepEqual(trackerB.changes(), []);
  assert.equal(applyDoorSync(b.doors, woodDef.id, true, 1, false, true), false);

  const glassCode = PROP_CLASSES.indexOf('glass');
  assert.equal(decodePropState(b, [glassCode, a.interiorGlass.panes.length]), null);
  assert.equal(decodePropState(b, [glassCode, 0, 1]), null);
  assert.equal(shatterInteriorGlass(a.interiorGlass, 0), true);
  const glassChanges = trackerA.changes();
  assert.deepEqual(glassChanges, [{ c: 'glass', i: 0 }]);
  assert.deepEqual(trackerA.changes(), []);
  const glassRow = encodePropState({ c: 'glass', i: 0 });
  assert.deepEqual(glassRow, [glassCode, 0]);
  const glassDecoded = decodePropState(b, glassRow);
  assert.deepEqual(glassDecoded, { c: 'glass', i: 0 });
  assert.ok(glassDecoded);
  assert.equal(trackerB.apply(glassDecoded, false), true);
  assert.equal(trackerB.apply(glassDecoded, false), false);
  assert.equal(b.interiorGlass.broken[0], 1);
  assert.deepEqual(trackerB.changes(), []);
});

test('interior props encode into 10-number tuples, validate bounds, replicate launch and settle without echo, and reject un-exploding', () => {
  const a = buildWorld(MALIBU);
  const b = buildWorld(MALIBU);
  const crate = a.interiorProps.defs.find((d) => d.behavior === 'movable');
  const drum = a.interiorProps.defs.find((d) => d.behavior === 'explosive');
  assert.ok(crate && drum);

  const ipropCode = PROP_CLASSES.indexOf('iprop');
  assert.equal(decodePropState(b, [ipropCode, crate.id, crate.spawnX, crate.floorY, crate.spawnZ, 0, 0, 0, 0, 2]), null, 'non-explosive prop must reject exploded flag');
  assert.equal(decodePropState(b, [ipropCode, crate.id, crate.spawnX, crate.floorY, crate.spawnZ, 0, 0, 0, 0, 3]), null, 'invalid status bits must be rejected');
  assert.equal(decodePropState(b, [ipropCode, a.interiorProps.defs.length, 0, 0, 0, 0, 0, 0, 0, 0]), null);
  assert.equal(decodePropState(b, [ipropCode, crate.id, 0, 0, 0, 0, 0, 0, 0]), null);

  const clamped = decodePropState(b, [ipropCode, crate.id, crate.spawnX + 999, crate.floorY + 50, crate.spawnZ, 0, 999, 999, 0, 0]);
  assert.ok(clamped && clamped.c === 'iprop');
  assert.ok(Math.hypot(clamped.x - crate.spawnX, clamped.z - crate.spawnZ) <= PROP_SYNC.reach + 1e-6);
  assert.ok(clamped.y <= crate.floorY + 3.5 + 1e-6);
  assert.ok(Math.hypot(clamped.vx, clamped.vz) <= PROP_SYNC.maxLaunch + 1e-6);

  const trackerA = createPropTracker(a);
  const trackerB = createPropTracker(b);
  assert.equal(nudgeInteriorProps(a.interiorProps, crate.spawnX - 0.5, crate.floorY, crate.spawnZ, 4.0, 0, 0.38, 1.78), true);
  const launch = trackerA.changes().find((c) => c.c === 'iprop' && c.i === crate.id);
  assert.ok(launch && launch.c === 'iprop');
  const launchRow = encodePropState(launch);
  assert.equal(launchRow.length, 10);
  const decodedLaunch = decodePropState(b, launchRow);
  assert.ok(decodedLaunch && decodedLaunch.c === 'iprop');
  assert.equal(trackerB.apply(decodedLaunch, false), true);
  assert.equal(trackerB.apply(decodedLaunch, false), false);
  assert.deepEqual(trackerB.changes(), []);

  for (let i = 0; i < 240; i++) stepInteriorProps(a.interiorProps, () => null, 1 / 60, []);
  const settled = trackerA.changes().find((c) => c.c === 'iprop' && c.i === crate.id);
  assert.ok(settled && settled.c === 'iprop' && settled.vx === 0 && settled.vz === 0);
  const decodedSettle = decodePropState(b, encodePropState(settled));
  assert.ok(decodedSettle);
  assert.equal(trackerB.apply(decodedSettle, false), true);
  assert.deepEqual(trackerB.changes(), []);

  const boom = damageInteriorProp(a.interiorProps, drum.id, 100, 1, 0, 0, 1);
  assert.equal(boom.detonated, true);
  const boomChange = trackerA.changes().find((c) => c.c === 'iprop' && c.i === drum.id);
  assert.ok(boomChange && boomChange.c === 'iprop' && boomChange.exploded === true);
  const decodedBoom = decodePropState(b, encodePropState(boomChange));
  assert.ok(decodedBoom);
  assert.equal(trackerB.apply(decodedBoom, false), true);
  assert.equal(b.interiorProps.states[drum.id]?.exploded, true);
  assert.equal(
    trackerB.apply({ c: 'iprop', i: drum.id, x: drum.spawnX, y: drum.floorY, z: drum.spawnZ, yaw: 0, vx: 0, vy: 0, vz: 0, broken: false, exploded: false, revision: boomChange.revision + 1 }, false),
    false,
    'exploded prop must never un-explode',
  );
  const crateSt = a.interiorProps.states[crate.id];
  assert.ok(crateSt);
  crateSt.revision = PROP_SYNC.maxRevision;
  assert.equal(damageInteriorProp(a.interiorProps, crate.id, 10, 1, 0, 0, 1).hit, true);
  assert.equal(crateSt.revision, PROP_SYNC.maxRevision, 'local revision must stay capped at PROP_SYNC.maxRevision');
  const cappedRow = encodePropState({ c: 'iprop', i: crate.id, x: crateSt.x, y: crateSt.y, z: crateSt.z, yaw: 0, vx: 0, vy: 0, vz: 0, broken: false, exploded: false, revision: PROP_SYNC.maxRevision + 5 });
  assert.ok(decodePropState(b, cappedRow) !== null, 'encoded iprop must remain decodable at revision cap');
  assert.equal(
    trackerB.apply({ c: 'iprop', i: crate.id, x: crate.spawnX, y: crate.floorY, z: crate.spawnZ, yaw: 0, vx: 0, vy: 0, vz: 0, broken: false, exploded: false, revision: PROP_SYNC.maxRevision }, false),
    false,
    'remote updates at exact maxRevision cap must be rejected so local mutations keep headroom',
  );

  const vase = a.interiorProps.defs.find((d) => d.behavior === 'fragile');
  assert.ok(vase);
  assert.equal(trackerB.apply({ c: 'iprop', i: vase.id, x: vase.spawnX, y: vase.floorY, z: vase.spawnZ, yaw: 0, vx: 0, vy: 0, vz: 0, broken: true, exploded: false, revision: 1 }, false), true);
  assert.equal(trackerB.apply({ c: 'iprop', i: vase.id, x: vase.spawnX + 0.1, y: vase.floorY, z: vase.spawnZ, yaw: 0, vx: 0, vy: 0, vz: 0, broken: false, exploded: false, revision: 2 }, false), true);
  assert.equal(b.interiorProps.states[vase.id]?.broken, true, 'broken fragile prop must stay broken across higher-revision updates');
  assert.deepEqual(trackerB.changes(), []);
});
