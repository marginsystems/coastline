import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGroundMotion } from './ground-motion.ts';

const DT = 1 / 60;

test('grounded gait follows actual travel rather than running forward against a wall', () => {
  const ground = createGroundMotion();
  const player = { x: 0, z: 0, vx: 2, vz: 7.5 };
  ground.update(DT, player, true);
  for (let step = 0; step < 30; step++) {
    player.x += player.vx * DT;
    player.z += player.vz * DT;
    ground.update(DT, player, true);
  }
  assert.ok(ground.update(DT, player, true).z > 5);
  for (let step = 0; step < 32; step++) {
    player.z += step % 2 === 0 ? 0.006 : -0.006;
    const motion = ground.update(DT, player, true);
    if (step > 25) assert.ok(Math.hypot(motion.x, motion.z) < 0.14);
  }
  for (let step = 0; step < 32; step++) {
    player.x += player.vx * DT;
    ground.update(DT, player, true);
  }
  const slide = ground.update(DT, player, true);
  assert.ok(slide.x > 1.5 && Math.abs(slide.z) < 0.03);
});

test('grounded gait resets across a mode change and a discontinuous position', () => {
  const ground = createGroundMotion();
  const player = { x: 4, z: 0, vx: 0, vz: 7.8 };
  assert.deepEqual(ground.update(DT, player, false), { x: 0, z: 7.8 });
  assert.deepEqual(ground.update(DT, { ...player, z: 12 }, true), { x: 0, z: 0 });
  assert.deepEqual(ground.update(DT, { ...player, x: 20, z: 12 }, true), { x: 0, z: 0 });
});
