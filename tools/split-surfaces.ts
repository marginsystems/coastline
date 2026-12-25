import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { KTX2, levelSpans } from '../src/world/ktx2-parts.ts';
import { mapKind } from './encode-surfaces.ts';

export const SPLIT = { droppedLevels: 1, folder: 'sharp' } as const;

const upTo = (value: number, step: number): number => Math.ceil(value / step) * step;

export function splitKtx2(whole: Uint8Array, dropped: number): { readonly small: Uint8Array; readonly sharp: Uint8Array } {
  const view = new DataView(whole.buffer, whole.byteOffset, whole.byteLength), spans = levelSpans(whole);
  const kept = spans.slice(dropped), smallest = spans.at(-1), largest = kept[0];
  if (view.getUint32(KTX2.scheme, true) !== KTX2.basisLz || !smallest || !largest) throw new Error('Only BasisLZ files with more levels than the ones to drop can be split');
  const head = smallest.offset, cut = largest.offset + largest.length;
  const dfdAt = view.getUint32(KTX2.dfd, true), kvdEnd = view.getUint32(KTX2.kvd, true) + view.getUint32(KTX2.kvd + 4, true);
  const sgdAt = Number(view.getBigUint64(KTX2.sgd, true)), sgdLength = Number(view.getBigUint64(KTX2.sgdLength, true));
  const moved = dropped * KTX2.levelEntry, gone = dropped * KTX2.imageEntry;
  const smallSgdAt = upTo(kvdEnd - moved, KTX2.sgdAlign), smallHead = smallSgdAt + sgdLength - gone;
  const small = new Uint8Array(smallHead + cut - head), out = new DataView(small.buffer);
  small.set(whole.subarray(0, KTX2.index));
  small.set(whole.subarray(dfdAt, kvdEnd), dfdAt - moved);
  small.set(whole.subarray(sgdAt, sgdAt + KTX2.basisHeader), smallSgdAt);
  small.set(whole.subarray(sgdAt + KTX2.basisHeader + gone, sgdAt + sgdLength), smallSgdAt + KTX2.basisHeader);
  small.set(whole.subarray(head, cut), smallHead);
  for (const side of [KTX2.width, KTX2.height]) out.setUint32(side, Math.max(1, view.getUint32(side, true) >> dropped), true);
  out.setUint32(KTX2.levels, kept.length, true);
  for (const at of [KTX2.dfd, KTX2.kvd]) out.setUint32(at, view.getUint32(at, true) - moved, true);
  out.setBigUint64(KTX2.sgd, BigInt(smallSgdAt), true);
  out.setBigUint64(KTX2.sgdLength, BigInt(sgdLength - gone), true);
  kept.forEach(({ offset, length }, level) => {
    const at = KTX2.index + level * KTX2.levelEntry;
    out.setBigUint64(at, BigInt(offset - head + smallHead), true);
    out.setBigUint64(at + 8, BigInt(length), true);
  });
  const sharp = new Uint8Array(head + whole.length - cut);
  sharp.set(whole.subarray(0, head));
  sharp.set(whole.subarray(cut), head);
  return { small, sharp };
}

async function main(): Promise<void> {
  const [sourceDir, outputDir] = process.argv.slice(2);
  if (!sourceDir || !outputDir) throw new Error('Usage: node tools/split-surfaces.ts FULL_KTX2_DIR public/textures');
  await mkdir(join(resolve(outputDir), SPLIT.folder), { recursive: true });
  for (const file of (await readdir(sourceDir)).filter((name) => extname(name) === '.ktx2').sort()) {
    mapKind(file);
    const { small, sharp } = splitKtx2(await readFile(join(resolve(sourceDir), file)), SPLIT.droppedLevels);
    await writeFile(join(resolve(outputDir), file), small);
    await writeFile(join(resolve(outputDir), SPLIT.folder, `${basename(file, '.ktx2')}.bin`), sharp);
  }
}

if (process.argv[1] === import.meta.filename) await main();
