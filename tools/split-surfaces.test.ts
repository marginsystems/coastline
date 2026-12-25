import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { joinKtx2, KTX2 } from '../src/world/ktx2-parts.ts';
import { sharpUrl, surfaceFiles } from '../src/world/surfaces.ts';
import { SPLIT, splitKtx2 } from './split-surfaces.ts';

const wholeOf = (url: string): Uint8Array => joinKtx2(readFileSync(`public/${url}`), readFileSync(`public/${sharpUrl(url)}`));

test('splitting a whole file gives exactly the two parts that ship, and joining them gives it back', () => {
  for (const url of surfaceFiles()) {
    const whole = wholeOf(url), { small, sharp } = splitKtx2(whole, SPLIT.droppedLevels);
    assert.ok(Buffer.from(small).equals(readFileSync(`public/${url}`)), url);
    assert.ok(Buffer.from(sharp).equals(readFileSync(`public/${sharpUrl(url)}`)), url);
    assert.ok(Buffer.from(joinKtx2(small, sharp)).equals(Buffer.from(whole)), url);
  }
});

test('the small file lists one picture per level it kept and keeps its tables', () => {
  const whole = wholeOf('textures/asphalt_diff.ktx2');
  const tables = (bytes: Uint8Array): { images: number; books: Uint8Array } => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), at = Number(view.getBigUint64(KTX2.sgd, true)), length = Number(view.getBigUint64(KTX2.sgdLength, true));
    const books = [4, 8, 12, 16].reduce((sum, field) => sum + view.getUint32(at + field, true), 0);
    return { images: (length - KTX2.basisHeader - books) / KTX2.imageEntry, books: bytes.subarray(at + length - books, at + length) };
  };
  const before = tables(whole), after = tables(splitKtx2(whole, 2).small);
  assert.deepEqual([before.images, after.images], [12, 10]);
  assert.deepEqual(after.books, before.books);
});

test('a file cannot be split past its last level', () => {
  assert.throws(() => splitKtx2(wholeOf('textures/asphalt_diff.ktx2'), 12), /more levels/);
});
