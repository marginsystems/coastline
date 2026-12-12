import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { LATIGO_FRONTAGE } from '../../../sim/world/latigo-opening.ts';
import { looseBox } from '../../../sim/world/loose-props.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { latigoParking } from './latigo-parking.ts';

test('Latigo café feet touch the slab and the collision bounds fit the replacement slatted chairs and tables', () => {
  const world = buildWorld(MALIBU);
  const furniture = { ...world.scenery.furniture, fixtures: [] };
  const { group } = latigoParking({ ...world, scenery: { ...world.scenery, furniture } });
  for (const kind of ['table', 'chair']) {
    const mesh = group.getObjectByName('Latigo Coffee ' + kind);
    assert.ok(mesh instanceof THREE.InstancedMesh);
    const items = furniture.coffee.filter(({ prop }) => prop.model === 'cafe-' + kind);
    assert.equal(mesh.count, items.length);
    assert.ok(mesh.count > 0);
    items.forEach(({ prop }, i) => {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(i, matrix);
      const { bounds } = looseBox(prop);
      const geometry = mesh.geometry;
      geometry.computeBoundingBox();
      const box = geometry.boundingBox?.clone().applyMatrix4(matrix);
      assert.ok(box);
      assert.ok(Math.abs(box.min.y - LATIGO_FRONTAGE.slabY) < 0.0001);
      const actual = [...box.min.toArray(), ...box.max.toArray()];
      const expected = [bounds.minX, bounds.minY, bounds.minZ, bounds.maxX, bounds.maxY, bounds.maxZ];
      expected.forEach((value, index) => assert.ok(Math.abs((actual[index] ?? Infinity) - value) < 0.0001));
    });
  }
});
