const FNV_OFFSET = 2166136261;
const FNV_PRIME = 16777619;

export interface Hasher {
  num(value: number): void;
  int(value: number): void;
  bool(value: boolean): void;
  str(value: string): void;
  hex(): string;
}

export function createHasher(): Hasher {
  let h = FNV_OFFSET >>> 0;
  const buf = new ArrayBuffer(8);
  const f64 = new Float64Array(buf);
  const u32 = new Uint32Array(buf);
  const mix = (word: number): void => {
    h ^= word & 0xff; h = Math.imul(h, FNV_PRIME) >>> 0;
    h ^= (word >>> 8) & 0xff; h = Math.imul(h, FNV_PRIME) >>> 0;
    h ^= (word >>> 16) & 0xff; h = Math.imul(h, FNV_PRIME) >>> 0;
    h ^= (word >>> 24) & 0xff; h = Math.imul(h, FNV_PRIME) >>> 0;
  };
  return {
    num(value) {
      f64[0] = value === 0 ? 0 : value;
      mix(u32[0] ?? 0);
      mix(u32[1] ?? 0);
    },
    int(value) { mix(value | 0); },
    bool(value) { mix(value ? 1 : 0); },
    str(value) {
      mix(value.length);
      for (let i = 0; i < value.length; i++) mix(value.charCodeAt(i));
    },
    hex() { return h.toString(16).padStart(8, '0'); },
  };
}
