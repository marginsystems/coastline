import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createLampFall } from '../../../sim/world/lamp-fall.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { roadAsTrack } from '../../../sim/world/roads.ts';
import { lampProfile } from '../../../sim/world/town-fixtures.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { buildStreetLamps } from './lamps.ts';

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
