import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildingFaces, buildingFrontage, buildingTrimObstacles, isProceduralBuilding, loadingBays, warehouseOpenings } from '../../../sim/world/building-facade.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import type { ArchitecturePart } from './town-architecture.ts';
import { facade } from './town-building-facades.ts';
import { createVitrineGlassRegistry } from './town-commercial-shell.ts';
import { boardFace, factoryWindow, paintedNames, ribPositions, WAREHOUSE_FRONT, WAREHOUSE_SIGN } from './warehouse-front.ts';

const world = buildWorld(MALIBU);
const warehouses = world.blocks.filter((block) => block.kind === 'warehouse' && isProceduralBuilding(block)).map((block) => {
  const frontage = buildingFrontage(world, block), [side] = buildingFaces(frontage);
  assert.ok(side);
  const pieces: ArchitecturePart[] = [], near: ArchitecturePart[] = [];
  facade(pieces, near, new Map(), createVitrineGlassRegistry(world), world, block, frontage, side, 0, 0xffffff, null);
  const sine = Math.sin(side.yaw), cosine = Math.cos(side.yaw);
  const local = (part: ArchitecturePart) => ({
    part, u: (part.x - frontage.x) * cosine - (part.z - frontage.z) * sine,
    outset: (part.x - frontage.x) * sine + (part.z - frontage.z) * cosine - side.depth / 2,
  });
  return { block, frontage, side, parts: [...pieces, ...near].map(local), openings: warehouseOpenings(world, block, 0) ?? [] };
});

test('nothing on a warehouse front hangs across its real doors', () => {
  assert.equal(warehouses.length, 3);
  for (const { parts, openings, block } of warehouses) {
    assert.equal(openings.length, 2);
    for (const door of world.standaloneInteriors.get(block)?.doors ?? []) {
      const opening = openings[door.kind === 'rollup' ? 0 : 1];
      assert.ok(opening);
      for (const { part, u, outset } of parts) {
        const [width, height] = part.size;
        const across = u + width / 2 > opening.lo + 0.02 && u - width / 2 < opening.hi - 0.02;
        const tall = part.y + height / 2 > 0.45 && part.y - height / 2 < door.y + door.height;
        assert.ok(!(across && tall && outset < 1), `${part.kind} at ${u.toFixed(2)}, ${part.y.toFixed(2)} covers ${door.tag}`);
      }
    }
  }
});

test('the solid base strip leaves both warehouse doors free', () => {
  const trims = buildingTrimObstacles(world);
  for (const { block } of warehouses) for (const door of world.standaloneInteriors.get(block)?.doors ?? []) {
    const blocking = trims.filter((trim) => {
      const dx = door.x - trim.x, dz = door.z - trim.z, cosine = Math.cos(trim.yaw), sine = Math.sin(trim.yaw);
      return Math.abs(dx * cosine - dz * sine) < trim.halfWidth && Math.abs(dx * sine + dz * cosine) < trim.halfLength + 0.5 && trim.y + trim.height > 0.45;
    });
    assert.deepEqual(blocking, [], door.tag);
  }
});

test('ribs, windows and lettering fit the wall without touching each other', () => {
  const names = paintedNames(world);
  assert.equal(names.length, warehouses.length);
  assert.equal(new Set(names.map(({ cell }) => cell)).size, WAREHOUSE_SIGN.names.length);
  warehouses.forEach(({ frontage, side, parts }, i) => {
    const { belt, strip, rib, window } = WAREHOUSE_FRONT, name = names[i], opening = factoryWindow(frontage.height);
    assert.ok(name && opening);
    assert.ok(opening.y - opening.height / 2 >= window.floor && opening.y + opening.height / 2 < frontage.height * belt - 0.12);
    assert.ok(name.height > 0.9, `${name.height} tall`);
    for (const { part, u, outset } of parts) {
      const [width, height, depth] = part.size;
      const overName = Math.abs(u) - width / 2 < name.width / 2 && Math.abs(part.y - name.y) < (height + name.height) / 2;
      assert.ok(!overName || outset + depth / 2 <= boardFace() + 1e-6, `${part.kind} at ${u.toFixed(2)} stands in front of the name`);
    }
    assert.ok(name.y - name.height / 2 > frontage.height * strip.at + strip.height / 2 && name.y + name.height / 2 < frontage.height - 0.3);
    for (const u of ribPositions(side.span, frontage.form)) for (const bay of loadingBays(side.span, frontage.form)) {
      assert.ok(Math.abs(u - bay.u) > (rib.width + bay.width + window.frame) / 2, `rib ${u} touches the bay at ${bay.u}`);
    }
  });
});
