import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createCar, type CarState } from '../car.ts';
import { DT } from '../clock.ts';
import { createRapierPhysics } from '../physics.ts';
import { POLE_BREAK, PROP_RESPONSE, type PoleKind } from './breakables.ts';
import { collideCar } from './drive.ts';
import { looseMass, looseBox, looseShapes, looseResting, LOOSE_PROPS, type Knockable } from './loose-props.ts';
import { horizontalFootprint } from './oriented-box.ts';
import { PLANTING } from './town-planting.ts';
import { MALIBU } from './malibu.ts';
import type { Push } from './push-geometry.ts';
import type { StreetObstacle } from './street-scenery.ts';
import { VEHICLES } from './vehicle-contact.ts';
import { buildWorld, pushOutOfBlocks, stepBreakableProps, type World } from './world.ts';

const BODY = VEHICLES.coupe;
const REACH = Math.hypot(BODY.halfWidth, BODY.halfLength);
const HEADINGS = [0, Math.PI / 2, Math.PI, -Math.PI / 2];

interface Approach { readonly x: number; readonly z: number; readonly yaw: number }

function approach(world: World, x: number, z: number, bottom: number, tag: (push: Push) => boolean): Approach | null {
  for (const yaw of HEADINGS) {
    for (const gap of [2, 2.3, 2.6]) {
      const ax = x - Math.sin(yaw) * gap, az = z - Math.cos(yaw) * gap;
      const push = pushOutOfBlocks(world, ax, az, REACH, bottom, BODY.height, { ...BODY, yaw });
      if (push && tag(push)) return { x: ax, z: az, yaw };
    }
  }
  return null;
}

function clearApproach(world: World, obstacle: StreetObstacle, roomBeyond = 0): Approach | null {
  for (let turn = 0; turn < 16; turn++) {
    const yaw = turn * Math.PI / 8;
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    const ahead = (step: number): boolean => !pushOutOfBlocks(world, obstacle.x + dx * step, obstacle.z + dz * step, 0.5, obstacle.y, 1, undefined, obstacle);
    if (roomBeyond > 0 && ![0.5, 1, 1.5, 2].filter((step) => step <= roomBeyond).every(ahead)) continue;
    for (let gap = 1.8; gap <= 3.2; gap += 0.1) {
      const ax = obstacle.x - dx * gap, az = obstacle.z - dz * gap;
      const body = { ...BODY, yaw };
      if (pushOutOfBlocks(world, ax, az, REACH, obstacle.y, BODY.height, body, obstacle) || pushOutOfBlocks(world, ax - dx * 2, az - dz * 2, REACH, obstacle.y, BODY.height, body, obstacle)) continue;
      const hit = pushOutOfBlocks(world, ax, az, REACH, obstacle.y, BODY.height, body);
      if (hit && hit.nx * dx + hit.nz * dz < -0.92) return { x: ax, z: az, yaw };
    }
  }
  return null;
}

function ram(world: World, from: Approach, speed: number, bottom: number, reverse = false, lateral = 0): CarState {
  const car = createCar(world.loopTrack);
  const yaw = from.yaw + (reverse ? Math.PI : 0), forwardSpeed = reverse ? -speed : speed;
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  const vx = dx * forwardSpeed + dz * lateral, vz = dz * forwardSpeed - dx * lateral;
  Object.assign(car, { x: from.x, z: from.z, yaw, vx, vz, forwardSpeed, speed: Math.hypot(vx, vz) });
  if (reverse) {
    assert.ok(car.vx * Math.sin(car.yaw) + car.vz * Math.cos(car.yaw) < 0);
    assert.ok(forward(car, from) > 0);
  }
  collideCar(car, world, bottom);
  return car;
}

const forward = (car: CarState, from: Approach): number => car.vx * Math.sin(from.yaw) + car.vz * Math.cos(from.yaw);

interface PoleCase {
  readonly name: string;
  readonly kind: PoleKind;
  readonly find: (world: World) => { readonly x: number; readonly z: number; readonly bottom: number; readonly tag: (push: Push) => boolean; readonly broken: () => boolean } | null;
}

const lampOn = (roadKind: string): PoleCase['find'] => (world) => {
  for (const row of world.lampRows) {
    if (row.road.kind !== roadKind) continue;
    for (const lamp of row.lamps) {
      const tag = (push: Push): boolean => push.lamp === lamp;
      if (approach(world, lamp.x, lamp.z, 0, tag)) return { x: lamp.x, z: lamp.z, bottom: 0, tag, broken: () => world.lampFalls.has(lamp) };
    }
  }
  return null;
};

