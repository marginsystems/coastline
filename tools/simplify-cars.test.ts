import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { CAR_DETAIL, CAR_NAMES, type CarName } from './simplify-cars.ts';

const MOST_LEFT = { sedan: 0.35, compact: 0.42, car: 0.06 } as const;
const OUTLINE = { cell: 0.02, width: 280, height: 140, ground: 100, turns: 8, lifts: [0.03, 0.25], mostLost: 0.012 } as const;

interface Car {
  readonly parts: ReadonlyMap<string, readonly number[]>;
  readonly textures: number;
}

async function readCar(path: string): Promise<Car> {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const root = (await io.read(path)).getRoot(), parts = new Map<string, number[]>(), point = [0, 0, 0];
  for (const node of root.listNodes()) {
    const matrix = node.getWorldMatrix();
    for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
      const name = primitive.getMaterial()?.getName() ?? '', corners = parts.get(name) ?? [];
      const position = primitive.getAttribute('POSITION'), indices = primitive.getIndices();
      for (let i = 0; i < (indices?.getCount() ?? 0); i++) {
        position?.getElement(indices?.getScalar(i) ?? 0, point);
        const [x = 0, y = 0, z = 0] = point;
        for (const axis of [0, 1, 2]) corners.push((matrix[axis] ?? 0) * x + (matrix[4 + axis] ?? 0) * y + (matrix[8 + axis] ?? 0) * z + (matrix[12 + axis] ?? 0));
      }
      parts.set(name, corners);
    }
  }
  return { parts, textures: root.listTextures().length };
}

async function readBoth(name: CarName): Promise<{ readonly full: Car; readonly far: Car }> {
  const { directory } = CAR_DETAIL.cars[name];
  const [full, far] = await Promise.all([readCar(`${directory}/${name}.glb`), readCar(`${directory}/${name}-far.glb`)]);
  return { full, far };
}

const trianglesOf = (car: Car): number => [...car.parts.values()].reduce((sum, corners) => sum + corners.length / 9, 0);

function sizeOf(car: Car): readonly number[] {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (const corners of car.parts.values()) for (const [i, value] of corners.entries()) {
    low[i % 3] = Math.min(low[i % 3] ?? 0, value);
    high[i % 3] = Math.max(high[i % 3] ?? 0, value);
  }
  return high.map((value, axis) => value - (low[axis] ?? 0));
}

function outlineOf(car: Car, turn: number, lift: number): Uint8Array {
  const { cell, width, height, ground } = OUTLINE, covered = new Uint8Array(width * height);
  const sin = Math.sin(turn), cos = Math.cos(turn), rise = Math.sin(lift), flat = Math.cos(lift);
  for (const corners of car.parts.values()) {
    const across = (i: number): number => ((corners[i] ?? 0) * cos - (corners[i + 2] ?? 0) * sin) / cell + width / 2;
    const down = (i: number): number => ground - ((corners[i + 1] ?? 0) * flat - ((corners[i] ?? 0) * sin + (corners[i + 2] ?? 0) * cos) * rise) / cell;
    for (let i = 0; i < corners.length; i += 9) {
      const ax = across(i), ay = down(i), bx = across(i + 3), by = down(i + 3), cx = across(i + 6), cy = down(i + 6);
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (area === 0) continue;
      for (let y = Math.floor(Math.min(ay, by, cy)); y <= Math.max(ay, by, cy); y++) for (let x = Math.floor(Math.min(ax, bx, cx)); x <= Math.max(ax, bx, cx); x++) {
        const px = x + 0.5, py = y + 0.5;
        const a = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area, b = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area;
        if (a >= 0 && b >= 0 && a + b <= 1) covered[y * width + x] = 1;
      }
    }
  }
  return covered;
}

test('distant cars keep the size and materials of the full models at a fraction of the triangles', async () => {
  for (const name of CAR_NAMES) {
    const { full, far } = await readBoth(name), size = sizeOf(far);
    assert.ok(trianglesOf(far) < trianglesOf(full) * MOST_LEFT[name], `${name} ${trianglesOf(far)} of ${trianglesOf(full)}`);
    assert.equal(far.textures, 0);
    for (const [axis, length] of sizeOf(full).entries()) assert.ok(Math.abs(length - (size[axis] ?? 0)) < 0.12, `${name} axis ${axis}: ${length} and ${size[axis]}`);
    for (const material of far.parts.keys()) assert.ok(full.parts.has(material));
  }
});

test('distant street cars have no holes and keep their outline from every side', async () => {
  for (const name of ['sedan', 'car'] as const) {
    const { full, far } = await readBoth(name);
    let covered = 0, lost = 0;
    for (const lift of OUTLINE.lifts) for (let k = 0; k < OUTLINE.turns; k++) {
      const turn = (k + 0.3) * 2 * Math.PI / OUTLINE.turns, light = outlineOf(far, turn, lift);
      for (const [i, seen] of outlineOf(full, turn, lift).entries()) {
        covered += seen;
        if (seen && !light[i]) lost++;
      }
    }
    assert.ok(covered > 100_000, `${name} covers ${covered}`);
    assert.ok(lost < covered * OUTLINE.mostLost, `${name} loses ${lost} of ${covered}`);
  }
});

test('thin parts that stay whole lose no triangle', async () => {
  for (const name of CAR_NAMES) {
    const { full, far } = await readBoth(name);
    for (const part of CAR_DETAIL.cars[name].whole) assert.equal(far.parts.get(part)?.length, full.parts.get(part)?.length, `${name} ${part}`);
  }
});
