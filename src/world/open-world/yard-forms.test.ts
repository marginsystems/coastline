import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { YARD_SHAPES } from '../../../sim/world/yard-life.ts';
import { createDraft } from './residence-draft.ts';
import { bar, block, lathe, standAt, yardForm, type GardenKind } from './yard-forms.ts';

const KINDS: readonly GardenKind[] = ['patio', 'grill', 'loungers', 'shed', 'swings', 'trampoline', 'beds', 'line', 'firepit'];
const plainSkin = { skin: 'plain' } as const;

function outward(geometry: THREE.BufferGeometry, centre: THREE.Vector3): number {
  const at = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
  let facing = 0;
  for (let i = 0; i < at.count; i++) {
    const from = new THREE.Vector3().fromBufferAttribute(at, i).sub(centre);
    if (from.dot(new THREE.Vector3().fromBufferAttribute(normal, i)) > 0) facing++;
  }
  return facing / at.count;
}

test('every yard piece fits its plot, stands on the ground and stays light', () => {
  for (const kind of KINDS) {
    const geometry = yardForm(kind), box = geometry.boundingBox, [width, length] = YARD_SHAPES[kind].plot;
    assert.ok(box, kind);
    assert.ok(Math.max(-box.min.x, box.max.x) <= width / 2 + 0.05, `${kind} is ${box.max.x} wide`);
    assert.ok(Math.max(-box.min.z, box.max.z) <= length / 2 + 0.06, `${kind} is ${box.min.z} to ${box.max.z} long`);
    assert.ok(box.min.y <= 0.02 && box.max.y < 3, kind);
    assert.ok(geometry.getAttribute('position').count / 3 < 2000, kind);
  }
});

test('the solid part of a piece is no taller than the piece you see', () => {
  for (const kind of KINDS) {
    const top = yardForm(kind).boundingBox?.max.y ?? 0;
    for (const solid of YARD_SHAPES[kind].solids) assert.ok(solid.height <= top + 0.05, kind);
  }
});

test('blocks, bars and turned shapes face outwards', () => {
  const boxed = createDraft(false, false, 1e-9);
  block(boxed, standAt(2, 3, 0.7), [-0.5, 0.5], [0.5, 1], [-0.2, 0.2], plainSkin);
  assert.equal(outward(boxed.geometry(), new THREE.Vector3(2, 0.75, 3)), 1);
  for (const to of [[0, 2, 0], [1, 1, 1], [1, 0, -0.4]] as const) {
    const barred = createDraft(false, false, 1e-9);
    bar(barred, [0, 0, 0], to, 0.05, plainSkin);
    assert.equal(outward(barred.geometry(), new THREE.Vector3(...to).multiplyScalar(0.5)), 1, `${to}`);
  }
  const turned = createDraft(false, false, 1e-9);
  lathe(turned, standAt(0, 0), [[0.5, 0], [0.5, 1], [0, 1.1]], 12, plainSkin);
  assert.equal(outward(turned.geometry(), new THREE.Vector3(0, 0.4, 0)), 1);
});
