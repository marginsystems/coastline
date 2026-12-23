import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildingFaces, buildingFrontage, isProceduralBuilding } from '../../../sim/world/building-facade.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { planShopStreet } from '../../../sim/world/shopfronts.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import type { ArchitecturePart } from './town-architecture.ts';
import { facade } from './town-building-facades.ts';
import { createVitrineGlassRegistry } from './town-commercial-shell.ts';

const world = buildWorld(MALIBU), shops = planShopStreet(world), glass = createVitrineGlassRegistry(world);
const plainWalls = world.blocks.filter((block) => (block.kind === 'shop' || block.kind === 'warehouse') && isProceduralBuilding(block)).flatMap((block) => {
  const frontage = buildingFrontage(world, block);
  return buildingFaces(frontage).flatMap((side, quarter) => {
    if (side.face === 'front' || shops.faces.get(block)?.get(quarter)) return [];
    const parts: ArchitecturePart[] = [];
    facade(parts, parts, new Map(), glass, world, block, frontage, side, quarter, 0xffffff, null);
    const sine = Math.sin(side.yaw), cosine = Math.cos(side.yaw);
    const placed = parts.map((part) => ({ part, u: (part.x - frontage.x) * cosine - (part.z - frontage.z) * sine }));
    return [{ name: `${block.kind} ${frontage.x.toFixed(0)}, ${frontage.z.toFixed(0)} ${side.face}`, span: side.span, height: frontage.height, placed }];
  });
});
const isWindow = ({ part }: { readonly part: ArchitecturePart }): boolean => part.kind === 'glass' || (part.kind === 'lit' && part.size[0] > 0.5);

test('no stretch of a shop or warehouse wall runs on without a window', () => {
  assert.ok(plainWalls.length > 50);
  for (const { name, span, placed } of plainWalls) {
    const edges = [-span / 2, ...placed.filter(isWindow).map(({ u }) => u), span / 2].sort((a, b) => a - b);
    const longest = Math.max(...edges.slice(1).map((edge, i) => edge - (edges[i] ?? edge)));
    assert.ok(longest < 24, `${name} has ${longest.toFixed(1)} m of blank wall in ${span.toFixed(0)}`);
  }
});

test('windows stay on the wall and clear of murals', () => {
  for (const { name, span, height, placed } of plainWalls) {
    const murals = placed.filter(({ part }) => part.kind === 'mural');
    for (const { part, u } of placed.filter(isWindow)) {
      const [width, tall] = part.size;
      assert.ok(Math.abs(u) + width / 2 < span / 2 && part.y + tall / 2 < height && part.y - tall / 2 > 0, `${name} window at ${u.toFixed(1)}`);
      for (const mural of murals) {
        const apart = Math.abs(u - mural.u) >= (width + mural.part.size[0]) / 2 || Math.abs(part.y - mural.part.y) >= (tall + mural.part.size[1]) / 2;
        assert.ok(apart, `${name} window covers the mural at ${mural.u.toFixed(1)}`);
      }
    }
  }
});

test('shop walls keep their murals next to the windows', () => {
  const painted = plainWalls.filter(({ name, placed }) => name.startsWith('shop') && placed.some(({ part }) => part.kind === 'mural'));
  assert.ok(painted.length >= 30, `${painted.length} shop walls have a mural`);
  assert.ok(painted.every(({ placed }) => placed.some(isWindow)));
});
