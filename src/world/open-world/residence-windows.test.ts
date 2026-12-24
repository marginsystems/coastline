import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { HOUSE_STYLES, type HouseLot } from '../../../sim/world/neighborhoods.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { SKIN } from './residence-draft.ts';
import { buildResidenceInteriorViews } from './residence-interior-views.ts';
import { residenceGeometry } from './residence-models.ts';
import { ROOM_WINDOWS } from './residence-windows.ts';

interface Opening { readonly centre: THREE.Vector3; readonly facing: THREE.Vector3; readonly width: number; readonly height: number }

const world = buildWorld(MALIBU), views = buildResidenceInteriorViews(world), up = new THREE.Vector3(0, 1, 0);
const samples = HOUSE_STYLES.flatMap((style) => [false, true].map((mirrored) => world.residenceInteriors.lots.find(({ lot }) => lot.style === style && lot.mirrored === mirrored)?.lot ?? assert.fail(`${style} ${mirrored}`)));

function batch(name: string): THREE.InstancedMesh {
  let found: THREE.InstancedMesh | null = null;
  views.group.traverse((node) => { if (node instanceof THREE.InstancedMesh && node.name === `Residence interior ${name}`) found = node; });
  return found ?? assert.fail(name);
}

function outside(lot: HouseLot): Opening[] {
  const geometry = residenceGeometry(lot.style, lot.mirrored), position = geometry.getAttribute('position'), normals = geometry.getAttribute('normal'), skins = geometry.getAttribute('aSkin');
  const turn = new THREE.Quaternion().setFromAxisAngle(up, lot.yaw), pose = new THREE.Matrix4().compose(new THREE.Vector3(lot.x, 0, lot.z), turn, new THREE.Vector3(lot.scale, 1, lot.scale)), found: Opening[] = [];
  for (let i = 0; i < position.count; i += 6) {
    if (skins.getX(i) !== SKIN.glass) continue;
    const { min, max } = new THREE.Box3().setFromPoints([0, 1, 2, 3, 4, 5].map((k) => new THREE.Vector3().fromBufferAttribute(position, i + k)));
    found.push({
      centre: min.clone().add(max).multiplyScalar(0.5).applyMatrix4(pose), facing: new THREE.Vector3().fromBufferAttribute(normals, i).applyQuaternion(turn),
      width: Math.max(max.x - min.x, max.z - min.z) * lot.scale, height: max.y - min.y,
    });
  }
  return found;
}

function inside(lot: HouseLot): Opening[] {
  views.update(1e6, 1e6);
  views.update(lot.x, lot.z);
  const panes = batch('windows'), matrix = new THREE.Matrix4(), house = new THREE.Box3().setFromPoints(outside(lot).map(({ centre }) => centre)).expandByScalar(0.6);
  return Array.from({ length: panes.count }, (_, i) => {
    panes.getMatrixAt(i, matrix);
    const centre = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3();
    matrix.decompose(centre, turn, size);
    return { centre, facing: new THREE.Vector3(0, 0, 1).applyQuaternion(turn), width: size.x, height: size.y };
  }).filter(({ centre }) => house.containsPoint(centre) && world.houseLots.every((other) => other === lot || Math.hypot(other.x - centre.x, other.z - centre.z) > 1));
}

const partner = (pane: Opening, glass: readonly Opening[]): Opening | undefined => glass.find(({ centre, facing, width, height }) => {
  const away = centre.clone().sub(pane.centre), depth = away.dot(facing), slide = away.clone().addScaledVector(facing, -depth);
  return facing.dot(pane.facing) < -0.999 && depth > 0.2 && depth < 0.6 && Math.hypot(slide.x, slide.z) < 0.02 && Math.abs(width - pane.width) < 0.02 && Math.abs(slide.y) + pane.height / 2 <= height / 2 + 1e-6 && pane.height > height * ROOM_WINDOWS.kept;
});

test('every window in a room has the same window outside, on mirrored houses too', () => {
  for (const lot of samples) {
    const glass = outside(lot), panes = inside(lot), paired = panes.map((pane) => partner(pane, glass));
    for (const [i, found] of paired.entries()) assert.ok(found, `${lot.style}${lot.mirrored ? ' mirrored' : ''} pane at ${panes[i]?.centre.toArray().map((value) => value.toFixed(2)).join(', ')} has no window outside`);
    assert.equal(new Set(paired).size, panes.length, `${lot.style} shows a window twice`);
  }
});

test('homes show most of their windows from inside', () => {
  const fewest: Record<HouseLot['style'], number> = { stucco: 16, craftsman: 12, modern: 11, cottage: 7, spanish: 9, ranch: 10, duplex: 16, colonial: 22, apartments: 14 };
  for (const lot of samples) assert.ok(inside(lot).length >= fewest[lot.style], `${lot.style} shows ${inside(lot).length}`);
});

test('a person in the room sees the glass, not the wall lining or a picture over it', () => {
  const ray = new THREE.Raycaster(), step = 0.3;
  for (const lot of samples) {
    const panes = inside(lot), solid = ['matte', 'metal', 'joinery', 'upholstery'].map(batch);
    for (const mesh of solid) mesh.computeBoundingSphere();
    for (const { centre, facing, width, height } of panes) {
      const across = new THREE.Vector3().crossVectors(up, facing);
      let clear = 0, shots = 0;
      for (const a of [-0.35, 0, 0.35]) for (const b of [-0.35, 0, 0.35]) {
        const target = centre.clone().addScaledVector(across, a * width).setY(centre.y + b * height);
        ray.set(target.clone().addScaledVector(facing, step), facing.clone().negate());
        ray.far = step - 1e-3;
        shots++;
        if (ray.intersectObjects(solid, false).length === 0) clear++;
      }
      assert.ok(clear >= shots * 0.6, `${lot.style} window at ${centre.toArray().map((value) => value.toFixed(2)).join(', ')} is covered, ${clear} of ${shots} clear`);
    }
  }
});

test('the painted view keeps room for every house around the player', () => {
  const panes = batch('windows');
  let most = 0;
  for (const { lot } of world.residenceInteriors.lots) {
    views.update(lot.x, lot.z);
    most = Math.max(most, panes.count);
  }
  assert.ok(most > 40 && most < ROOM_WINDOWS.capacity * 0.8, `${most}`);
});
