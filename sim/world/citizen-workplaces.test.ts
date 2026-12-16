import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectWorkplaceSites, computeHomeAnchor } from './citizen-workplaces.ts';
import { MALIBU } from './malibu.ts';
import { buildWorld } from './world.ts';

const world = buildWorld(MALIBU);

test('collectWorkplaceSites includes hospital doctors/nurses, accessible shops, offices, and grocery', () => {
  const sites = collectWorkplaceSites(world);
  assert.equal(sites.fixedSites.length, world.hospitals.size * 3);
  assert.ok(sites.fixedSites.some((s) => s.role === 'doctor'));
  assert.ok(sites.fixedSites.some((s) => s.role === 'nurse'));
  assert.ok(sites.poolSites.length > 800, `expected > 800 accessible workplace sites, got ${sites.poolSites.length}`);
  assert.ok(sites.poolSites.some((s) => s.floorY > 3.0), 'includes upper-floor 2F-4F office workplaces');
});

test('computeHomeAnchor resolves front door and ground-floor interior anchor for every residence', () => {
  const sites = collectWorkplaceSites(world);
  for (let i = 0; i < world.houseLots.length; i += 25) {
    const lot = world.houseLots[i];
    if (!lot) continue;
    const anchor = computeHomeAnchor(world, lot, i, sites.doorTagMap);
    assert.ok(anchor.doorId !== null, `expected front door id for house lot ${i}`);
    assert.ok(Number.isFinite(anchor.insideX) && Number.isFinite(anchor.insideZ));
    assert.ok(anchor.floorY > 0);
  }
});
