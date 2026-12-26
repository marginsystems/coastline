import * as THREE from 'three';
import { rankEven } from '../sea-map.ts';
import { seededRandom } from '../random.ts';

export const BRUSH_LEAVES = {
  size: 128, seed: 913,
  tufts: [[6, 0.5], [13, 0.32], [29, 0.18]],
  bump: 3.4, anisotropy: 4,
} as const;

function tuftHeights(size: number): Float32Array {
  const random = seededRandom(BRUSH_LEAVES.seed), field = new Float32Array(size * size);
  for (const [grid, share] of BRUSH_LEAVES.tufts) {
    const seeds = Float32Array.from({ length: grid * grid * 2 }, random);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const u = i / size * grid + grid, v = j / size * grid + grid, iu = Math.floor(u), iv = Math.floor(v);
      let nearest = Infinity;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const cell = ((iv + dj) % grid * grid + (iu + di) % grid) * 2;
        nearest = Math.min(nearest, Math.hypot(iu + di + (seeds[cell] ?? 0) - u, iv + dj + (seeds[cell + 1] ?? 0) - v));
      }
      field[j * size + i] = (field[j * size + i] ?? 0) + share * (1 - nearest);
    }
  }
  return field;
}

export function leafPixels(size: number = BRUSH_LEAVES.size): Uint8Array<ArrayBuffer> {
  const heights = tuftHeights(size), even = rankEven(heights), pixels = new Uint8Array(size * size * 4);
  const at = (i: number, j: number): number => heights[(j + size) % size * size + (i + size) % size] ?? 0;
  const signed = (value: number): number => Math.round((Math.min(1, Math.max(-1, value)) * 0.5 + 0.5) * 255);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const k = (j * size + i) * 4, share = even[j * size + i] ?? 0;
    pixels[k] = Math.round(share * 255);
    pixels[k + 1] = signed((at(i - 1, j) - at(i + 1, j)) * BRUSH_LEAVES.bump);
    pixels[k + 2] = signed((at(i, j - 1) - at(i, j + 1)) * BRUSH_LEAVES.bump);
    pixels[k + 3] = 255;
  }
  return pixels;
}

let made: THREE.DataTexture | undefined;

export function leafMap(): THREE.DataTexture {
  if (made) return made;
  made = new THREE.DataTexture(leafPixels(), BRUSH_LEAVES.size, BRUSH_LEAVES.size, THREE.RGBAFormat);
  made.name = 'Brush leaf tufts';
  made.wrapS = made.wrapT = THREE.RepeatWrapping;
  made.magFilter = THREE.LinearFilter;
  made.minFilter = THREE.LinearMipmapLinearFilter;
  made.generateMipmaps = true;
  made.anisotropy = BRUSH_LEAVES.anisotropy;
  made.needsUpdate = true;
  return made;
}
