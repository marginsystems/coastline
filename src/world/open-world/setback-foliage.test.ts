import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { sentFrom, TOWN_VIEWS } from '../../../test/camera-views.ts';
import { setbackFoliage, SHRUBS } from './setback-foliage.ts';
import { coastalCrown, setbackBed } from './setback-planting.ts';

test('a nearby rail bed wins the last instance over a full budget of distant palms', () => {
  const world = buildWorld(MALIBU);
  const bed = world.scenery.sidewalk.street.fencePosts.flatMap(rail => setbackBed(world, rail))[0];
  assert.ok(bed);
  const [x, z] = [bed.matrix.elements[12], bed.matrix.elements[14]];
  const distant = { matrix: new THREE.Matrix4().makeTranslation(x + 76, 0, z), kind: 0, radius: 1 };
  const palms = [distant];
  const view = setbackFoliage(world, palms);
  const { mesh } = view;
  while (palms.length <= mesh.instanceMatrix.count) palms.push(distant);
  view.update(x, z, 1, 0);
  assert.equal(mesh.count, mesh.instanceMatrix.count);
  assert.equal(mesh.geometry.getAttribute('shrubType').getX(0), bed.kind);
  const nearest = new THREE.Matrix4();
  mesh.getMatrixAt(0, nearest);
  assert.equal(nearest.elements[12], Math.fround(x));
  assert.equal(nearest.elements[14], Math.fround(z));
  view.update(x + 76, z, 1, 1);
  mesh.getMatrixAt(0, nearest);
  assert.equal(nearest.elements[12], Math.fround(x + 76));
  view.dispose();
});

test('shrub beds send the shrubs in view with their own kind and leave out the rest', () => {
  const view = setbackFoliage(buildWorld(MALIBU));
  const root = new THREE.Group().add(view.mesh);
  for (const spot of [TOWN_VIEWS.downtown, TOWN_VIEWS.houseStreet]) {
    view.update(spot.eye[0], spot.eye[2], 1, 0);
    const { before, after } = sentFrom(spot, root, SHRUBS.swayBounds, 'shrubType');
    assert.ok(before > 30_000 && after < before * 0.8, `${spot.name}: ${before} triangles became ${after}`);
  }
  view.dispose();
});

test('wind and a passer-by never move a shrub past the margin it is culled with', () => {
  const geometry = coastalCrown(), position = geometry.getAttribute('position');
  geometry.computeBoundingSphere();
  const ball = geometry.boundingSphere;
  assert.ok(ball);
  const reach = ball.radius + SHRUBS.swayBounds, point = new THREE.Vector3();
  assert.ok(ball.center.length() < reach);
  for (let i = 0; i < position.count; i++) {
    for (const force of [0, 0.25, 0.5, 0.75, 1]) {
      for (let turn = 0; turn < 16; turn++) {
        for (const wind of [-1.26, 1.26]) {
          const y = position.getY(i), sway = y * y * SHRUBS.lean * wind, push = force * y * 0.64, angle = turn * Math.PI / 8;
          point.set(position.getX(i) + sway + push * Math.cos(angle), y * (1 - 0.91 * force), position.getZ(i) + 0.37 * sway + push * Math.sin(angle));
          assert.ok(point.distanceTo(ball.center) <= reach);
        }
      }
    }
  }
  geometry.dispose();
});
