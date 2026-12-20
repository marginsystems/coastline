import { CITIZEN_SYNC } from '../sim/world/citizen-sync.ts';

const CODEC = { stride: 29, scale: 100, originLimit: 5000, maxShort: 32767, fields: 16, maxId: 65535, maxPaint: 4294967295 } as const;
const shorts = [2, 3, 4, 5, 12, 13, 14, 15] as const;
const bytes = [1, 7, 8, 9, 10] as const;
type Row = readonly number[];

export function packRows(rows: readonly Row[], x: number, z: number): { list: readonly Row[] } | { list: readonly Row[]; packed: (string | number)[] } {
  if (!rows.length || rows.length > CITIZEN_SYNC.maxSnapCount) return { list: rows };
  const ox = Math.round(x), oz = Math.round(z);
  if (![ox, oz].every(n => Number.isSafeInteger(n) && Math.abs(n) <= CODEC.originLimit)) return { list: rows };
  const data = new Uint8Array(CODEC.stride * rows.length);
  const view = new DataView(data.buffer);
  for (const [i, row] of rows.entries()) {
    const p = i * CODEC.stride;
    if (row.length !== CODEC.fields || !row.every(Number.isFinite)) return { list: rows };
    const id = row[0] ?? -1, flags = row[11] ?? -1, paint = row[6] ?? -1;
    if (![id, flags, paint].every(v => Number.isInteger(v) && v >= 0) || id > CODEC.maxId || flags > CODEC.maxId || paint > CODEC.maxPaint) return { list: rows };
    view.setUint16(p, id);
    view.setUint16(p + 2, flags);
    view.setUint32(p + 4, paint);
    for (const [j, k] of bytes.entries()) {
      const value = row[k] ?? -1;
      if (!Number.isInteger(value) || value < 0 || value > 255) return { list: rows };
      view.setUint8(p + 8 + j, value);
    }
    for (const [j, k] of shorts.entries()) {
      const value = Math.round(((row[k] ?? 0) - (k === 2 ? ox : k === 3 ? oz : 0)) * CODEC.scale);
      if (Math.abs(value) > CODEC.maxShort) return { list: rows };
      view.setInt16(p + 13 + 2 * j, value);
    }
  }
  return { list: [], packed: [ox, oz, btoa(String.fromCharCode(...data))] };
}

export function unpackRows(packed: unknown): number[][] | null {
  if (!Array.isArray(packed) || packed.length !== 3) return null;
  const [ox, oz, encoded] = packed;
  if (![ox, oz].every(n => Number.isSafeInteger(n) && Math.abs(n) <= CODEC.originLimit) ||
    typeof encoded !== 'string' || encoded.length > Math.ceil(CITIZEN_SYNC.maxSnapCount * CODEC.stride / 3) * 4) return null;
  let binary: string;
  try { binary = atob(encoded); } catch { return null; }
  if (!binary.length || binary.length % CODEC.stride || binary.length > CITIZEN_SYNC.maxSnapCount * CODEC.stride) return null;
  const view = new DataView(Uint8Array.from(binary, c => c.charCodeAt(0)).buffer);
  return Array.from({ length: binary.length / CODEC.stride }, (_, i) => {
    const p = i * CODEC.stride, row = new Array<number>(CODEC.fields);
    row[0] = view.getUint16(p);
    row[11] = view.getUint16(p + 2);
    row[6] = view.getUint32(p + 4);
    for (const [j, k] of bytes.entries()) row[k] = view.getUint8(p + 8 + j);
    for (const [j, k] of shorts.entries()) row[k] = (view.getInt16(p + 13 + j * 2) + (k === 2 ? ox : k === 3 ? oz : 0) * CODEC.scale) / CODEC.scale;
    return row;
  });
}
