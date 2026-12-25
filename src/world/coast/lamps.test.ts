import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { sampleAt } from '../../../sim/track.ts';
import { createLampFall } from '../../../sim/world/lamp-fall.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { roadAsTrack, ROADS, type Road } from '../../../sim/world/roads.ts';
import { lampProfile, TOWN_LAMPS } from '../../../sim/world/town-fixtures.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { shaderScalars } from '../../../test/shader-scalars.ts';
import { buildStreetLamps, buildTownStreetLamps, LAMP_POOLS, poolFalloffGlsl, poolFootprint, poolLength, sharingLight, STREET_LAMP } from './lamps.ts';

const asTrack = (road: Road) => ({
  samples: road.samples,
  length: road.length,
  spacing: road.spacing,
  halfWidth: road.halfWidth,
  kerbWidth: ROADS.kerbWidth,
  wallOffset: ROADS.wallOffset,
});

test('daytime light halos follow fixture power, failures and fallen poles', () => {
  const row = buildWorld(MALIBU).lampRows.find(({ lamps }) => lamps.length > 1);
  assert.ok(row);
  const lights = buildStreetLamps(roadAsTrack(row.road), row.lamps.slice(0, 2), [lampProfile(0), lampProfile(3)]);
  lights.setOutput(0, 0, 0);
  const halo = lights.overlays.at(-1);
  assert.ok(halo instanceof THREE.InstancedMesh);
  const color = new THREE.Color();
  halo.getColorAt(0, color);
  assert.ok(color.r > 0);
  halo.getColorAt(1, color);
  assert.equal(color.r, 0);
  lights.setFall(0, createLampFall(1, 0, 12));
  const matrix = new THREE.Matrix4();
  for (const effect of lights.overlays) {
    assert.ok(effect instanceof THREE.InstancedMesh);
    effect.getMatrixAt(0, matrix);
    assert.equal(matrix.getMaxScaleOnAxis(), 0);
  }
});

