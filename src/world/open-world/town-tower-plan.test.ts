import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { towerMotion } from './town-tower-details.ts';
import { bakeGrid, planTownTowers, TOWN_TOWERS } from './town-tower-plan.ts';

const world = buildWorld(MALIBU);
const layout = planTownTowers(world);
const sections = [...layout.sections.values()].flat();

test('every Malibu high-rise has an occupied tier or an active construction site', () => {
  const { podium } = TOWN_TOWERS;
  for (const block of world.blocks) {
    if ((block.kind !== 'tower' && block.kind !== 'office') || block.height <= podium) continue;
    if (layout.sites.has(block)) assert.equal(layout.sections.has(block), false);
    else {
      const occupied = layout.sections.get(block)?.filter((tier) => tier.occupied);
      assert.equal(occupied?.length, 1);
      assert.equal(occupied?.[0]?.base, podium);
    }
  }
  assert.equal(layout.cranes.length, 2);
  assert.equal(layout.lifts.length, 3);
  assert.ok(layout.parts.length <= 3200);
});

test('the packed Cycles atlas has a guarded tile for every tower face', () => {
  const { size, columns } = bakeGrid(sections.length);
  const png = readFileSync(new URL('../../../public/' + TOWN_TOWERS.bake.filename, import.meta.url));
  assert.equal(png.readUInt32BE(16), size);
  assert.equal(png.readUInt32BE(20), size);
  assert.ok(columns ** 2 >= sections.length * 6);
  assert.ok(png.length <= 750000);
});

test('lift and crane motion rests at each end and is continuous across the loop', () => {
  for (const { period, dwell } of [TOWN_TOWERS.lift, TOWN_TOWERS.crane]) {
    assert.equal(towerMotion(0, period, 0, dwell), 0);
    assert.equal(towerMotion(period * dwell / 4, period, 0, dwell), 0);
    assert.equal(towerMotion(period / 2, period, 0, dwell), 1);
    assert.equal(towerMotion(period, period, 0, dwell), 0);
    assert.ok(Math.abs(towerMotion(period / 4, period, 0, dwell) - 0.5) < 1e-10);
  }
});
