import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createReticle, spreadRadius } from './crosshair.ts';

test('reticle projects spread through the live field of view, posture and viewport', () => {
  const radius = (ads = false, crouch = false, air = false, fov = 64, h = 900) =>
    spreadRadius('ar', 0.005, 5, ads, crouch, false, !air, fov, h);
  assert.ok(radius(true) < radius());
  assert.ok(radius(false, true) < radius());
  assert.ok(radius(false, false, true) > radius());
  assert.ok(radius(false, false, false, 48) > radius());
  assert.ok(Math.abs(radius(false, false, false, 64, 450) * 2 - radius()) < 0.01);
});

test('shot bloom opens and settles at both low and high render rates', () => {
  for (const hz of [22, 60, 144]) {
    const reticle = createReticle();
    reticle.kick(7.5);
    let peak = 0;
    for (let i = 0; i < hz; i++) peak = Math.max(peak, reticle.update(1 / hz, 5));
    assert.ok(peak > 7 && peak < 10);
    assert.ok(Math.abs(reticle.update(1 / hz, 5) - 5) < 0.01);
  }
});
