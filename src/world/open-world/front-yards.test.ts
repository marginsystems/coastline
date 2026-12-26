import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { asphaltEdge, FRONT_YARD, openStretches, planFrontYard, type YardBox } from './front-yards.ts';

const world = buildWorld(MALIBU), lots = world.scenery.beachLots, yards = lots.map((lot, index) => planFrontYard(world, lot, index));
const paving = ({ slabs }: { readonly slabs: readonly YardBox[] }): YardBox[] => slabs.filter(({ size }) => size[1] === FRONT_YARD.paving.height);

test('a stretch keeps only what the drive, porch and path leave open', () => {
  assert.deepEqual(openStretches({ from: 0, to: 10 }, [{ from: 6, to: 7 }, { from: -1, to: 2 }]), [{ from: 2, to: 6 }, { from: 7, to: 10 }]);
  assert.deepEqual(openStretches({ from: 0, to: 4 }, [{ from: -1, to: 5 }]), []);
});

test('every drive runs from the house to the drawn asphalt', () => {
  assert.equal(yards.length, 24);
  yards.forEach((yard, index) => {
    const lot = lots[index], slabs = paving(yard);
    assert.ok(lot && slabs.length > 3);
    const wide = slabs.filter(({ size }) => size[0] > 3), lane = wide[0];
    assert.ok(lane);
    const near = Math.min(...wide.map(({ z, size }) => z - size[2] / 2)), edge = asphaltEdge(world, lane.x, lot.block.minZ);
    assert.ok(near < edge && near > edge - 0.25, `drive ${index} ends ${(near - edge).toFixed(2)} m from the road`);
    assert.ok(lot.block.minZ - edge > 5);
  });
});

test('beds stay on the lot, off the asphalt and clear of the paving, the porch wall and each other', () => {
  yards.forEach((yard, index) => {
    const lot = lots[index];
    assert.ok(lot && yard.mulch.length >= 2, `lot ${index} has ${yard.mulch.length} beds`);
    for (const bed of yard.mulch) {
      const reach = bed.size[0] / 2 * Math.cos(bed.yaw), deep = bed.size[2] / 2 + Math.abs(Math.sin(bed.yaw)) * bed.size[0] / 2;
      assert.ok(bed.x - reach > lot.block.minX && bed.x + reach < lot.block.maxX && bed.z + deep < lot.block.minZ, `bed on lot ${index}`);
      for (const at of [bed.x - reach, bed.x, bed.x + reach]) assert.ok(bed.z - bed.size[2] / 2 - Math.abs(Math.sin(bed.yaw)) * Math.abs(at - bed.x) > asphaltEdge(world, at, lot.block.minZ) - 0.2, `bed on lot ${index} reaches the road`);
      for (const slab of paving(yard)) assert.ok(Math.abs(slab.x - bed.x) > reach + slab.size[0] / 2 || Math.abs(slab.z - bed.z) > deep + slab.size[2] / 2, `bed on lot ${index} covers the paving`);
      for (const other of yard.mulch) if (other !== bed) assert.ok(Math.abs(other.x - bed.x) > reach + other.size[0] / 2 || Math.abs(other.z - bed.z) > bed.size[2], `beds on lot ${index} overlap`);
    }
  });
});

test('every bed is planted and no plant stands on the paving', () => {
  yards.forEach((yard, index) => {
    const plants = [...yard.agaves, ...yard.shrubs];
    assert.ok(yard.agaves.length >= 3 && yard.shrubs.length > yard.agaves.length, `lot ${index}`);
    for (const plant of plants) for (const slab of paving(yard)) {
      assert.ok(Math.abs(plant.x - slab.x) > slab.size[0] / 2 || Math.abs(plant.z - slab.z) > slab.size[2] / 2, `plant on the paving of lot ${index}`);
    }
  });
});

test('plants rise with the sand they grow in', () => {
  const lot = lots[0], flat = yards[0];
  assert.ok(lot && flat);
  const raised = planFrontYard(world, lot, 0, () => 0.4);
  for (const kind of ['agaves', 'shrubs'] as const) raised[kind].forEach((plant, i) => assert.ok(Math.abs(plant.y - (flat[kind][i]?.y ?? 0) - 0.4) < 1e-9));
});
