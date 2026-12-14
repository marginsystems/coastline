import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createLampFall } from '../../../sim/world/lamp-fall.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { roadAsTrack, ROADS } from '../../../sim/world/roads.ts';
import { lampProfile } from '../../../sim/world/town-fixtures.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { buildStreetLamps, buildTownStreetLamps } from './lamps.ts';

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
    track: {
      samples: row.road.samples,
      length: row.road.length,
      spacing: row.road.spacing,
      halfWidth: row.road.halfWidth,
      kerbWidth: ROADS.kerbWidth,
      wallOffset: ROADS.wallOffset,
    },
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
  town.setFall(target, createLampFall(1, 0, 12));
  const hiddenCount = town.overlays.reduce((acc, overlay) => {
    if (!(overlay instanceof THREE.InstancedMesh)) return acc;
    const mat = new THREE.Matrix4();
    for (let i = 0; i < overlay.count; i++) {
      overlay.getMatrixAt(i, mat);
      if (mat.getMaxScaleOnAxis() === 0) acc += 1;
    }
    return acc;
  }, 0);
  assert.equal(hiddenCount, 3);
});
