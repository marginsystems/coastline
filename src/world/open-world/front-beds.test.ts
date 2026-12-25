import assert from 'node:assert/strict';
import test from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { boundsTouch, HOUSE_STYLES } from '../../../sim/world/neighborhoods.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { padBounds } from '../../../sim/world/yard-life.ts';
import { FRONT_BED, FRONT_BEDS, frontBeds } from './front-beds.ts';
import { residenceGeometry, residenceWindows } from './residence-models.ts';

const world = buildWorld(MALIBU);

test('front beds stay clear of every porch, step, post and wall drawn on the ground', () => {
  for (const style of HOUSE_STYLES) for (const mirrored of [false, true]) {
    const position = residenceGeometry(style, mirrored).getAttribute('position'), turn = mirrored ? -1 : 1;
    for (const { u0, u1, face } of FRONT_BEDS[style]) {
      const bed = { minX: Math.min(u0 * turn, u1 * turn), maxX: Math.max(u0 * turn, u1 * turn), minZ: face, maxZ: face + FRONT_BED.depth };
      for (let i = 0; i < position.count; i += 3) {
        const corners = [i, i + 1, i + 2], xs = corners.map((at) => position.getX(at)), ys = corners.map((at) => position.getY(at)), zs = corners.map((at) => position.getZ(at));
        if (Math.min(...ys) > 0.4 || Math.max(...ys) < 0.01) continue;
        const drawn = { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
        assert.ok(!boundsTouch(bed, drawn, -0.05), `${style} ${mirrored} at ${drawn.minX}, ${drawn.minZ}`);
      }
    }
  }
});

test('front plants stop below the window sills behind them', () => {
  let guarded = 0;
  for (const style of HOUSE_STYLES) for (const { u0, u1, face: line, sill } of FRONT_BEDS[style]) {
    for (const { face, u, w, y, width, height } of residenceWindows(style)) {
      const bottom = y - height / 2;
      if (face !== 'front' || w < line - 1 || bottom > 2 || u + width / 2 < u0 || u - width / 2 > u1) continue;
      guarded++;
      assert.ok(sill <= bottom + 0.05, `${style} window at ${u} starts at ${bottom}`);
    }
  }
  assert.ok(guarded >= 10);
});

test('every house has front beds that leave its drive, path and rooms free', () => {
  for (const lot of world.houseLots) {
    const beds = frontBeds(lot);
    assert.ok(beds.length > 0);
    for (const { bounds } of beds) {
      for (const pad of [lot.drive, lot.path]) if (pad) assert.ok(!boundsTouch(bounds, padBounds(pad), -0.01), `${lot.style} at ${lot.x}, ${lot.z}`);
      for (const solid of lot.solids) assert.ok(!boundsTouch(bounds, solid.bounds, -0.01), `${lot.style} at ${lot.x}, ${lot.z}`);
    }
  }
});
