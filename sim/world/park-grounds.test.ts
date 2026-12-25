import assert from 'node:assert/strict';
import test from 'node:test';
import { cityLotPaved } from './city-lots.ts';
import { insideRect } from './grocery.ts';
import { MALIBU } from './malibu.ts';
import { boundsTouch } from './neighborhoods.ts';
import { onParkGround, PARK_GROUNDS, planParkGrounds } from './park-grounds.ts';
import { onParkPath, PARK_PATH } from './park-paths.ts';
import { onAnyRoad } from './roads.ts';
import { obstacleBounds } from './street-scenery.ts';
import { inPark, inRampApproach } from './town-planting.ts';
import { buildWorld, groundHeight } from './world.ts';
import { YARD_SHAPES, yardSolids } from './yard-life.ts';

const world = buildWorld(MALIBU), { parkGrounds: grounds } = world, { benches, lamps } = world.scenery.parkSeating;

function corners({ kind, x, z, yaw }: (typeof grounds)[number]): { x: number; z: number }[] {
  const [width, length] = YARD_SHAPES[kind].plot, sin = Math.sin(yaw), cos = Math.cos(yaw);
  return [-0.5, 0, 0.5].flatMap((u) => [-0.5, 0, 0.5].map((w) => ({ x: x + u * width * cos + w * length * sin, z: z - u * width * sin + w * length * cos })));
}

const clearSpot = ({ x, z }: { readonly x: number; readonly z: number }, at: string): void => {
  assert.ok(inPark(world, x, z) && groundHeight(world, x, z) < 0.01, at);
  assert.ok(!inRampApproach(world, x, z) && !cityLotPaved(world.cityLots, x, z) && onAnyRoad(world.index, x, z, 3) === null, at);
  assert.ok(!(world.grocery && insideRect(world.grocery.site, x, z, 0.5)), at);
  for (const [px, pz] of world.map.parks) assert.ok(Math.hypot(x - px, z - pz) > PARK_GROUNDS.quiet, at);
};

test('each park has one playground, picnic tables, benches and path lights', () => {
  for (const [px, pz] of world.map.parks) {
    const here = ({ x, z }: { readonly x: number; readonly z: number }): boolean => Math.abs(x - px) < 90 && Math.abs(z - pz) < 90;
    assert.equal(grounds.filter((piece) => piece.kind === 'playground' && here(piece)).length, 1);
    assert.ok(grounds.filter((piece) => piece.kind === 'picnic' && here(piece)).length >= 4);
    assert.ok(benches.filter(here).length >= 7, `${benches.filter(here).length}`);
    assert.ok(lamps.filter(here).length >= 5, `${lamps.filter(here).length}`);
  }
});

test('park furniture stands on open level lawn, away from the path, the shop, the ramp and the middle', () => {
  for (const piece of grounds) for (const spot of corners(piece)) {
    const at = `${piece.kind} ${spot.x.toFixed(1)}, ${spot.z.toFixed(1)}`;
    clearSpot(spot, at);
    assert.ok(!onParkPath(world.trails, spot.x, spot.z, 0.3), at);
  }
  for (const prop of [...benches, ...lamps]) {
    const at = `${prop.model} ${prop.x.toFixed(1)}, ${prop.z.toFixed(1)}`;
    clearSpot(prop, at);
    assert.ok(!onParkPath(world.trails, prop.x, prop.z, prop.halfLength), at);
    assert.ok(!onParkGround(grounds, prop.x, prop.z), at);
  }
});

test('nothing else in the world stands where the park furniture is', () => {
  const own = new Set(grounds.flatMap(yardSolids).map(({ x, z }) => `${x},${z}`)), seating = new Set<unknown>([...benches, ...lamps]);
  const mine = world.scenery.obstacles.filter((obstacle) => seating.has(obstacle) || own.has(`${obstacle.x},${obstacle.z}`));
  assert.equal(mine.length, own.size + seating.size);
  const taken = new Set(mine), others = world.scenery.obstacles.filter((obstacle) => !taken.has(obstacle) && inPark(world, obstacle.x, obstacle.z, -5));
  for (const obstacle of others) {
    assert.ok(!onParkGround(grounds, obstacle.x, obstacle.z, 0.3), `${obstacle.kind} ${obstacle.x}, ${obstacle.z}`);
    for (const solid of mine) assert.ok(!boundsTouch(obstacleBounds(solid), obstacleBounds(obstacle), 0), `${obstacle.kind} ${obstacle.x}, ${obstacle.z}`);
  }
});

test('path benches face the path', () => {
  for (const { x, z, yaw } of benches) {
    if (!onParkPath(world.trails, x, z, 2)) continue;
    const reach = PARK_PATH.halfWidth + PARK_PATH.shoulder;
    assert.ok(onParkPath(world.trails, x + Math.sin(yaw) * reach, z + Math.cos(yaw) * reach), `${x}, ${z}`);
  }
});

test('the park layout only belongs to parks with a path', () => {
  assert.deepEqual(planParkGrounds(MALIBU, []), []);
  assert.ok(onParkGround(grounds, grounds[0]?.x ?? 0, grounds[0]?.z ?? 0));
  assert.ok(!onParkGround(grounds, 0, 0, 1));
});