test('buildTownStreetLamps batches rows into frustum-culled sectors with shared materials and preserves fall updates', () => {
  const world = buildWorld(MALIBU);
  const rows = world.lampRows.map((row) => ({
    track: asTrack(row.road),
    spots: row.lamps,
    profiles: row.lamps.map((lamp) => lamp.profile),
  }));
  const firstRow = world.lampRows.find(({ lamps }) => lamps.length > 0);
  assert.ok(firstRow);
  const target = firstRow.lamps[0];
  assert.ok(target);
  const town = buildTownStreetLamps(rows, 0.14);
  const meshes = town.group.children.filter((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh);
  assert.ok(meshes.length > 0);
  assert.ok(meshes.every((mesh) => mesh.frustumCulled && mesh.boundingSphere !== null));
  const uniqueMaterials = new Set(meshes.map((mesh) => mesh.material));
  assert.equal(uniqueMaterials.size, 6);
  town.setOutput(0, 0, 0);
  const hiddenCount = (): number => town.overlays.reduce((acc, overlay) => {
    if (!(overlay instanceof THREE.InstancedMesh)) return acc;
    const mat = new THREE.Matrix4();
    for (let i = 0; i < overlay.count; i++) {
      overlay.getMatrixAt(i, mat);
      if (mat.getMaxScaleOnAxis() === 0) acc += 1;
    }
    return acc;
  }, 0);
  const before = hiddenCount();
  assert.equal(before, sharingLight(world.lampRows.flatMap((row) => row.lamps)).size);
  town.setFall(target, createLampFall(1, 0, 12));
  assert.equal(hiddenCount(), before + 3);
});

test('a street stays lit between two lamps, without a glaring spot under them', () => {
  const falloff = shaderScalars(poolFalloffGlsl(LAMP_POOLS.street))('poolFalloff'), half = STREET_LAMP.poolAlong[1] / 2, hue = 2.4;
  const light = (metres: number): number => [0, TOWN_LAMPS.spacing].reduce((road, lamp) => {
    const reach = ((metres - lamp) / half) ** 2;
    return road * (1 + LAMP_POOLS.street.gain * hue * (reach < 1 ? falloff(reach) : 0));
  }, 1);
  const under = light(0), between = light(TOWN_LAMPS.spacing / 2);
  assert.ok(between > 2.5, `between ${between.toFixed(2)}`);
  assert.ok(under / between < 6, `under ${under.toFixed(2)}, between ${between.toFixed(2)}`);
});

test('lamp light runs on over the point where a loop road joins itself', () => {
  const loop = buildWorld(MALIBU).lampRows.find(({ road }) => road.closed);
  assert.ok(loop);
  const track = asTrack(loop.road), lengths = [0, 1, track.samples.length - 1].map((index) => poolLength(track, index));
  assert.ok(Math.max(...lengths) - Math.min(...lengths) <= 4 * track.spacing, lengths.join());
  assert.ok(Math.min(...lengths) > STREET_LAMP.poolPastEnd * 4, lengths.join());
});

test('lamp light follows the road: full length on a straight, shorter on a bend or near an end', () => {
  const [shortest, longest] = STREET_LAMP.poolAlong, rows = buildWorld(MALIBU).lampRows;
  const lengths = rows.flatMap(({ road, lamps }) => lamps.map((lamp) => {
    const track = asTrack(road), length = poolLength(track, lamp.index), sample = track.samples[lamp.index];
    assert.ok(length >= shortest && length <= longest);
    for (const way of [-1, 1]) {
      const ahead = track.samples[lamp.index + way * Math.floor((length / 2 - track.spacing) / track.spacing)];
      if (!ahead || !sample || length === shortest) continue;
      assert.ok(Math.abs((ahead.x - sample.x) * sample.nx + (ahead.z - sample.z) * sample.nz) <= STREET_LAMP.poolDrift, `${road.id} at ${lamp.index}`);
    }
    return length;
  }));
  const full = lengths.filter((length) => length === longest).length / lengths.length;
  assert.ok(full > 0.6, `${(full * 100).toFixed(0)}% of ${lengths.length} lamps reach full length`);
  assert.ok(lengths.some((length) => length < longest));
});

test('lamp light does not stack into glare where streets meet', () => {
  const falloff = shaderScalars(poolFalloffGlsl(LAMP_POOLS.street))('poolFalloff'), rows = buildWorld(MALIBU).lampRows;
  const sharing = sharingLight(rows.flatMap((row) => row.lamps));
  const pools = rows.flatMap(({ road, lamps }) => lamps.filter((lamp) => lamp.profile.condition !== 'out' && !sharing.has(lamp)).map((lamp) => {
    const sample = sampleAt(asTrack(road), lamp.index), inward = -Math.sign(lamp.lateral);
    const pool = poolFootprint(sample, lamp.lateral + inward * STREET_LAMP.armMetres, inward, poolLength(asTrack(road), lamp.index));
    return { ...pool, light: lamp.profile.colour.map((channel) => channel * lamp.profile.brightness * LAMP_POOLS.street.gain) };
  }));
  const brightness = (x: number, z: number): number => {
    const road = new THREE.Color(1, 1, 1);
    for (const pool of pools) {
      const dx = x - pool.x, dz = z - pool.z;
      if (Math.abs(dx) > pool.along || Math.abs(dz) > pool.along) continue;
      const along = (dx * Math.cos(pool.yaw) - dz * Math.sin(pool.yaw)) * 2 / pool.along, across = (dx * Math.sin(pool.yaw) + dz * Math.cos(pool.yaw)) * 2 / pool.across;
      const reach = along ** 2 + across ** 2, [red = 0, green = 0, blue = 0] = pool.light;
      if (reach < 1) road.multiply(new THREE.Color(1 + red * falloff(reach), 1 + green * falloff(reach), 1 + blue * falloff(reach)));
    }
    return 0.2126 * road.r + 0.7152 * road.g + 0.0722 * road.b;
  };
  const points = rows.flatMap(({ road }) => road.samples.filter((_, index) => index % 3 === 0).map(({ x, z }) => brightness(x, z))).sort((a, b) => a - b);
  const top = (share: number): number => points[Math.floor((1 - share) * (points.length - 1))] ?? 0;
  assert.ok(top(0.05) < 11, `one point in 20 is over ${top(0.05).toFixed(1)}`);
  assert.ok(top(0.01) < 16, `one point in 100 is over ${top(0.01).toFixed(1)}`);
  assert.ok(top(0) < 65, `the brightest point is ${top(0).toFixed(1)}`);
});
