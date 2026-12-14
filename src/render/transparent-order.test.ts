import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../sim/world/malibu.ts';
import { roadAsTrack } from '../../sim/world/roads.ts';
import { lampProfile } from '../../sim/world/town-fixtures.ts';
import { buildWorld } from '../../sim/world/world.ts';
import { buildStreetLamps, buildTownStreetLamps } from '../world/coast/lamps.ts';
import { onGround } from '../world/ground-layers.ts';
import { groundBeforeGlow, type TransparentItem } from './transparent-order.ts';

const item = (object: THREE.Object3D, z: number, groupOrder = 0): TransparentItem => ({ id: object.id, object, groupOrder, renderOrder: object.renderOrder, z });
const order = (items: readonly TransparentItem[]): THREE.Object3D[] => [...items].sort(groundBeforeGlow).map(({ object }) => object);

test('lamp pools light the paint under them and never tint a glow above them', () => {
  const row = buildWorld(MALIBU).lampRows.find(({ lamps }) => lamps.length > 1);
  assert.ok(row);
  const track = roadAsTrack(row.road), spots = row.lamps.slice(0, 2), profiles = [lampProfile(0), lampProfile(1)];
  for (const lamps of [buildTownStreetLamps([{ track, spots, profiles }]), buildStreetLamps(track, spots, profiles)]) {
    const [pools, cones, aura] = lamps.overlays;
    assert.ok(pools && cones && aura);
    const paint = onGround(new THREE.Object3D(), 'paint'), headlight = new THREE.Object3D();
    for (const far of [1, 100]) {
      assert.deepEqual(order([item(headlight, far), item(pools, 50), item(paint, 50)]), [paint, pools, headlight]);
    }
    assert.equal(order([item(cones, 60), item(aura, 60), item(pools, 50)])[0], pools);
  }
});

test('everything above the ground keeps its own order, far to near', () => {
  const near = new THREE.Object3D(), far = new THREE.Object3D(), rain = new THREE.Object3D(), twin = new THREE.Object3D();
  rain.renderOrder = 6;
  assert.deepEqual(order([item(rain, 90), item(near, 2), item(far, 80)]), [far, near, rain]);
  assert.deepEqual(order([item(twin, 2), item(near, 2)]), [near, twin]);
  assert.deepEqual(order([item(near, 2), item(onGround(new THREE.Object3D(), 'contact'), 2, 1)])[0], near);
});
