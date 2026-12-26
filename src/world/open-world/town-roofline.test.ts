import assert from 'node:assert/strict';
import test from 'node:test';
import { seededRandom } from '../random.ts';
import { roofline, ROOFLINE, type RooflineBlock } from './town-roofline.ts';

const block = (width: number, depth: number): RooflineBlock => ({ kind: 'shop', x: 40, z: -20, width, depth, height: 8, face: Math.PI / 2, tint: 0x888888 });
const machines = (width: number, depth: number, seed: number): number => roofline(seededRandom(seed), block(width, depth)).filter(({ kind }) => kind === 'metal').length;

test('big roofs carry more machinery than small ones', () => {
  const seeds = Array.from({ length: 12 }, (_, i) => i + 1), total = (width: number, depth: number): number => seeds.reduce((sum, seed) => sum + machines(width, depth, seed), 0);
  assert.ok(total(60, 55) > total(18, 16) * 2);
});

test('roof ducts keep their end boxes clear of everything else', () => {
  const [low] = ROOFLINE.duct.long, { box } = ROOFLINE.duct;
  let ducts = 0;
  for (let seed = 1; seed < 60; seed++) {
    const parts = roofline(seededRandom(seed), { ...block(62, 48), face: 0 }).filter(({ kind }) => kind === 'metal');
    const ends = parts.filter(({ size }) => size.every((side) => side === box));
    const runs = parts.filter(({ size }) => size[1] === ROOFLINE.duct.tall && Math.max(size[0], size[2]) >= low);
    ducts += runs.length;
    for (const end of ends) for (const other of parts) {
      if (runs.includes(other) || other === end) continue;
      const apartX = Math.abs(end.x - other.x) - (end.size[0] + other.size[0]) / 2, apartZ = Math.abs(end.z - other.z) - (end.size[2] + other.size[2]) / 2;
      assert.ok(Math.max(apartX, apartZ) > -1e-6, `seed ${seed}: a duct end meets another fitting`);
    }
  }
  assert.ok(ducts > 20);
});

test('nothing on a roof hangs over its parapet', () => {
  for (let seed = 1; seed < 30; seed++) {
    const { x, z, width, depth, height } = block(62, 48);
    for (const { kind, x: px, z: pz, y, size } of roofline(seededRandom(seed), block(62, 48))) {
      if (kind !== 'metal') continue;
      assert.ok(Math.abs(px - x) + size[2] / 2 <= width / 2 + 1e-6 && Math.abs(pz - z) + size[0] / 2 <= depth / 2 + 1e-6, `seed ${seed}`);
      assert.ok(y + size[1] / 2 > height);
    }
  }
  assert.ok(ROOFLINE.mostFittings > 0);
});
