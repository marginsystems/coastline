import assert from 'node:assert/strict';
import test from 'node:test';
import { BEACH_CAMP } from './beach-camps.ts';
import { supportLoose } from './loose-contact.ts';
import { knockLoose, looseBox, looseResting } from './loose-props.ts';
import { MALIBU } from './malibu.ts';
import { onAnyRoad } from './roads.ts';
import { buildWorld, sandStartAt, sandSurfaceHeight, shoreAt, stepBreakableProps, surfaceAt } from './world.ts';

const DT = 1 / 60;

test('camps fill the whole beach and stay on dry sand', () => {
  const world = buildWorld(MALIBU);
  const { items, towels } = world.scenery.camps;
  const umbrellas = items.filter((item) => item.model === 'beach-umbrella');
  assert.ok(umbrellas.length > 60, `${umbrellas.length} umbrellas`);
  assert.ok(items.filter((item) => item.model === 'beach-net').length >= 4);
  assert.ok(towels.length > 60);
  for (const { x, z } of [...items, ...towels]) {
    assert.ok(z > sandStartAt(world, x) && z < shoreAt(world.map, x) - 6, `${x},${z} is off the dry sand`);
    assert.ok(!onAnyRoad(world.index, x, z, 3), `${x},${z} is on a road`);
  }
});

test('nothing in a camp stands inside another obstacle', () => {
  const world = buildWorld(MALIBU);
  const own = new Set(world.scenery.camps.items.map(({ prop }) => prop));
  const others = world.scenery.obstacles.filter((other) => !(other.kind === 'loose' && own.has(other)) && other.z > 480);
  for (const { prop } of world.scenery.camps.items) {
    const half = Math.hypot(prop.halfWidth, prop.halfLength);
    for (const other of others) {
      const reach = 'radius' in other ? other.radius : 'halfWidth' in other ? Math.min(other.halfWidth, other.halfLength) : 0.2;
      assert.ok(Math.hypot(other.x - prop.x, other.z - prop.z) > reach + Math.min(half, prop.halfLength), `${prop.model} at ${prop.x},${prop.z} is inside ${other.kind}`);
    }
  }
});

test('a car hit sends an umbrella over and it comes to rest on the sand', () => {
  const world = buildWorld(MALIBU);
  const prop = world.scenery.camps.items.find((item) => item.model === 'beach-umbrella')?.prop;
  assert.ok(prop);
  world.looseMotions.set(prop, knockLoose(prop, 9, 0, -1, 0, 9));
  for (let i = 0; i < 900; i++) stepBreakableProps(world, DT);
  const motion = world.looseMotions.get(prop);
  assert.ok(motion && looseResting(motion) && motion.topples);
  supportLoose(world, prop, motion);
  const { centre, bounds } = looseBox(prop, motion);
  assert.ok(bounds.maxY - bounds.minY < BEACH_CAMP.umbrella.height / 2, 'it never fell over');
  assert.ok(Math.abs(bounds.minY - sandSurfaceHeight(world, centre.x, centre.z)) < 0.03, `rests ${bounds.minY}`);
});

test('an item thrown toward the sea lies on the wet sand instead of hovering over it', () => {
  const world = buildWorld(MALIBU);
  const prop = world.scenery.camps.items.find((item) => item.model === 'beach-cooler')?.prop;
  assert.ok(prop);
  const shore = shoreAt(world.map, prop.x);
  let last = Infinity;
  for (let z = shore - 9; z < shore - 0.2; z += 0.25) {
    const motion = knockLoose(prop, 0, 20, 0, -1, 20);
    motion.x = prop.x;
    motion.z = z;
    supportLoose(world, prop, motion);
    const { centre } = looseBox(prop, motion);
    if (surfaceAt(world, centre.x, centre.z) !== 'sand') continue;
    const grade = motion.grade ?? 1;
    assert.ok(Math.abs(grade - sandSurfaceHeight(world, centre.x, centre.z)) < 1e-9);
    assert.ok(last === Infinity || Math.abs(last - grade) < 0.04, `it jumps ${last - grade} at ${z}`);
    last = grade;
  }
  assert.ok(last < -0.2, `the last grade was ${last}`);
});

test('no camp blocks a beach path, and both posts of a net stand in the sand', () => {
  const world = buildWorld(MALIBU);
  for (const { prop } of world.scenery.camps.items) {
    for (const path of world.scenery.access) {
      assert.ok(Math.abs(prop.x - path.x) > path.width / 2 || prop.z < path.from || prop.z > path.to, `${prop.model} stands in the path at ${path.x}`);
    }
    if (prop.model !== 'beach-net') continue;
    for (const side of [-1, 1]) {
      const x = prop.x + side * prop.halfWidth * Math.cos(prop.yaw), z = prop.z - side * prop.halfWidth * Math.sin(prop.yaw);
      const buried = sandSurfaceHeight(world, x, z) - prop.y;
      assert.ok(buried > 0 && buried < 0.06, `post is ${buried} deep`);
    }
  }
});
