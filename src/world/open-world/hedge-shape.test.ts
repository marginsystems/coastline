import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { HEDGE_SHAPE, hedgeShell } from './hedge-shape.ts';
import { createDraft } from './residence-draft.ts';

const strips = [
  { minX: 10, maxX: 21, minZ: 5, maxZ: 5.7, height: 1.1 },
  { minX: 10, maxX: 10.22, minZ: 5, maxZ: 9, height: 0.7 },
  { minX: 0, maxX: 0.7, minZ: 0, maxZ: 0.7, height: 1.2 },
];

test('a hedge never grows out of its solid strip and nearly fills it', () => {
  for (const strip of strips) {
    const box = new THREE.Box3().setFromPoints(hedgeShell(strip).points.map(({ at }) => new THREE.Vector3(...at))), near = HEDGE_SHAPE.sideDip + 1e-9;
    assert.ok(box.min.x >= strip.minX - 1e-9 && box.max.x <= strip.maxX + 1e-9 && box.min.z >= strip.minZ - 1e-9 && box.max.z <= strip.maxZ + 1e-9);
    assert.ok(box.min.x < strip.minX + near && box.max.x > strip.maxX - near && box.min.z < strip.minZ + near && box.max.z > strip.maxZ - near);
    assert.ok(box.max.y <= strip.height && box.max.y > strip.height - HEDGE_SHAPE.topDip && box.min.y === HEDGE_SHAPE.foot);
  }
});

test('the drawn hedge is closed above the ground and lit from outside', () => {
  for (const strip of strips) {
    const draft = createDraft(), { points, faces } = hedgeShell(strip);
    draft.shell(points, faces, 'leaf');
    const position = draft.geometry().getAttribute('position'), normal = draft.geometry().getAttribute('normal');
    assert.equal(position.count, faces.length * 3);
    const triangle = new THREE.Triangle(), face = new THREE.Vector3(), soft = new THREE.Vector3();
    const edges = new Map<string, number>(), name = (v: THREE.Vector3): string => v.toArray().map((n) => n.toFixed(4)).join(' ');
    for (let i = 0; i < position.count; i += 3) {
      triangle.setFromAttributeAndIndices(position, i, i + 1, i + 2);
      triangle.getNormal(face);
      for (let k = 0; k < 3; k++) assert.ok(face.dot(soft.fromBufferAttribute(normal, i + k)) > 0.2, `corner ${i + k} is lit from inside`);
      const corners = [triangle.a, triangle.b, triangle.c].map(name);
      for (let k = 0; k < 3; k++) {
        const one = corners[k] ?? '', two = corners[(k + 1) % 3] ?? '', key = one < two ? `${one}|${two}` : `${two}|${one}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    for (const [key, count] of edges) if (count !== 2) assert.ok(key.split('|').every((spot) => Number(spot.split(' ')[1]) === HEDGE_SHAPE.foot), `open edge ${key}`);
  }
});

test('the foot is darker than the top and no two stretches match', () => {
  const { points } = hedgeShell(strips[0] ?? assert.fail());
  const greens = points.map(({ at, tint }) => ({ y: at[1], green: tint[1] }));
  const foot = Math.max(...greens.filter(({ y }) => y === HEDGE_SHAPE.foot).map(({ green }) => green)), top = Math.min(...greens.filter(({ y }) => y > 0.9).map(({ green }) => green));
  assert.ok(foot < top * 0.6);
  assert.ok(new Set(greens.filter(({ y }) => y > 0.9).map(({ green }) => green.toFixed(4))).size > 6);
});
