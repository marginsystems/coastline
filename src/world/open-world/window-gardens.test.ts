import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { porchLayout } from '../../../sim/world/porches.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import type { ArchitecturePart } from './town-architecture.ts';
import { displayGarden, gardenGeometry, porchVines } from './window-gardens.ts';

test('porch vines stay attached to their own side and clear each entrance', () => {
  const world = buildWorld(MALIBU);
  let count = 0;
  for (const [block, home] of world.homes) {
    const form = world.facades.get(block)?.form ?? 0;
    const porch = porchLayout(home, form);
    const pieces = porchVines(home, form);
    assert.deepEqual(pieces, porchVines(home, form));
    for (const plant of pieces) {
      const u = (plant.x - home.x) * Math.cos(home.yaw) - (plant.z - home.z) * Math.sin(home.yaw);
      assert.ok(Math.abs(u - porch.entry) > porch.opening / 2 + 0.3);
      assert.ok(porch.supports.some(({ post }) => Math.abs(post.u - u) < 0.18));
      assert.ok(plant.y >= porch.floor && plant.y + plant.size[1] <= porch.top + 0.04);
      count++;
    }
  }
  assert.ok(count > 100);
});

test('foliage replaces only selected shapes for display and leaves the source intact', () => {
  const source: ArchitecturePart = { kind: 'metal', x: 0, y: 4, z: 0, yaw: 0, tint: 0xffffff, size: [1, 0.2, 0.2] };
  const tagged = { ...source, planted: true };
  const parts = [tagged, source];
  const display = displayGarden(parts, undefined, 0);
  assert.equal(display[0]?.kind, 'garden');
  assert.equal(display.length, 4);
  assert.equal(display[3], source);
  assert.ok(display.slice(0, 3).every(part => part.kind === 'garden' && part.size[0] < 0.45 && Math.abs(part.x) < 0.4));
  assert.equal(parts[0]?.kind, 'metal');
  assert.equal(tagged.y, 4);
  const geometry = gardenGeometry();
  const positions = geometry.getAttribute('position');
  assert.equal(positions.count, geometry.getAttribute('color').count);
  assert.ok(positions.count / 3 < 400);
  for (let i = 0; i < positions.count; i++) {
    assert.ok(Math.hypot(positions.getX(i), positions.getZ(i)) < 0.73);
    assert.ok(positions.getY(i) >= -0.05 && positions.getY(i) < 1.17);
  }
  geometry.dispose();
});
