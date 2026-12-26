import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { facadeCharacter, TOWER_FACADES } from '../../../sim/world/building-facade.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { PUNCHED_FACADE } from '../skyline.ts';
import { TOWER_BALCONY, towerBalconyFloors } from './tower-balconies.ts';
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

test('tower balconies land on façade floor lines on both elevations', () => {
  let matches = 0;
  for (const [block, tiers] of layout.sections) {
    for (const section of tiers) {
      const { facadeForm, height, base, x, z, width, depth } = section;
      if ((facadeForm !== 0 && facadeForm !== 2) || height < TOWER_BALCONY.minHeight) continue;
      const module = facadeCharacter(block.kind, block.tone) === 'punched' ? PUNCHED_FACADE.module : TOWER_FACADES[facadeForm].module;
      const { storeys, spacing } = towerBalconyFloors(height, module[1]);
      for (let floor = spacing; floor < storeys; floor += spacing) {
        const slabY = base + floor * height / storeys - TOWER_BALCONY.slab / 2;
        const slabs = layout.parts.filter((part) => part.at[1] === slabY && part.size[1] === TOWER_BALCONY.slab);
        assert.ok(slabs.some((part) => part.at[0] === x + width / 2 + TOWER_BALCONY.depth / 2));
        assert.ok(slabs.some((part) => part.at[2] === z + depth / 2 + TOWER_BALCONY.depth / 2));
        matches++;
      }
    }
  }
  assert.ok(matches > 0);
  const guards = layout.parts.filter(part => part.panelRun !== undefined);
  assert.equal(guards.length, matches * 2);
  for (const part of guards) {
    assert.equal(part.size[1], TOWER_BALCONY.rail);
    assert.equal(part.panelRun, Math.max(part.size[0], part.size[2]));
  }
});

test('the packed Cycles atlas has a guarded tile for every tower face', () => {
  const { size, columns } = bakeGrid(sections.length);
  const png = readFileSync(new URL('../../../public/' + TOWN_TOWERS.bake.filename, import.meta.url));
  assert.equal(png.readUInt32BE(16), size);
  assert.equal(png.readUInt32BE(20), size);
  assert.ok(columns ** 2 >= sections.length * 6);
  assert.ok(png.length <= 750000);
});

test('only finished setbacks count as roofs, not the floors of a building site', () => {
  const roofs = layout.parts.filter((part) => part.finish === 'roof'), slab = TOWN_TOWERS.deck.thickness;
  assert.equal(roofs.length, [...layout.sections.values()].reduce((sum, tiers) => sum + tiers.length, 0));
  const floors = layout.parts.filter((part) => part.size[1] === slab && part.tint === TOWN_TOWERS.deck.colour);
  assert.ok(floors.length > 0 && floors.every((part) => part.finish === 'poured'));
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

test('tower cladding belongs to the block across all setbacks, independently of room seeds', () => {
  const finishes = new Set<number>();
  for (const tiers of layout.sections.values()) {
    const first = tiers[0];
    assert.ok(first);
    assert.equal(first.finish, first.seed);
    assert.ok(first.finish >= 0 && first.finish <= 1);
    for (const tier of tiers.slice(1)) {
      assert.equal(tier.finish, first.finish);
      assert.equal(tier.facadeForm, first.facadeForm);
      assert.notEqual(tier.seed, first.seed);
    }
    finishes.add(first.finish);
  }
  assert.ok(finishes.size > 1);
});
