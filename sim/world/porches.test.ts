import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createRapierPhysics, RAPIER_KCC } from '../physics.ts';
import { malibuGroundAt } from '../world.ts';
import { MALIBU } from './malibu.ts';
import type { HomeLayout } from './home-layout.ts';
import { porchLayout, porchObstacles } from './porches.ts';
import { VEHICLES } from './vehicle-contact.ts';
import { buildWorld, pushOutOfBlocks } from './world.ts';

function at(home: HomeLayout, u: number, offset: number) {
  const v = home.depth / 2 + offset, c = Math.cos(home.yaw), s = Math.sin(home.yaw);
  return { x: home.x + u * c + v * s, z: home.z - u * s + v * c };
}

test('porch supports stand outside the wall, catch a bumper and leave a person-sized path to every front door', () => {
  const w = buildWorld(MALIBU);
  assert.equal(w.homes.size, 24);
  for (const [block, home] of w.homes) {
    const form = w.facades.get(block)?.form ?? 0;
    const { supports, floor, depth, opening, tread } = porchLayout(home, form);
    const pieces = porchObstacles(home, form);
    const car = { ...VEHICLES.coupe, yaw: home.yaw + Math.PI };
    const r = Math.hypot(car.halfLength, car.halfWidth);
    assert.equal(tread.u, home.entry.x);
    assert.ok(opening > home.entry.width);
    for (const { post, rail } of supports) {
      const { x, z } = at(home, post.u, post.outset + car.halfLength);
      assert.ok(pushOutOfBlocks(w, x, z, r, floor + 0.6, car.height, car));
      if (rail) {
        const gap = at(home, rail.u, rail.outset);
        assert.ok(pushOutOfBlocks(w, gap.x, gap.z, 0.17, floor + 0.1, 0.55));
      }
    }
    for (const off of [0.51, depth * 0.75, depth + 0.4]) {
      const p = at(home, home.entry.x, off);
      assert.equal(pushOutOfBlocks(w, p.x, p.z, 0.34, floor + 0.01, 1.8), null);
    }
    for (const p of pieces) {
      assert.ok(w.scenery.obstacles.some(q => q.kind === 'building-trim' && p.x === q.x && p.z === q.z &&
        p.y === q.y && p.halfLength === q.halfLength && p.halfWidth === q.halfWidth && p.height === q.height));
    }
  }
});

test('Rapier climbs the steps and reaches the door without walking through a porch column', async () => {
  await RAPIER.init();
  const w = buildWorld(MALIBU);
  const phys = createRapierPhysics(RAPIER, w);
  try {
    for (const [block, home] of w.homes) {
      const { depth, floor, supports } = porchLayout(home, w.facades.get(block)?.form ?? 0);
      const dx = -Math.sin(home.yaw), dz = -Math.cos(home.yaw);
      const begin = depth + 1.03;
      const walk = (u: number) => {
        let { x, z } = at(home, u, begin);
        let y = malibuGroundAt(w, x, z);
        for (let i = 0; i < 90; i++) {
          phys.sync(x, y, z, RAPIER_KCC.standHeight);
          const m = phys.move(dx * 0.052, -0.017, dz * 0.052);
          x += m.x;
          z += m.z;
          y = Math.max(y + m.y, malibuGroundAt(w, x, z));
        }
        const origin = at(home, u, 0);
        return { gap: (origin.x - x) * dx + (origin.z - z) * dz, y };
      };
      const door = walk(home.entry.x);
      const where = JSON.stringify([home.x, home.z, door]);
      assert.ok(door.gap >= 0.23 && door.gap <= 0.85, where);
      assert.ok(Math.abs(door.y - floor) < 0.07, where);
      for (const { post } of supports) {
        const blocked = walk(post.u);
        assert.ok(blocked.gap > post.outset && blocked.gap < post.outset + 0.85, where);
      }
    }
  } finally {
    phys.dispose();
  }
});
