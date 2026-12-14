import assert from 'node:assert/strict';
import test from 'node:test';
import { MALIBU } from '../../sim/world/malibu.ts';
import { buildWorld } from '../../sim/world/world.ts';
import { planShopStreet, faceToWorld } from '../../sim/world/shopfronts.ts';
import { SHOP_CATALOG, type ShopSpec } from '../../sim/world/shop-catalog.ts';
import { signCentre, storefrontSign } from '../world/open-world/shop-signs.ts';
import { ATLAS_TILE } from '../world/open-world/shop-room-tiles.ts';
import { reflectionCells, REFLECTED_SHOPS } from './street-reflections.ts';

test('the local glass atlas fits all Malibu facades without truncation', () => {
  const { texture, overflow } = reflectionCells(buildWorld(MALIBU).blocks);
  assert.equal(overflow, 0);
  assert.ok(texture.image.width <= 4096 && texture.image.height <= 4096);
  assert.ok(texture.image.data);
  assert.ok(texture.image.data.byteLength <= 4 * 1024 * 1024);
  texture.dispose();
});

test('a home reflects only its main body and only from nearby', () => {
  const home = { minX: -5, minZ: -5, maxX: 5, maxZ: 5, height: 6, tone: 0.5, kind: 'house' } as const;
  const main = reflectionCells([{ ...home, residence: { style: 'ranch', part: 'main' } }]);
  const wing = reflectionCells([{ ...home, residence: { style: 'ranch', part: 'garage' } }]);
  const plain = reflectionCells([home]);
  const filled = ({ texture }: { texture: typeof main.texture }): number => Array.from(texture.image.data ?? []).filter((value) => value === 6).length;
  assert.equal(filled(wing), 0);
  assert.ok(filled(main) > 0 && filled(main) < filled(plain) / 2);
  for (const { texture } of [main, wing, plain]) texture.dispose();
});

test('a facade crossing zero appears on both sides of its street cell with adjacent style data', () => {
  const { texture } = reflectionCells([{ minX: -14, minZ: -14, maxX: 14, maxZ: 14, height: 17, tone: 0.25, kind: 'tower' }]);
  const { data, width, height } = texture.image;
  assert.ok(data);
  for (const row of [2, height - 3]) {
    const offset = (row * width + Math.floor(width / 7) * 3) * 4;
    assert.deepEqual(Array.from(data.slice(offset, offset + 8)), [-14, -14, 14, 14, 17, 0.25, 1, 1]);
    assert.equal(data[offset + 12], 0);
  }
  texture.dispose();
});

test('each shop reflects on its own side of the block with the correct sign, canvas and doorway', () => {
  const { samples, channels, door } = REFLECTED_SHOPS;
  const world = buildWorld(MALIBU);
  const street = planShopStreet(world);
  const { texture, rows, overflow } = reflectionCells(world.blocks, street);
  const { data, width, height } = texture.image;
  assert.ok(data && height > rows);
  assert.equal(overflow, 0);
  assert.ok(data.byteLength <= 4 * 1024 * 1024);
  const headers = new Map<string, number>();
  for (let i = 0; i < rows * width * channels; i += 2 * channels) {
    const address = Math.abs(data[i + 7] ?? 0);
    if (address <= 1) continue;
    assert.ok(address >= rows * width);
    headers.set(Array.from(data.slice(i, i + 4)).join(','), address);
  }
  assert.equal(headers.size, street.faces.size);
  for (const [block, faces] of street.faces) {
    const header = headers.get([block.minX, block.minZ, block.maxX, block.maxZ].map(Math.fround).join(','));
    assert.ok(header);
    for (const units of faces.values()) {
      for (const unit of units) {
        const { face } = unit;
        const x = (block.minX + block.maxX) / 2;
        const z = (block.minZ + block.maxZ) / 2;
        const axis = face.x > x + 1 ? 0 : face.x < x - 1 ? 1 : face.z > z ? 2 : 3;
        const strip: number | undefined = data[header * channels + axis];
        assert.ok(strip);
        const sample = (u: number): number => {
          const p = faceToWorld(face, u, 0);
          const distance = [z - p.z, p.z - z, p.x - x, x - p.x][axis] ?? 0;
          const span = axis < 2 ? block.maxZ - block.minZ : block.maxX - block.minX;
          return channels * (strip + Math.floor((distance / span + 0.5) * samples));
        };
        const offset = sample(unit.u);
        const style: number | undefined = data[offset];
        assert.ok(style);
        const spec: ShopSpec = SHOP_CATALOG[unit.type];
        assert.equal(data[style * channels], spec.fascia);
        assert.equal(data[style * channels + 1], spec.awning[0]);
        assert.equal(data[(style + 1) * channels], unit.signIndex);
        const code = data[(style + 1) * channels + 2] ?? NaN;
        const room = Math.floor(code);
        assert.equal(room, ATLAS_TILE[unit.type]);
        const sign = unit.u + (code - room - 0.5) * unit.width;
        assert.ok(Math.abs(sign - signCentre(unit, storefrontSign(unit.width)[0])) < 0.001);
        assert.equal(data[offset + 2], Math.fround(unit.u));
        assert.equal((data[offset + 3] ?? 0) < 0, spec.awningStyle === 'overhang');
        for (const bay of unit.bays) {
          if (bay.door) assert.equal(data[sample(bay.door.u) + 1], Math.fround(door));
          if (bay.vitrine) assert.ok((data[sample(bay.vitrine.u) + 1] ?? 0) > door);
        }
      }
    }
  }
  texture.dispose();
});
