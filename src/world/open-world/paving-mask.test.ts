import assert from 'node:assert/strict';
import test from 'node:test';
import { cityLotPaved } from '../../../sim/world/city-lots.ts';
import { groceryLawnCut, groceryPaved } from '../../../sim/world/grocery.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { maskPaving, PAVING_MASK, pavedShare } from './paving-mask.ts';

const world = buildWorld(MALIBU), mask = maskPaving(world);
const inside = 0.8, outside = 1.3;

test('no grass blade can stand on lot or store paving', () => {
  let checked = 0;
  for (const lot of world.cityLots) for (const { rect } of lot.paved) {
    for (let x = rect.minX + inside; x < rect.maxX - inside; x += 2.3) for (let z = rect.minZ + inside; z < rect.maxZ - inside; z += 2.3) {
      if (lot.beds.some((bed) => x > bed.minX - inside && x < bed.maxX + inside && z > bed.minZ - inside && z < bed.maxZ + inside)) continue;
      checked++;
      assert.ok(pavedShare(mask, x, z) >= PAVING_MASK.cut[1], `${x},${z}`);
    }
  }
  assert.ok(checked > 1000, `${checked} spots`);
});

test('the store lot, its entrance apron, driveways and delivery pad are all covered', () => {
  const { grocery } = world;
  assert.ok(grocery && grocery.drives.length > 0);
  const { site } = grocery, corners = [-inside, inside];
  let paved = 0, drives = 0;
  for (let x = site.minX - 5; x < site.maxX + 5; x += 0.7) for (let z = site.minZ - 5; z < site.maxZ + 5; z += 0.7) {
    if (!corners.every((dx) => corners.every((dz) => groceryLawnCut(grocery, x + dx, z + dz)))) continue;
    paved++;
    if (grocery.drives.some(({ surface }) => x > surface.minX && x < surface.maxX && z > surface.minZ && z < surface.maxZ)) drives++;
    assert.ok(pavedShare(mask, x, z) >= PAVING_MASK.cut[1], `${x},${z}`);
  }
  const { apron } = grocery.store;
  assert.ok(groceryPaved(grocery, (apron.minX + apron.maxX) / 2, (apron.minZ + apron.maxZ) / 2));
  assert.ok(paved > 1000 && drives > 0, `${paved} spots, ${drives} on driveways`);
});

test('lawn just beyond the kerb keeps its grass', () => {
  let lawn = 0;
  for (const { bounds } of world.cityLots) for (let x = bounds.minX; x < bounds.maxX; x += 1.7) for (let z = bounds.minZ; z < bounds.maxZ; z += 1.7) {
    if (cityLotPaved(world.cityLots, x, z, outside) || (world.grocery && groceryLawnCut(world.grocery, x, z, outside))) continue;
    lawn++;
    assert.ok(pavedShare(mask, x, z) <= PAVING_MASK.cut[0], `${x},${z}`);
  }
  assert.ok(lawn > 1000);
  assert.equal(pavedShare(mask, 5000, 5000), 0);
});

test('the mask ends in an empty border so nothing beyond it reads as paved', () => {
  for (let i = 0; i < mask.columns; i++) assert.equal((mask.share[i] ?? 0) + (mask.share[(mask.rows - 1) * mask.columns + i] ?? 0), 0);
  for (let j = 0; j < mask.rows; j++) assert.equal((mask.share[j * mask.columns] ?? 0) + (mask.share[(j + 1) * mask.columns - 1] ?? 0), 0);
});