const POLES: readonly PoleCase[] = [
  { name: 'street lamp', kind: 'street-lamp', find: lampOn('street') },
  { name: 'highway lamp', kind: 'street-lamp', find: lampOn('highway') },
  { name: 'canyon lamp', kind: 'street-lamp', find: lampOn('canyon') },
  {
    name: 'signal mast', kind: 'signal-mast', find: (world) => {
      for (const masts of world.scenery.signalMasts.values()) for (const mast of masts) {
        const tag = (push: Push): boolean => push.mast === mast;
        if (approach(world, mast.x, mast.z, 0, tag)) return { x: mast.x, z: mast.z, bottom: 0, tag, broken: () => world.signalFalls.has(mast) };
      }
      return null;
    },
  },
  {
    name: 'beach sign', kind: 'beach-sign', find: (world) => {
      for (const sign of world.scenery.beachSigns) {
        const tag = (push: Push): boolean => push.sign === sign;
        if (approach(world, sign.x, sign.z, 0, tag)) return { x: sign.x, z: sign.z, bottom: 0, tag, broken: () => world.signFalls.has(sign) };
      }
      return null;
    },
  },
];

for (const pole of POLES) {
  test(`a ${pole.name} holds below its break speed, then breaks, slows the car and stays down`, () => {
    const world = buildWorld(MALIBU);
    const target = pole.find(world);
    assert.ok(target, `no reachable ${pole.name}`);
    const from = approach(world, target.x, target.z, target.bottom, target.tag);
    assert.ok(from);
    const rule = POLE_BREAK[pole.kind];
    const slow = ram(world, from, rule.breakSpeed - 0.5, target.bottom);
    assert.equal(target.broken(), false);
    assert.ok(forward(slow, from) <= 0);
    const speed = rule.breakSpeed + 2;
    const fast = ram(world, from, speed, target.bottom);
    assert.ok(target.broken());
    assert.ok(forward(fast, from) > 0 && forward(fast, from) < speed);
    for (let t = 0; t < 30; t += 0.5) stepBreakableProps(world, 0.5);
    assert.ok(target.broken());
    assert.equal(approach(world, target.x, target.z, target.bottom, target.tag), null);
  });
}

const KNOCKABLE_MODELS = Object.keys(LOOSE_PROPS.masses);

function knockables(world: World): Knockable[] {
  return world.scenery.obstacles.flatMap((obstacle): Knockable[] => obstacle.kind === 'loose' || obstacle.kind === 'bin' ? [obstacle] : []);
}

function isolate(world: World, prop: Knockable): World {
  const keep = (i: number): boolean => {
    const other = world.scenery.obstacles[i];
    return other === prop || (other?.kind !== 'loose' && other?.kind !== 'bin');
  };
  return { ...world, obstacleCells: new Map(Array.from(world.obstacleCells, ([key, entries]) => [key, entries.filter(keep)])) };
}

const modelOf = (prop: Knockable): string => prop.kind === 'bin' ? 'service-bin' : prop.model;

function strikeAgain(world: World, prop: Knockable): boolean {
  const motion = world.looseMotions.get(prop);
  if (!motion || !looseResting(motion)) return false;
  for (const part of looseShapes(prop, motion)) {
    const { x, z } = part.centre;
    for (let turn = 0; turn < 16; turn++) {
      const yaw = turn * Math.PI / 8;
      const dx = Math.sin(yaw), dz = Math.cos(yaw);
      const bottom = motion.grade ?? prop.y;
      for (let distance = REACH + Math.hypot(part.halfX, part.halfZ, part.halfY); distance > 0; distance -= 0.12) {
        const pose = { x: x - dx * distance, z: z - dz * distance, yaw };
        const hit = pushOutOfBlocks(world, pose.x, pose.z, REACH, bottom, BODY.height, { ...BODY, yaw });
        if (hit?.loose !== prop || hit.nx * dx + hit.nz * dz > -0.55) continue;
        ram(world, pose, 8, bottom);
        return (world.looseMotions.get(prop)?.revision ?? 0) > motion.revision;
      }
    }
  }
  return false;
}

