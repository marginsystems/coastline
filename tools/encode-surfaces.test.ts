import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeArgs, mapKind } from './encode-surfaces.ts';

test('names choose the map kind', () => {
  assert.equal(mapKind('/a/asphalt_diff.jpg'), 'diff');
  assert.equal(mapKind('asphalt_nor_gl.png'), 'nor_gl');
  assert.equal(mapKind('asphalt_rough.jpg'), 'rough');
  assert.throws(() => mapKind('asphalt_disp.png'));
});

test('colour maps stay sRGB while normal and roughness maps encode linear', () => {
  assert.ok(!encodeArgs('a_diff.jpg', 'a_diff.ktx2').includes('-linear'));
  assert.deepEqual(encodeArgs('a_nor_gl.jpg', 'o.ktx2').filter(arg => arg.startsWith('-') && ['-linear', '-normal_map', '-mip_renorm'].includes(arg)), ['-linear', '-normal_map', '-mip_renorm']);
  assert.ok(encodeArgs('a_rough.jpg', 'o.ktx2').includes('-linear'));
  assert.ok(!encodeArgs('a_rough.jpg', 'o.ktx2').includes('-normal_map'));
});

test('every map is flipped to a lower-left origin with a full mip chain', () => {
  for (const kind of ['diff', 'nor_gl', 'rough']) {
    const args = encodeArgs(`a_${kind}.jpg`, 'o.ktx2');
    for (const flag of ['-ktx2', '-mipmap', '-y_flip']) assert.ok(args.includes(flag), `${kind} ${flag}`);
  }
});
