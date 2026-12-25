export const KTX2 = {
  width: 20, height: 24, levels: 40, scheme: 44, dfd: 48, kvd: 56, sgd: 64, sgdLength: 72, index: 80,
  levelEntry: 24, basisLz: 1, basisHeader: 20, imageEntry: 20, sgdAlign: 8,
} as const;

const viewOf = (bytes: Uint8Array): DataView => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

export function levelSpans(bytes: Uint8Array): { readonly offset: number; readonly length: number }[] {
  const view = viewOf(bytes);
  return Array.from({ length: view.getUint32(KTX2.levels, true) }, (_, level) => {
    const at = KTX2.index + level * KTX2.levelEntry;
    return { offset: Number(view.getBigUint64(at, true)), length: Number(view.getBigUint64(at + 8, true)) };
  });
}

const levelsBegin = (bytes: Uint8Array): number => levelSpans(bytes).reduce((least, { offset }) => Math.min(least, offset), bytes.length);

export function joinKtx2(small: Uint8Array, sharp: Uint8Array): Uint8Array<ArrayBuffer> {
  const head = levelsBegin(sharp), shared = small.subarray(levelsBegin(small)), whole = new Uint8Array(sharp.length + shared.length);
  whole.set(sharp.subarray(0, head));
  whole.set(shared, head);
  whole.set(sharp.subarray(head), head + shared.length);
  return whole;
}
