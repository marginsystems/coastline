import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Ray, Vector3 } from 'three';
import { LATIGO_COFFEE_INTERIOR } from '../sim/world/latigo-interior.ts';
import { LATIGO_FRONTAGE, LATIGO_LOTS, openingFrontPoint } from '../sim/world/latigo-opening.ts';
import { MALIBU } from '../sim/world/malibu.ts';
import { TOWN, townBridge } from '../sim/world/town.ts';
import { TOWN_SUN } from '../sim/world/town-weather.ts';
import { buildWorld } from '../sim/world/world.ts';
import { PANORAMA } from '../src/render/sky-panorama.ts';
import { STREET_PROBES } from '../src/render/street-probes.ts';
import { streetProbeScene } from './export-street-probes.ts';

const world = buildWorld(MALIBU);
const scene = streetProbeScene(world);

test('the shipped street lighting matches the exported static geometry and sky projection', () => {
  const file = gunzipSync(readFileSync(`public/${STREET_PROBES.file}`));
  const header = JSON.parse(file.toString('utf8', 4, 4 + file.readUInt32LE(0))) as { sceneHash: string };
  const hash = createHash('sha256').update(JSON.stringify(scene)).digest('hex');
  assert.equal(header.sceneHash, hash, 'Rebuild the street probes using blender/STREET_LIGHTING.md');
});

function insideSolid(x: number, y: number, z: number): boolean {
  return scene.boxes.some(([cx, cy, cz, width, height, depth, yaw]) => {
    if (Math.abs(y - cy) > height / 2) return false;
    const dx = x - cx, dz = z - cz;
    return Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)) <= width / 2
      && Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw)) <= depth / 2;
  });
}

function topAt(surface: string, x: number, z: number): number {
  const mesh = scene.meshes.find(({ name }) => name === surface);
  assert.ok(mesh);
  const ray = new Ray(new Vector3(x, 300, z), new Vector3(0, -1, 0));
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), hit = new Vector3();
  let y = -Infinity;
  for (let i = 0; i < mesh.indices.length; i += 3) {
    a.fromArray(mesh.positions, 3 * (mesh.indices[i] ?? 0));
    b.fromArray(mesh.positions, 3 * (mesh.indices[i + 1] ?? 0));
    c.fromArray(mesh.positions, 3 * (mesh.indices[i + 2] ?? 0));
    if (ray.intersectTriangle(a, b, c, true, hit)) y = Math.max(y, hit.y);
  }
  return y;
}

test('street probe export uses Malibu coordinates, runtime sky projection and indexed linear diffuse surfaces', () => {
  assert.deepEqual(scene.bounds, MALIBU.bounds);
  assert.deepEqual(scene.sun, TOWN_SUN);
  const { path, sunU, sunElevation, horizonScale } = PANORAMA;
  assert.deepEqual(scene.panorama, { path, sunU, sunElevation, horizonScale });
  for (const { name, color, positions, indices } of scene.meshes) {
    assert.ok(color.every((n) => n > 0 && n <= 1), name);
    assert.ok(positions.length > 0 && positions.length % 3 === 0 && positions.every(Number.isFinite), name);
    assert.ok(indices.length > 0 && indices.length % 3 === 0, name);
    assert.ok(indices.every((i) => Number.isInteger(i) && i >= 0 && i < positions.length / 3), name);
  }
  assert.ok(scene.boxes.every((box) => box.every(Number.isFinite) && box[3] > 0 && box[4] > 0 && box[5] > 0));
});

test('garage openings admit daylight under a solid roof, including rotated bays', () => {
  assert.ok(world.garageInteriors.size > 0);
  for (const bay of world.garageInteriors.values()) {
    for (const into of [0.2, bay.depth / 2]) {
      const x = bay.x - Math.sin(bay.yaw) * into, z = bay.z - Math.cos(bay.yaw) * into;
      assert.equal(insideSolid(x, 1.4, z), false, bay.garage.name);
      assert.equal(insideSolid(x, bay.height - 0.1, z), true, bay.garage.name);
      assert.ok(Math.abs(topAt('garage', x, z) - bay.height) < 0.001);
    }
  }
});

test('Latigo Coffee keeps its open entrance and window, solid overhang and paved apron', () => {
  const c = LATIGO_COFFEE_INTERIOR, coffee = LATIGO_LOTS[0];
  for (const u of [c.doorCenterU, (c.windowFromU + c.windowToU) / 2]) {
    const entry = openingFrontPoint(coffee, u, -0.03);
    assert.equal(insideSolid(entry.x, 1.6, entry.z), false);
    const { x, z } = openingFrontPoint(coffee, u, c.canopyDepth / 2);
    assert.equal(insideSolid(x, (c.canopyMinY + c.canopyMaxY) / 2, z), true);
    assert.ok(Math.abs(topAt('roadside', x, z) - c.canopyMaxY) < 0.001);
    assert.ok(Math.abs(topAt('paving', x, z) - LATIGO_FRONTAGE.slabY) < 0.001);
  }
});

test('harbor overpass separates the drivable street from its elevated deck and piers', () => {
  const bridge = townBridge(world);
  assert.ok(bridge);
  assert.ok(Math.abs(topAt('asphalt', bridge.x, bridge.z)) < 0.001);
  assert.equal(insideSolid(bridge.x, TOWN.bridge.clearance - 0.1, bridge.z), false);
  assert.equal(insideSolid(bridge.x, TOWN.bridge.clearance + 0.1, bridge.z), true);
  for (const support of world.overpassSupports) assert.equal(insideSolid(support.x, 2, support.z), true);
});

test('the probe ground includes hills, ramp slopes and the transition from sand to sea', () => {
  const peak = world.mounds.reduce((a, b) => a.height > b.height ? a : b);
  assert.ok(topAt('hills', peak.x, peak.z) > peak.height * 0.9);
  for (const ramp of world.ramps) assert.ok(Math.abs(topAt('ramps', ramp.x, ramp.z) - ramp.height / 2) < 0.001);
  assert.ok(topAt('sand', 0, 575) > topAt('sea', 0, 575));
  assert.equal(topAt('sand', 0, MALIBU.bounds.maxZ), -Infinity);
});
