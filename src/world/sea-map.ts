import * as THREE from 'three';
import { mulberry32 } from '../../sim/rng.ts';

export const SEA_MAP = {
  size: 256,
  seed: 1971,
  waves: 72,
  waveNumbers: [2, 46],
  waveFalloff: 1.35,
  windSpread: 1.5,
  slopeSpread: 0.33,
  webs: [[9, 0.6], [23, 0.4]],
  webWarp: 0.045,
  patchGrids: [[3, 0.5], [7, 0.3], [17, 0.2]],
  sineSteps: 4096,
  rankBins: 4096,
  anisotropy: 16,
} as const;

const TAU = Math.PI * 2;

export function rankEven(field: Float32Array): Float32Array {
  const bins = SEA_MAP.rankBins, low = field.reduce((least, v) => Math.min(least, v), Infinity), high = field.reduce((most, v) => Math.max(most, v), -Infinity);
  const gain = (bins - 1) / Math.max(high - low, 1e-9), below = new Float32Array(bins + 1), bin = (v: number): number => Math.floor((v - low) * gain);
  for (const v of field) below[bin(v) + 1] = (below[bin(v) + 1] ?? 0) + 1;
  for (let i = 1; i <= bins; i++) below[i] = (below[i] ?? 0) + (below[i - 1] ?? 0);
  return field.map((v) => ((below[bin(v)] ?? 0) + (below[bin(v) + 1] ?? 0)) / 2 / field.length);
}

export function seaSlopes(random: () => number, size: number): { readonly x: Float32Array; readonly z: Float32Array } {
  const look = SEA_MAP, x = new Float32Array(size * size), z = new Float32Array(size * size);
  const sine = Float32Array.from({ length: look.sineSteps }, (_, i) => Math.sin(i / look.sineSteps * TAU)), wrap = look.sineSteps - 1, step = look.sineSteps / size;
  const [low, high] = look.waveNumbers;
  for (let w = 0; w < look.waves; w++) {
    const number = low * (high / low) ** ((w + random()) / look.waves), heading = Math.PI / 2 + (random() + random() - 1) * look.windSpread;
    const kx = Math.round(number * Math.cos(heading)), kz = Math.round(number * Math.sin(heading)), length = Math.hypot(kx, kz);
    if (length === 0) continue;
    const slope = length ** (1 - look.waveFalloff), phase = Math.floor(random() * look.sineSteps), ax = slope * kx / length, az = slope * kz / length;
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const s = sine[(phase + (kx * i + kz * j) * step) & wrap] ?? 0, k = j * size + i;
      x[k] = (x[k] ?? 0) + ax * s;
      z[k] = (z[k] ?? 0) + az * s;
    }
  }
  const spread = Math.sqrt((x.reduce((sum, v) => sum + v * v, 0) + z.reduce((sum, v) => sum + v * v, 0)) / x.length), gain = look.slopeSpread / spread;
  return { x: x.map((v) => v * gain), z: z.map((v) => v * gain) };
}

function patches(random: () => number, size: number): Float32Array {
  const field = new Float32Array(size * size);
  for (const [grid, share] of SEA_MAP.patchGrids) {
    const lattice = Float32Array.from({ length: grid * grid }, random), at = (i: number, j: number): number => lattice[(j % grid) * grid + i % grid] ?? 0;
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const u = i / size * grid, v = j / size * grid, iu = Math.floor(u), iv = Math.floor(v), fu = u - iu, fv = v - iv;
      const su = fu * fu * (3 - 2 * fu), sv = fv * fv * (3 - 2 * fv), near = at(iu, iv) * (1 - su) + at(iu + 1, iv) * su, far = at(iu, iv + 1) * (1 - su) + at(iu + 1, iv + 1) * su;
      field[j * size + i] = (field[j * size + i] ?? 0) + share * (near * (1 - sv) + far * sv);
    }
  }
  return field;
}

function foamWeb(random: () => number, size: number): Float32Array {
  const field = new Float32Array(size * size), bendX = patches(random, size), bendZ = patches(random, size);
  for (const [grid, share] of SEA_MAP.webs) {
    const seeds = Float32Array.from({ length: grid * grid * 2 }, random);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const k = j * size + i, u = (i / size + ((bendX[k] ?? 0) - 0.5) * SEA_MAP.webWarp + 1) * grid, v = (j / size + ((bendZ[k] ?? 0) - 0.5) * SEA_MAP.webWarp + 1) * grid;
      const iu = Math.floor(u), iv = Math.floor(v);
      let first = Infinity, second = Infinity;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const cell = (((iv + dj) % grid) * grid + (iu + di) % grid) * 2, reach = Math.hypot(iu + di + (seeds[cell] ?? 0) - u, iv + dj + (seeds[cell + 1] ?? 0) - v);
        if (reach < first) { second = first; first = reach; } else if (reach < second) second = reach;
      }
      field[k] = (field[k] ?? 0) - share * (second - first);
    }
  }
  return field;
}

export function seaMapPixels(size: number = SEA_MAP.size): Uint8Array<ArrayBuffer> {
  const random = mulberry32(SEA_MAP.seed), slopes = seaSlopes(random, size), web = rankEven(foamWeb(random, size)), patch = rankEven(patches(random, size));
  const pixels = new Uint8Array(size * size * 4), signed = (value: number): number => Math.round((Math.min(1, Math.max(-1, value)) * 0.5 + 0.5) * 255);
  for (let k = 0; k < size * size; k++) {
    pixels[k * 4] = signed(slopes.x[k] ?? 0);
    pixels[k * 4 + 1] = signed(slopes.z[k] ?? 0);
    pixels[k * 4 + 2] = Math.round((web[k] ?? 0) * 255);
    pixels[k * 4 + 3] = Math.round((patch[k] ?? 0) * 255);
  }
  return pixels;
}

let made: THREE.DataTexture | undefined;

export function seaMap(): THREE.DataTexture {
  if (made) return made;
  const texture = new THREE.DataTexture(seaMapPixels(), SEA_MAP.size, SEA_MAP.size, THREE.RGBAFormat);
  texture.name = 'Sea slopes, foam web and wind patches';
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = SEA_MAP.anisotropy;
  texture.needsUpdate = true;
  made = texture;
  return texture;
}