test('every loose part and service cart pad starts clear of walls and neighboring objects', () => {
  const world = buildWorld(MALIBU);
  const props = knockables(world);
  assert.equal(props.filter(p => p.kind === 'bin').length, world.scenery.planting.bins.length);
  for (const prop of props) {
    const where = modelOf(prop) + ' at ' + [prop.x, prop.z].join(', ');
    for (const part of looseShapes(prop)) {
      const foot = horizontalFootprint(part);
      const radius = Math.hypot(foot.halfWidth, foot.halfLength);
      const hit = pushOutOfBlocks(world, foot.x, foot.z, radius, part.bounds.minY,
        part.bounds.maxY - part.bounds.minY, foot, prop);
      assert.equal(hit, null, where);
    }
    if (prop.kind !== 'bin') continue;
    const [width, height, depth] = PLANTING.refusePad;
    const pad = { yaw: prop.yaw, halfWidth: width / 2, halfLength: depth / 2 };
    const hit = pushOutOfBlocks(world, prop.x, prop.z, Math.hypot(width, depth) / 2, prop.y - height,
      prop.height + height, pad, prop);
    assert.equal(hit, null, 'service pad for ' + where);
  }
});

test('every loose prop model is placed, stops a crawling car, and is knocked clear by a faster one', () => {
  const world = buildWorld(MALIBU);
  for (const model of KNOCKABLE_MODELS) {
    world.looseMotions.clear();
    const props = knockables(world).filter((prop) => modelOf(prop) === model);
    assert.ok(props.length > 0, `no ${model} placed`);
    let checked = false;
    for (const prop of props) {
      const isolated = isolate(world, prop);
      const roomy = clearApproach(isolated, prop, 2);
      const from = roomy ?? clearApproach(isolated, prop);
      if (!from) continue;
      const crawl = ram(isolated, from, LOOSE_PROPS.knockSpeed * 0.7, prop.y);
      assert.ok(crawl.wallContact && forward(crawl, from) < LOOSE_PROPS.knockSpeed * 0.7, `${model} should block a crawl`);
      assert.equal(world.looseMotions.has(prop), false, `${model} must not be knocked by a crawl`);
      for (const [speed, reverse, lateral] of [[4, false, 0], [42, false, 0], [8, true, 0], [4, false, 6]] as const) {
        world.looseMotions.clear();
        ram(isolated, from, speed, prop.y, reverse, lateral);
        const hit = world.looseMotions.get(prop);
        assert.ok(hit && hit.revision === 1, JSON.stringify({ model, speed, reverse, lateral }));
        assert.ok(hit.vx * Math.sin(from.yaw) + hit.vz * Math.cos(from.yaw) > 0, model);
      }
      world.looseMotions.clear();
      const speed = 9;
      const car = ram(isolated, from, speed, prop.y);
      const motion = world.looseMotions.get(prop);
      assert.ok(motion, `${model} should be knocked`);
      assert.equal(motion.revision, 1, model + ' should receive a single impulse');
      const share = looseMass(prop) / (LOOSE_PROPS.carMass + looseMass(prop));
      const retained = 1 - share * (1 + LOOSE_PROPS.restitution);
      assert.ok(forward(car, from) >= speed * Math.min(0.85, retained - 0.001), `${model} respects its mass`);
      if (share > 0.12) assert.ok(forward(car, from) < speed * 0.88, `${model} must absorb momentum`);
      for (let i = 0; i < 600; i++) stepBreakableProps(isolated, DT);
      const settled = world.looseMotions.get(prop);
      assert.ok(settled && looseResting(settled), `${model} must come to rest`);
      const moved = Math.hypot(settled.x - prop.x, settled.z - prop.z);
      assert.ok(moved > (roomy ? 0.3 : 0.05) && moved <= LOOSE_PROPS.reach + 1e-6, `${model} moved ${moved}`);
      assert.ok(settled.vx * Math.sin(from.yaw) + settled.vz * Math.cos(from.yaw) >= 0);
      const box = looseBox(prop, settled);
      assert.ok(pushOutOfBlocks(isolated, box.centre.x, box.centre.z, 0.35, box.bounds.minY, 1.78), `${model} stays solid on foot where it lands`);
      assert.ok(strikeAgain(isolated, prop), model + ' repeat');
      checked = true;
      break;
    }
    assert.ok(checked, `no ${model} with a clear approach`);
  }
});

