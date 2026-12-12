import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ArchitecturePart as Part } from './town-architecture.ts';
import { bakeWallContacts } from './wall-contact.ts';

const base: Part = { kind: 'wall', x: 40, y: 5, z: -18, size: [26, 10, 16], yaw: 0, tint: 0xffffff };

function sill(quarter: number): Part {
  const yaw = quarter * Math.PI / 2;
  const along = 4, out = (quarter % 2 ? 13 : 8) + 0.22;
  return { ...base, yaw, size: [2.26, 0.16, 0.47], x: base.x + Math.sin(yaw) * out + Math.cos(yaw) * along,
    z: base.z + Math.cos(yaw) * out - Math.sin(yaw) * along };
}

test('each ledge attenuates the correct face below the lip and leaves neighbouring faces clean', () => {
  for (const quarter of [0, 1, 2, 3]) {
    const atlas = bakeWallContacts([base], new Map([[base, [sill(quarter)]]]));
    assert.ok(atlas);
    const { scale, data, side, rects } = atlas;
    function sample(face: number, u: number, y: number) {
      const xStart = (face % 2 ? rects[2] ?? 0 : 0) + 1;
      const yStart = (face >= 2 ? rects[3] ?? 0 : 0) + 1;
      const x = xStart + Math.floor(((face % 2 ? 8 : 13) + u) * scale);
      return data[x + (yStart + Math.floor(y * scale)) * side] ?? 0;
    }
    assert.ok(sample(quarter, 4, 4.84) > sample(quarter, 4, 4.55));
    assert.ok(sample(quarter, 4, 4.55) > 0);
    assert.equal(sample(quarter, 4, 5.4), 0);
    assert.equal(sample(quarter, -4, 4.84), 0);
    for (const face of [0, 1, 2, 3]) if (face !== quarter) assert.equal(sample(face, 4, 4.84), 0);
  }
});

test('detached, moving, planted, glass and interior parts cannot stain a shell', () => {
  const source = sill(0);
  const atrium: Part[] = [{ ...source, planted: true }, { ...source, z: source.z + 1 },
    { ...source, pitch: 0.32 }, { ...source, kind: 'glass' }, { ...source, kind: 'window' },
    { ...source, kind: 'interior' }, { ...source, kind: 'metal' }];
  const skip = { ...base };
  const bake = bakeWallContacts([skip, base], new Map([[base, atrium]]));
  assert.ok(bake);
  assert.equal(bake.data.some(Boolean), false);
  assert.equal(bake.rects[3], 0);
  assert.ok(Number(bake.rects[7]) > 0);
  assert.equal(bakeWallContacts([skip], new Map([[base, [source]]])), null);
});

test('a wide shell can reduce density or fall back without crossing the 4 MiB atlas limit', () => {
  const wide: Part = { ...base, size: [320, 12, 110] };
  const page = bakeWallContacts([wide], new Map([[wide, []]]));
  assert.ok(page && page.scale < 8 && page.data.byteLength <= 4194304);
  const tooWide: Part = { ...wide, size: [3100, 12, 110] };
  assert.equal(bakeWallContacts([tooWide], new Map([[tooWide, []]])), null);
});
