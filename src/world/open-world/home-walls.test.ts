import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildingFaces, buildingFrontage } from '../../../sim/world/building-facade.ts';
import { HOME } from '../../../sim/world/home-layout.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { homeViews } from './home-decor.ts';
import { HOME_WALLS, homeStoreys } from './home-walls.ts';
import type { ArchitecturePart } from './town-architecture.ts';
import { facade } from './town-building-facades.ts';
import { createVitrineGlassRegistry } from './town-commercial-shell.ts';

const world = buildWorld(MALIBU), glass = createVitrineGlassRegistry(world);
const homes = [...world.homes].map(([block, plan], index) => {
  const frontage = buildingFrontage(world, block);
  const faces = buildingFaces(frontage).map((side, quarter) => {
    const parts: ArchitecturePart[] = [];
    facade(parts, parts, new Map(), glass, world, block, frontage, side, quarter, 0xffffff, null);
    const sine = Math.sin(side.yaw), cosine = Math.cos(side.yaw);
    const panes = parts.filter(({ kind }) => kind === 'glass' || kind === 'lit').map((part) => ({
      x: part.x, z: part.z, y: part.y, width: part.size[0], height: part.size[1], u: (part.x - frontage.x) * cosine - (part.z - frontage.z) * sine,
    }));
    return { ...side, quarter, panes };
  });
  const c = Math.cos(plan.yaw), s = Math.sin(plan.yaw);
  const views = homeViews(plan.inside, 0).filter(({ wall }) => wall.face === 'left' || wall.face === 'right').map(({ wall, along, y, width, height }) => ({
    x: plan.x + wall.surface * c + along * s, z: plan.z - wall.surface * s + along * c, y, width, height,
  }));
  return { name: `home ${index}`, height: frontage.height, faces, views };
});
const sides = homes.flatMap((home) => home.faces.filter(({ face }) => face === 'side').map((side) => ({ ...home, side })));

test('every side window of a room shows on the outside of the same wall', () => {
  assert.equal(homes.length, 24);
  for (const { name, faces, views } of homes) {
    assert.ok(views.length >= 2, name);
    const panes = faces.flatMap((face) => face.panes);
    for (const view of views) {
      const match = panes.find(({ x, z, y }) => Math.hypot(x - view.x, z - view.z) < HOME.wall * 2 && Math.abs(y - view.y) < 0.01);
      assert.ok(match && Math.abs(match.width - view.width) < 0.01 && Math.abs(match.height - view.height) < 0.01, `${name} window at ${view.x.toFixed(1)}, ${view.z.toFixed(1)}`);
    }
  }
});

test('a side wall has no ground floor glass without a room window behind it', () => {
  for (const { name, side, views } of sides) for (const pane of side.panes.filter(({ y }) => y < HOME.ceiling)) {
    assert.ok(views.some(({ x, z }) => Math.hypot(x - pane.x, z - pane.z) < HOME.wall * 2), `${name} glass at ${pane.u.toFixed(1)}`);
  }
});

test('every home has windows upstairs on all four sides', () => {
  for (const { name, height, faces } of homes) for (const { face, quarter, panes, span } of faces) {
    const storeys = homeStoreys(height);
    for (let floor = 1; floor <= storeys.upper; floor++) {
      const low = storeys.base(floor), row = panes.filter(({ y }) => y > low && y < low + storeys.height);
      assert.ok(row.length >= 2, `${name} side ${quarter} floor ${floor} has ${row.length}`);
      if (face !== 'front') for (const { u, width, y, height: tall } of row) {
        assert.ok(Math.abs(u) + width / 2 + HOME_WALLS.casing.width < span / 2 && y + tall / 2 + HOME_WALLS.casing.head < low + storeys.height, `${name} side ${quarter}`);
      }
    }
  }
});

test('side and rear windows never overlap each other', () => {
  for (const { name, side } of homes.flatMap((home) => home.faces.filter(({ face }) => face !== 'front').map((side) => ({ ...home, side })))) side.panes.forEach((a, i) => side.panes.slice(i + 1).forEach((b) => {
    assert.ok(Math.abs(a.u - b.u) > (a.width + b.width) / 2 + 0.4 || Math.abs(a.y - b.y) > (a.height + b.height) / 2 + 0.3, `${name} ${a.u.toFixed(1)} and ${b.u.toFixed(1)}`);
  }));
});

test('storeys start at the ceiling of the rooms and fill the wall', () => {
  for (const { name, height } of homes) {
    const storeys = homeStoreys(height);
    assert.equal(storeys.base(1), HOME.ceiling);
    assert.ok(Math.abs(storeys.base(storeys.upper) + storeys.height - height) < 1e-9 && storeys.height >= HOME_WALLS.storey, name);
  }
});
