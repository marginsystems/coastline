import assert from 'node:assert/strict';
import test from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { boundsTouch, houseLotAt, onHousePaving } from '../../../sim/world/neighborhoods.ts';
import { obstacleBounds } from '../../../sim/world/street-scenery.ts';
import { obstaclesNear, buildWorld } from '../../../sim/world/world.ts';
import { padBounds, YARD_SHAPES } from '../../../sim/world/yard-life.ts';
import { frontBeds } from './front-beds.ts';
import { cutAway, ringArea } from './polygon-cut.ts';
import { SHRUBS } from './setback-foliage.ts';
import { cornerBorder, frontBorder, tiledBeds, yardBeds, YARD_BORDER, yardBorder } from './yard-borders.ts';
import { yardPatches } from './yard-life.ts';

const world = buildWorld(MALIBU), walled = world.houseLots.filter(({ walls }) => walls.length > 0);

test('planting beds run along the inside of garden walls and leave the furniture free', () => {
  let beds = 0;
  for (const lot of walled) for (const bed of yardBeds(lot)) {
    beds++;
    assert.ok(lot.walls.some((wall) => boundsTouch(bed, wall, 0.01)));
    assert.ok(!lot.walls.some((wall) => boundsTouch(bed, wall, -0.01)));
    assert.ok(Math.abs(Math.min(bed.maxX - bed.minX, bed.maxZ - bed.minZ) - YARD_BORDER.depth) < 1e-6);
  }
  assert.ok(beds > walled.length * 1.5, `${beds} beds in ${walled.length} gardens`);
  for (const { kind, x, z, yaw } of world.scenery.yards) {
    const lot = houseLotAt(world.houseLots, x, z), [width, length] = YARD_SHAPES[kind].plot;
    const plot = padBounds({ x, z, yaw: Math.round(yaw / (Math.PI / 2)) * Math.PI / 2, width, length });
    if (lot) for (const bed of yardBeds(lot)) assert.ok(!boundsTouch(bed, plot, -0.01), `${kind} at ${x}, ${z}`);
  }
});

test('beds of neighbouring gardens are cut so no strip of soil is laid twice', () => {
  const area = (spots: readonly (readonly [number, number])[]): number => Math.abs(spots.reduce((sum, [x, z], i) => {
    const [nextX, nextZ] = spots[(i + 1) % spots.length] ?? [x, z];
    return sum + nextX * z - x * nextZ;
  }, 0)) / 2;
  const laid = tiledBeds(world.houseLots, []).reduce((sum, bed) => sum + area(bed), 0);
  const whole = [...walled.flatMap(yardBeds), ...world.houseLots.flatMap(frontBeds).map(({ bounds }) => bounds)], full = whole.reduce((sum, { minX, maxX, minZ, maxZ }) => sum + (maxX - minX) * (maxZ - minZ), 0);
  let shared = 0;
  for (const [i, a] of whole.entries()) for (const b of whole.slice(i + 1)) {
    if (boundsTouch(a, b, 0)) shared += (Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX)) * (Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ));
  }
  assert.ok(shared > 1);
  assert.ok(laid <= full - shared + 0.5 && laid > full - shared - 5, `${laid} laid, ${full} drawn, ${shared} shared`);
});

test('beds make way for the gravel under turned furniture', () => {
  const patches = world.scenery.yards.flatMap((piece) => yardPatches(piece).map(({ corners }) => corners));
  const cut = tiledBeds(world.houseLots, patches), overlaps = cut.flatMap((bed) => patches.flatMap((patch) => {
    const left = cutAway(bed, patch).reduce((sum, ring) => sum + Math.abs(ringArea(ring)), 0);
    return Math.abs(ringArea(bed)) - left > 0.002 ? [Math.abs(ringArea(bed)) - left] : [];
  }));
  assert.deepEqual(overlaps, []);
});

test('shrubs fill the beds without growing through anything, the same way every time', () => {
  let planted = 0;
  for (const lot of walled.filter((_, i) => i % 9 === 0)) {
    const crowns = yardBorder(world, lot);
    planted += crowns.length;
    for (const { matrix } of crowns) {
      const x = matrix.elements[12], z = matrix.elements[14], spot = { minX: x, maxX: x, minZ: z, maxZ: z };
      assert.ok(!onHousePaving(world.houseLots, x, z));
      for (const i of obstaclesNear(world, x, z, 1)) {
        const item = world.scenery.obstacles[i];
        if (item) assert.ok(!boundsTouch(spot, obstacleBounds(item), 0.1), `${item.kind} at ${x}, ${z}`);
      }
    }
    assert.deepEqual(yardBorder(world, lot).map(({ matrix }) => matrix.elements), crowns.map(({ matrix }) => matrix.elements));
  }
  assert.ok(planted > walled.length / 9 * 12, `${planted}`);
});

test('front beds are planted at nearly every house, inside the bed and below its sill', () => {
  let bare = 0;
  for (const lot of world.houseLots) {
    const beds = frontBeds(lot), crowns = frontBorder(world, lot);
    if (crowns.length < 3) bare++;
    for (const { matrix } of crowns) {
      const x = matrix.elements[12], z = matrix.elements[14], bed = beds.find(({ bounds }) => boundsTouch({ minX: x, maxX: x, minZ: z, maxZ: z }, bounds, 0));
      assert.ok(bed && matrix.elements[5] <= bed.sill);
      assert.ok(!onHousePaving(world.houseLots, x, z));
    }
  }
  assert.ok(bare < world.houseLots.length * 0.02, `${bare} bare fronts`);
});

test('the shrub budget covers every garden in reach of any house', () => {
  const crowns = world.houseLots.flatMap((lot) => [...yardBorder(world, lot), ...frontBorder(world, lot), ...cornerBorder(world, lot)]).map(({ matrix }) => [matrix.elements[12], matrix.elements[14]] as const);
  const most = Math.max(...world.houseLots.map((lot) => crowns.filter(([x, z]) => Math.hypot(x - lot.x, z - lot.z) <= SHRUBS.end + SHRUBS.step).length));
  assert.ok(most <= SHRUBS.budget, `${most}`);
});
