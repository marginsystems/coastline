import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { packPaving, unpackPaving } from './paving-transfer.ts';

test('walks and sidewalk traces share buffers across one transfer without losing vertex channels', () => {
  const pavement = new THREE.BufferGeometry();
  pavement.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 1, 1, 0, 0], 3));
  pavement.setAttribute('color', new THREE.Uint8BufferAttribute([1, 2, 3], 1, true));
  pavement.setIndex([0, 1, 2]);
  const asphalt = pavement.toNonIndexed();
  const { packet, transfer } = packPaving({
    asphalt: [asphalt], paint: [], deck: [], walks: [pavement], streetWalks: [pavement],
    yellow: [], curbs: [], gutters: [], markers: [{ kind: 'pad', x: 1, y: 2, z: 3, yaw: 0, shade: 0.5 }],
  });
  const roads = unpackPaving(structuredClone(packet, { transfer }));
  assert.equal(transfer.length, 5);
  assert.equal(pavement.index?.array.byteLength, 0);
  const walk = roads.walks[0], trace = roads.streetWalks[0];
  assert.ok(walk && trace);
  assert.equal(walk.index?.array, trace.index?.array);
  assert.deepEqual(walk.index?.array, new Uint16Array([0, 1, 2]));
  assert.deepEqual(walk.getAttribute('color').array, new Uint8Array([1, 2, 3]));
  assert.equal(walk.getAttribute('color').normalized, true);
  assert.equal(walk.getAttribute('position').itemSize, 3);
  assert.equal(roads.asphalt[0]?.index, null);
  assert.deepEqual(roads.markers, packet.markers);
});
