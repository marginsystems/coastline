import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { buildRoad, type Point, type Road, type RoadKind } from '../../../sim/world/roads.ts';
import { onGround } from '../ground-layers.ts';
import { groundOverlaps, scanGround } from '../ground-overlap.ts';
import { coveredGaps, ribbonCover, trimJunctions, zipRun } from './road-junctions.ts';

const road = (id: string, kind: RoadKind, halfWidth: number, points: readonly Point[]): Road =>
  buildRoad({ id, name: id, kind, closed: false, halfWidth, points });

const arc = (cx: number, cz: number, radius: number, from: number, to: number, steps: number): Point[] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const angle = from + ((to - from) * i) / steps;
    return [cx + Math.cos(angle) * radius, cz + Math.sin(angle) * radius] as const;
  });

const CASES: Record<string, readonly Road[]> = {
  crossroads: [road('ns', 'street', 5, [[0, -60], [0, 0], [0, 60]]), road('ew', 'street', 5, [[-60, 0], [0, 0], [60, 0]])],
  'side street listed before the street it ends on': [road('side', 'street', 5, [[0, 0], [30, 0], [60, 4]]), road('through', 'street', 5, [[0, -60], [0, 0], [0, 60]])],
  'street ending on a highway': [road('pch', 'highway', 7, [[-80, 0], [0, 0], [80, 0]]), road('ave', 'street', 5, [[0, -60], [0, -30], [0, 0]])],
  'canyon joining a street at an angle': [road('ave', 'street', 5, [[0, -80], [0, 0], [0, 80]]), road('canyon', 'canyon', 4, [[-55, -32], [-25, -14], [0, 0], [20, 12]])],
  'street ending on a curved highway': [road('pch', 'highway', 7, arc(0, 120, 120, -2.4, -0.7, 24)), road('harbor', 'street', 5, [[0, -60], [0, -20], [0, 0]])],
};

function trianglesOf(roads: readonly Road[]): { mesh: THREE.Mesh; triangles: [number, number, number, number, number, number][] }[] {
  return trimJunctions(roads).map((trimmed) => {
    const triangles = trimmed.runs.flatMap(zipRun).map(([p, q, r]): [number, number, number, number, number, number] => [p.x, p.z, q.x, q.z, r.x, r.z]);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(triangles.flatMap(([ax, az, bx, bz, cx, cz]) => [ax, 0, az, bx, 0, bz, cx, 0, cz]), 3));
    const mesh = onGround(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()), 'pavement');
    mesh.name = trimmed.road.id;
    return { mesh, triangles };
  });
}

function inside([ax, az, bx, bz, cx, cz]: readonly [number, number, number, number, number, number], x: number, z: number): boolean {
  const d1 = (bx - ax) * (z - az) - (bz - az) * (x - ax);
  const d2 = (cx - bx) * (z - bz) - (cz - bz) * (x - bx);
  const d3 = (ax - cx) * (z - cz) - (az - cz) * (x - cx);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

for (const [name, roads] of Object.entries(CASES)) {
  test(`${name}: every junction is trimmed exactly`, () => {
    assert.ok(trimJunctions(roads).every((trimmed) => trimmed.exact));
  });

  test(`${name}: no two road surfaces share ground`, () => {
    const group = new THREE.Group();
    group.add(...trianglesOf(roads).map(({ mesh }) => mesh));
    assert.deepEqual(groundOverlaps(scanGround(group)).map((overlap) => `${overlap.reason} ${overlap.a.name} ${overlap.b.name} ${overlap.x.toFixed(1)},${overlap.z.toFixed(1)}`), []);
  });

  test(`${name}: every point of the road footprint keeps a surface`, () => {
    const all = ribbonCover(roads), pieces = trianglesOf(roads).flatMap(({ triangles }) => triangles);
    const step = 0.37, margin = 0.03;
    let checked = 0;
    for (let x = -60; x <= 60; x += step) {
      for (let z = -60; z <= 60; z += step) {
        const interior = [[0, 0], [margin, 0], [-margin, 0], [0, margin], [0, -margin]].every(([dx = 0, dz = 0]) => all.contains(x + dx, z + dz));
        if (!interior) continue;
        checked++;
        assert.ok(pieces.some((triangle) => inside(triangle, x, z)), `hole at ${x.toFixed(2)},${z.toFixed(2)}`);
      }
    }
    assert.ok(checked > 1000);
  });
}

test('paint gaps open where another road covers the lane', () => {
  const [ns, ew] = CASES.crossroads ?? [];
  assert.ok(ns && ew);
  const gaps = coveredGaps(ns, ribbonCover([ew]), -0.1, 0.1);
  assert.equal(gaps.length, 1);
  const [at = 0, half = 0] = gaps[0] ?? [];
  assert.ok(Math.abs(at - 60) < 1);
  assert.ok(half >= ew.halfWidth && half < ew.halfWidth + 2);
});

test('a street keeps its full width where a side street stops at its centre line', () => {
  const side = road('side', 'street', 5, [[0, 0], [30, 0], [60, 4]]), through = road('through', 'street', 5, [[0, -60], [0, 0], [0, 60]]);
  for (const roads of [[side, through], [through, side]]) {
    for (const trimmed of trimJunctions(roads)) {
      assert.equal(trimmed.exact, true);
      if (trimmed.road === through) assert.equal(trimmed.runs.length, 1);
    }
  }
});
