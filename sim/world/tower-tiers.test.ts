import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from './malibu.ts';
import { planTowerGeometry, TOWER_GEOMETRY } from './tower-tiers.ts';
import { buildWorld } from './world.ts';

test('planTowerGeometry produces deterministic stepped tiers and construction site solids', () => {
  const world = buildWorld(MALIBU);
  const plan = planTowerGeometry(world);
  assert.equal(plan.sites.size, 2);
  assert.ok(plan.sections.size > 50);
  for (const [block, tiers] of plan.sections) {
    assert.ok(tiers.length >= 1);
    const first = tiers[0];
    assert.ok(first);
    assert.equal(first.base, TOWER_GEOMETRY.podium);
    const solids = plan.upperSolids.get(block);
    assert.ok(solids && solids.length === tiers.length + 1);
    const upperMost = tiers[tiers.length - 1];
    assert.ok(upperMost);
    assert.ok(upperMost.width < block.maxX - block.minX);
  }
  for (const site of plan.sites) {
    assert.equal(plan.sections.has(site), false);
    const solids = plan.upperSolids.get(site);
    assert.ok(solids && solids.length > 10);
  }
});
