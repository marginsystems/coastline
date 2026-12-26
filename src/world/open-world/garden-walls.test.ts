import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { boundaryKind, buildBoundaries, buildBoundary, GARDEN_WALL, separateWalls } from './garden-walls.ts';
import { createDraft } from './residence-draft.ts';

const lots = buildWorld(MALIBU).houseLots;

test('neighbourhoods mix board fences, stucco and brick', () => {
  const counts = { timber: 0, stucco: 0, brick: 0 };
  for (const lot of lots) counts[boundaryKind(lot)]++;
  for (const count of Object.values(counts)) assert.ok(count > lots.length * 0.15, JSON.stringify(counts));
});

test('a drawn wall stays within a hand of its solid, whichever way it runs', () => {
  for (const kind of ['timber', 'stucco', 'brick'] as const) for (const alongX of [true, false]) {
    const strip = { minX: 10, maxX: alongX ? 31 : 10.2, minZ: 5, maxZ: alongX ? 5.2 : 26, height: 1.75 };
    const draft = createDraft();
    buildBoundary(draft, strip, kind, 0.3);
    const geometry = draft.geometry();
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    assert.ok(box);
    for (const [drawn, solid] of [[box.min.x, strip.minX], [box.max.x, strip.maxX], [box.min.z, strip.minZ], [box.max.z, strip.maxZ]] as const) {
      assert.ok(Math.abs(drawn - solid) < 0.15, `${kind} reaches ${drawn} for ${solid}`);
    }
    assert.equal(box.min.y, Math.fround(GARDEN_WALL.foundation));
    assert.ok(box.max.y >= strip.height && box.max.y < strip.height + 0.25);
  }
});

test('no stretch of wall runs further than a bay without a post', () => {
  for (const kind of ['timber', 'stucco', 'brick'] as const) {
    const draft = createDraft();
    buildBoundary(draft, { minX: 0, maxX: 40, minZ: 0, maxZ: 0.2, height: 1.75 }, kind, 0.6);
    const position = draft.geometry().getAttribute('position'), posts = new Set<number>();
    for (let i = 0; i < position.count; i++) if (position.getY(i) > 1.78) posts.add(Math.round(position.getX(i)));
    const at = [...posts].sort((a, b) => a - b);
    for (const [i, x] of at.entries()) if (i) assert.ok(x - (at[i - 1] ?? 0) < GARDEN_WALL[kind].bay * 1.5, `${kind} gap at ${x}`);
  }
});

test('all garden walls together stay a light mesh', () => {
  const group = buildBoundaries(lots, new THREE.MeshBasicMaterial());
  const triangles = group.children.reduce((sum, child) => sum + (child instanceof THREE.Mesh ? child.geometry.getAttribute('position').count / 3 : 0), 0);
  assert.ok(triangles > 20_000 && triangles < 480_000, `${triangles} triangles`);
});

test('two neighbours never draw a wall in the same place, and nothing else is lost', () => {
  const walls = separateWalls(lots).map(({ wall }) => wall);
  const along = (wall: { minX: number; maxX: number; minZ: number; maxZ: number }) => wall.maxX - wall.minX > wall.maxZ - wall.minZ;
  for (const [i, a] of walls.entries()) for (const b of walls.slice(0, i)) {
    if (along(a) !== along(b)) continue;
    assert.ok(a.minX >= b.maxX || a.maxX <= b.minX || a.minZ >= b.maxZ || a.maxZ <= b.minZ, `walls repeat near ${a.minX}, ${a.minZ}`);
  }
  for (const wall of lots.flatMap((lot) => lot.walls)) for (const t of [0.1, 0.5, 0.9]) {
    const x = along(wall) ? wall.minX + (wall.maxX - wall.minX) * t : (wall.minX + wall.maxX) / 2;
    const z = along(wall) ? (wall.minZ + wall.maxZ) / 2 : wall.minZ + (wall.maxZ - wall.minZ) * t;
    const near = GARDEN_WALL.shortest;
    assert.ok(walls.some((w) => x > w.minX - near && x < w.maxX + near && z > w.minZ - near && z < w.maxZ + near), `no wall at ${x}, ${z}`);
  }
});
