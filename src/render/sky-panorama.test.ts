import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { TOWN_SUN } from '../../sim/world/town-weather.ts';
import { solarStateAt } from '../../sim/world/world-clock.ts';
import { createSkyRotation, PANORAMA, skyProjection } from './sky-panorama.ts';

test('the shipped dome is the original Poly Haven 4K Radiance panorama', () => {
  const hdr = readFileSync('public/' + PANORAMA.path);
  const manifest = JSON.parse(readFileSync('public/hdr/sky.json', 'utf8'));
  assert.equal(manifest.source, 'https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky');
  assert.equal('hdr/' + manifest.file, PANORAMA.path);
  assert.equal(manifest.width, 4096);
  assert.equal(manifest.height, 2048);
  assert.match(hdr.subarray(0, 256).toString('ascii'), /^#\?RADIANCE[\s\S]*-Y 2048 \+X 4096\n/);
  assert.equal(createHash('sha256').update(hdr).digest('hex'), manifest.sha256);
});

test('the photographic solar peak follows the low afternoon light without tilting the horizon', () => {
  const projection = new THREE.Vector3();
  for (const direction of [TOWN_SUN, solarStateAt(540).sun, solarStateAt(880).sun]) {
    const sun = new THREE.Vector3(...direction);
    skyProjection(sun, projection);
    const side = sun.z * projection.x - sun.x * projection.y;
    const forward = sun.x * projection.x + sun.z * projection.y;
    assert.ok(Math.abs(Math.atan2(side, forward)) < 1e-6);
    const elevation = THREE.MathUtils.radToDeg(Math.atan2(sun.y * projection.z, forward));
    assert.ok(Math.abs(elevation - 48) < 0.001);
  }
});

test('the projection stays finite at the poles, below the horizon and through a full day', () => {
  const projection = new THREE.Vector3();
  const directions = [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0), new THREE.Vector3(-1, 0, 0)];
  for (let minute = 0; minute < 1440; minute++) directions.push(new THREE.Vector3(...solarStateAt(minute).sun));
  for (const sun of directions) {
    skyProjection(sun, projection);
    assert.ok(Math.abs(Math.hypot(projection.x, projection.y) - 1) < 1e-6);
    assert.ok(projection.z > 0 && Number.isFinite(projection.z));
  }
});

test('a cached dome highlight tracks both sunrise and sunset without flipping the sky', () => {
  const captured = new THREE.Vector3(...TOWN_SUN).normalize();
  const rotate = createSkyRotation(captured);
  const orientation = new THREE.Euler();
  for (const minute of [360, 485, 720, 935, 1090]) {
    const sun = new THREE.Vector3(...solarStateAt(minute).sun).normalize();
    rotate(sun, orientation);
    assert.ok(captured.clone().applyEuler(orientation).distanceTo(sun) < 0.000001);
    assert.ok(new THREE.Vector3(0, 1, 0).applyEuler(orientation).y > 0);
  }
});

test('clouds stop bending toward the sun once it has set, without a jump', () => {
  const projection = new THREE.Vector3(), bendAt = (minute: number): number => skyProjection(new THREE.Vector3(...solarStateAt(minute).sun).normalize(), projection).z;
  for (const minute of [0, 120, 1260, 1380]) assert.equal(bendAt(minute), PANORAMA.horizonScale);
  assert.ok(bendAt(840) < PANORAMA.horizonScale && bendAt(1050) > PANORAMA.horizonScale * 1.5);
  for (let minute = 0; minute < 1440; minute++) assert.ok(Math.abs(bendAt(minute + 1) - bendAt(minute)) < 0.4, `the sky jumps at minute ${minute}`);
});