test('permanent fixtures and trees stay solid at speed', () => {
  const world = buildWorld(MALIBU);
  for (const kind of ['fixture', 'tree'] as const) {
    const solid = world.scenery.obstacles.find((obstacle) => obstacle.kind === kind && clearApproach(world, obstacle));
    assert.ok(solid, `no reachable ${kind}`);
    const from = clearApproach(world, solid);
    assert.ok(from);
    const car = ram(world, from, 14, solid.y);
    assert.ok(forward(car, from) <= 0, `${kind} should stop the car`);
  }
});

test('every placed street obstacle has a declared response and a Rapier collider for players on foot', async () => {
  await RAPIER.init();
  const world = buildWorld(MALIBU);
  const physics = createRapierPhysics(RAPIER, world);
  try {
    const kinds = new Set<StreetObstacle['kind']>();
    for (const obstacle of world.scenery.obstacles) {
      kinds.add(obstacle.kind);
      assert.ok(obstacle.kind in PROP_RESPONSE);
      if (obstacle.kind === 'building-trim' || obstacle.kind === 'beach-sign' || obstacle.kind === 'signal-mast') continue;
      if (obstacle.kind === 'loose' && obstacle.parts) {
        assert.ok(obstacle.parts.length);
        for (const shape of looseShapes(obstacle)) {
          const hit = physics.ray(shape.centre, { x: 0, y: 1, z: 0 }, 0.002);
          assert.equal(hit?.t, 0, obstacle.model + ' missing part at ' + JSON.stringify(shape.centre));
        }
        continue;
      }
      const y = obstacle.y + obstacle.height / 2;
      const down = physics.ray({ x: obstacle.x, y: y + 3, z: obstacle.z }, { x: 0, y: -1, z: 0 }, 3.2);
      assert.ok(down && down.t < 3.05, `${obstacle.kind} ${'model' in obstacle ? obstacle.model : ''} at ${obstacle.x.toFixed(1)},${obstacle.z.toFixed(1)} has no collider`);
    }
    for (const kind of ['loose', 'fixture', 'bin', 'hydrant'] as const) assert.ok(kinds.has(kind), `no ${kind} placed`);
  } finally {
    physics.dispose();
  }
});

test('knocked props settle identically across two runs', () => {
  const run = (): string => {
    const world = buildWorld(MALIBU);
    const trace: number[] = [];
    for (const prop of knockables(world)) {
      const from = clearApproach(world, prop);
      if (from) ram(world, from, 11, prop.y);
    }
    for (let i = 0; i < 480; i++) stepBreakableProps(world, DT);
    for (const motion of world.looseMotions.values()) trace.push(motion.x, motion.z, motion.yaw, motion.elapsed);
    return trace.join(',');
  };
  const first = run();
  assert.ok(first.length > 0);
  assert.equal(first, run());
});

test('a knocked prop takes its Rapier collider with it', async () => {
  await RAPIER.init();
  const world = buildWorld(MALIBU);
  const physics = createRapierPhysics(RAPIER, world);
  try {
    const prop = knockables(world).find((candidate) => clearApproach(isolate(world, candidate), candidate, 2));
    assert.ok(prop);
    const from = clearApproach(isolate(world, prop), prop, 2);
    assert.ok(from);
    const top = prop.y + prop.height + 2;
    const down = { x: 0, y: -1, z: 0 };
    const original = looseShapes(prop);
    for (const { centre } of original) assert.equal(physics.ray(centre, down, 0.002)?.t, 0);
    ram(isolate(world, prop), from, 11, prop.y);
    for (let i = 0; i < 600; i++) stepBreakableProps(world, DT);
    physics.syncStorefronts();
    const motion = world.looseMotions.get(prop);
    assert.ok(motion);
    const box = looseBox(prop, motion);
    assert.ok(Math.hypot(box.centre.x - prop.x, box.centre.z - prop.z) > 1);
    const moved = looseShapes(prop, motion);
    for (const { centre } of moved) assert.equal(physics.ray(centre, down, 0.002)?.t, 0);
    const highest = moved.reduce((a, b) => a.bounds.maxY >= b.bounds.maxY ? a : b);
    const hit = physics.ray({ ...highest.centre, y: top }, down, top - prop.y + 0.2);
    assert.ok(hit && Math.abs(top - hit.t - highest.bounds.maxY) < 0.05);
    for (const { centre } of original) assert.equal(physics.ray({ ...centre, y: top }, down, top - prop.y - 0.05), null);
  } finally {
    physics.dispose();
  }
});
