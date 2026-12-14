import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCar } from '../car.ts';
import { DT } from '../clock.ts';
import { breakParameters, fixtureFrom, type Breakaway } from './detached.ts';
import { collideCar } from './drive.ts';
import { knockLoose, LOOSE_PROPS, looseResting, looseShapes, RELEASE_MASSES, type LooseProp } from './loose-props.ts';
import { MALIBU } from './malibu.ts';
import { createPropTracker, decodePropState, encodePropState, readPropStates, type PropState } from './prop-sync.ts';
import { VEHICLES } from './vehicle-contact.ts';
import { buildWorld, pushOutOfBlocks, stepBreakableProps, type World } from './world.ts';

function contact(world: World, x: number, y: number, z: number, tag: Breakaway | LooseProp) {
  const radius = Math.hypot(VEHICLES.coupe.halfWidth, VEHICLES.coupe.halfLength);
  for (let i = 0; i < 16; i++) {
    const yaw = i * Math.PI / 8, dx = Math.sin(yaw), dz = Math.cos(yaw);
    for (const gap of [2.2, 2.08, 1.97, 1.84]) {
      const at = { x: x - gap * dx, z: z - gap * dz };
      const hit = pushOutOfBlocks(world, at.x, at.z, radius, y, VEHICLES.coupe.height, { ...VEHICLES.coupe, yaw });
      if (hit && hit.nx * dx + hit.nz * dz < -0.85 && (fixtureFrom(hit) === tag || hit.loose === tag)) {
        return { ...at, yaw, dx, dz, nx: hit.nx, nz: hit.nz };
      }
    }
  }
  return null;
}

function fixturesIn(a: World): Breakaway[] {
  return [...a.lampPosts, ...a.scenery.beachSigns, ...a.scenery.beachBarrels, ...a.scenery.hydrants,
    ...Array.from(a.scenery.signalMasts.values()).flat()];
}

function settle(world: World) {
  for (let t = 0; t < 540; t++) stepBreakableProps(world, DT);
}

function decode(world: World, state: PropState) {
  const decoded = decodePropState(world, encodePropState(state));
  assert.ok(decoded);
  return decoded;
}

test('each breakaway assembly slides, keeps walking contact and takes a second reversing hit with peer correction and late join', () => {
  const a = buildWorld(MALIBU), b = buildWorld(MALIBU), late = buildWorld(MALIBU);
  const out = createPropTracker(a), live = createPropTracker(b), join = createPropTracker(late);
  const pending = new Set(Object.keys(RELEASE_MASSES));
  for (const source of fixturesIn(a)) {
    const kind = 'kind' in source ? source.kind : 'street-lamp';
    if (!pending.has(kind)) continue;
    const y = 'kind' in source ? source.y : source.base;
    const at = contact(a, source.x, y, source.z, source);
    if (!at) continue;
    const car = createCar(a.loopTrack);
    const strike = (speed: number) => {
      Object.assign(car, { ...at, vx: at.dx * speed, vz: at.dz * speed });
      collideCar(car, a, y);
    };
    strike(RELEASE_MASSES[kind === 'street-lamp' || !('kind' in source) ? 'street-lamp' : source.kind] <= LOOSE_PROPS.postMass
      ? LOOSE_PROPS.nudgeSpeed * 0.8 : breakParameters(source).breakSpeed - 1);
    assert.ok(!a.released.has(source));
    strike(21);
    const prop = a.released.get(source);
    assert.ok(prop?.release, kind);
    const first = out.changes().find((s) => s.c === 'released');
    assert.ok(first?.c === 'released');
    assert.equal(live.apply(decode(b, first)), true);
    settle(a);
    const m = a.looseMotions.get(prop);
    assert.ok(m && looseResting(m), kind);
    assert.ok(Math.hypot(m.x - source.x, m.z - source.z) > 0.05, kind);
    const rest = out.changes().find((s) => s.c === 'released' && s.i === first.i);
    assert.ok(rest && live.apply(decode(b, rest)), kind);
    const shape = looseShapes(prop, m)[0];
    assert.ok(shape);
    const { x, z } = shape.centre;
    const bottom = shape.bounds.minY;
    assert.ok(pushOutOfBlocks(a, x, z, 0.16, bottom, 1.78), kind);
    if ('kind' in source && source.kind === 'signal-mast') {
      const size = { yaw: 0, halfWidth: 0.04, halfLength: 0.04 };
      const base = pushOutOfBlocks(a, source.x, source.z, 0.06, 0, 0.28, size);
      assert.ok(base && !base.mast && !base.loose);
    }
    const back = contact(a, x, bottom, z, prop);
    assert.ok(back, kind);
    Object.assign(car, { x: back.x, z: back.z, yaw: back.yaw + Math.PI, vx: back.dx * 11, vz: back.dz * 11 });
    collideCar(car, a, bottom);
    const second = out.changes().find((s) => s.c === 'released' && s.i === first.i);
    assert.ok(second?.c === 'released' && second.revision > m.revision, kind);
    assert.equal(second.fallX, first.fallX);
    assert.equal(second.fallZ, first.fallZ);
    assert.ok(live.apply(decode(b, second)), kind);
    assert.equal(live.apply(decode(b, first)), false);
    settle(a);
    const last = out.changes().find((s) => s.c === 'released' && s.i === first.i);
    assert.ok(last && live.apply(decode(b, last)), kind);
    assert.equal(live.changes().length, 0);
    for (const peer of [b, late]) {
      if (peer === late) assert.ok(join.apply(decode(late, last)));
      const state: PropState | undefined = readPropStates(peer).find((s) => s.c === 'released' && s.i === first.i);
      assert.ok(state);
      assert.deepEqual(encodePropState(state), encodePropState(last));
      const copy = [...peer.released.values()].find((p) => p.model === kind);
      assert.ok(copy);
      const remote = looseShapes(copy);
      looseShapes(prop).forEach(({ centre }, i) => {
        const target = remote[i]?.centre;
        assert.ok(target && Math.hypot(centre.x - target.x, centre.y - target.y, centre.z - target.z) < 0.015, kind);
      });
    }
    pending.delete(kind);
  }
  assert.deepEqual([...pending], []);
});

