import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { onAnyRoad, ROADS } from '../../../sim/world/roads.ts';
import { planShopStreet, shopPavingHeight } from '../../../sim/world/shopfronts.ts';
import { obbOverlap } from '../../../sim/world/vehicle-contact.ts';
import { TOWN } from '../../../sim/world/town.ts';
import { TOWN_PALMS } from '../../../sim/world/town-palms.ts';
import { groundLift } from '../ground-layers.ts';
import { planCoastalShrubs } from './coastal-shrubs.ts';
import { palmSoil } from './palm-beds.ts';

const world = buildWorld(MALIBU);

test('mulch tapers into the ground at the edges without spilling onto a door path or the sidewalk', () => {
  const g = palmSoil(world);
  assert.ok(g);
  const p = g.getAttribute('position'), n = g.getAttribute('normal');
  const doors = planShopStreet(world).entries;
  let buried = 0;
  for (let i = 0; i < p.count; i++) {
    for (const { access } of doors) assert.equal(obbOverlap(p.getX(i), p.getZ(i), 0, 0, 0, access.x, access.z, access.yaw, access.halfWidth, access.halfLength), null);
    assert.ok(!onAnyRoad(world.index, p.getX(i), p.getZ(i), TOWN.sidewalkWidth - ROADS.kerbWidth));
    assert.ok(n.getY(i) > 0.7);
    if (p.getY(i) < Math.max(groundLift('terrain'), shopPavingHeight(world, p.getX(i), p.getZ(i)))) buried++;
  }
  assert.ok(buried > 0 && buried < p.count);
  g.dispose();
});

test('regrouping the Main Street palms does not reshuffle the other planting beds', () => {
  const { scenery } = world, { sidewalk } = scenery;
  const palms = sidewalk.palms.map(({ bed, ...p }) => bed ? { ...p, ...bed } : p);
  assert.deepEqual(planCoastalShrubs(world), planCoastalShrubs({ ...world, scenery: { ...scenery, sidewalk: { ...sidewalk, palms } } }));
});

test('the six fan palms clear the storefronts even with wind travel on the crown', async () => {
  const data = await readFile('public/' + TOWN_PALMS.url);
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(data).buffer, '');
  scene.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  const spots = world.scenery.sidewalk.palms.filter(p => p.bed);
  assert.equal(spots.length, 6);
  for (const s of spots) {
    const transform = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(s.leanX, s.yaw, s.leanZ, 'YXZ'))
      .scale(new THREE.Vector3().setScalar(s.scale)).setPosition(s.x, s.y, s.z);
    let floor = Infinity, top = -Infinity;
    scene.traverse(part => {
      if (!(part instanceof THREE.Mesh)) return;
      const matrix = transform.clone().multiply(part.matrixWorld);
      const position = part.geometry.getAttribute('position');
      for (let i = 0; i < position.count; i++) {
        v.fromBufferAttribute(position, i).applyMatrix4(matrix);
        floor = Math.min(floor, v.y);
        top = Math.max(top, v.y);
        assert.ok(Math.abs(v.x) + 0.6 < 14.5);
        if (v.y < 4.5) assert.ok(Math.abs(v.x) < 11.65);
      }
    });
    assert.ok(floor < groundLift('terrain') && top > 11);
  }
});