test('a sliding mailbox can dislodge a barrel while a light marker at the same speed glances off', () => {
  for (const model of ['delineator', 'mailbox'] as const) {
    const world = buildWorld(MALIBU);
    const barrel = world.scenery.beachBarrels.find((p) => world.scenery.beachBarrels.every((b) => b === p || Math.hypot(b.x - p.x, b.z - p.z) > 5));
    assert.ok(barrel);
    const prop: LooseProp = {
      kind: 'loose', model, x: barrel.x - 1.6, z: barrel.z, y: barrel.y,
      yaw: 0, halfLength: 0.2, halfWidth: 0.2, height: 0.9,
    };
    const motion = knockLoose(prop, 12, 0, -1, 0, 12);
    world.looseMotions.set(prop, motion);
    settle(world);
    const released = world.released.get(barrel);
    if (model === 'delineator') {
      assert.equal(released, undefined);
      assert.ok(motion.x < barrel.x - 0.2);
    } else {
      assert.ok(released);
      const slide = world.looseMotions.get(released);
      assert.ok(slide && looseResting(slide) && slide.x > barrel.x + 0.4);
    }
  }
});

test('glancing, fast and reverse hits dislodge each breakaway above its normal speed threshold', () => {
  for (const mode of ['glancing', 'fast', 'reverse']) {
    const world = buildWorld(MALIBU);
    const pending = new Set(Object.keys(RELEASE_MASSES));
    for (const source of fixturesIn(world)) {
      const kind = 'kind' in source ? source.kind : 'street-lamp';
      if (!pending.has(kind)) continue;
      const y = 'kind' in source ? source.y : source.base;
      const at = contact(world, source.x, y, source.z, source);
      if (!at) continue;
      const car = createCar(world.loopTrack);
      const speed = mode === 'fast' ? 42 : breakParameters(source).breakSpeed + 2;
      const lateral = mode === 'glancing' ? speed * 1.5 : 0;
      const yaw = at.yaw + (mode === 'reverse' ? Math.PI : 0);
      const reverseSpeed = -(speed / (at.dx * -at.nx + at.dz * -at.nz));
      const vx = mode === 'reverse' ? Math.sin(yaw) * reverseSpeed : -at.nx * speed + at.nz * lateral;
      const vz = mode === 'reverse' ? Math.cos(yaw) * reverseSpeed : -at.nz * speed - at.nx * lateral;
      const forwardSpeed = vx * Math.sin(yaw) + vz * Math.cos(yaw);
      Object.assign(car, { x: at.x, z: at.z, yaw, vx, vz, forwardSpeed, speed: Math.hypot(vx, vz) });
      if (mode === 'reverse') assert.ok(car.forwardSpeed < 0, kind);
      assert.ok(-car.vx * at.nx - car.vz * at.nz > breakParameters(source).breakSpeed, kind);
      collideCar(car, world, y);
      const released = world.released.get(source);
      assert.ok(released && world.looseMotions.has(released), mode + ' ' + kind);
      pending.delete(kind);
    }
    assert.deepEqual([...pending], [], mode);
  }
});
