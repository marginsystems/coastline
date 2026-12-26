import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createRng } from '../sim/rng.ts';

const TILE = {
  size: 1024,
  millimetres: 550,
  paintSeed: 58327,
  rainSeed: 16417,
  peel: [[431, 0.54], [113, 2.4], [37, 5.2]],
  grain: 0.37,
  tint: 210,
  tintGrain: 27,
  tintPeel: 1.8,
  roughGrain: 57,
  roughPeel: 6,
  drops: [[3200, 0.9, 2.8], [1080, 3, 10], [68, 10, 14]],
  trails: 14,
  trailLength: [42, 124],
  trailWidth: 0.31,
  drift: 0.36,
  stretch: [0.95, 1.17],
  curvature: 0.9,
} as const;

const N = TILE.size;
const pixel = (x: number, y: number) => ((y + N) % N) * N + (x + N) % N;
const smooth = (t: number) => t * t * (3 - 2 * t);
const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const signed = (v: number) => byte(128 + 127 * v);

export function paintFlakes(): Buffer {
  const random = createRng(TILE.paintSeed);
  const peel = new Float32Array(N * N);
  for (const [cells, height] of TILE.peel) {
    const knots = Float32Array.from({ length: cells * cells }, () => random.range(-height, height));
    const at = (x: number, y: number) => knots[(y % cells) * cells + x % cells] ?? 0;
    for (let y = 0; y < N; y++) {
      const j = Math.floor(y * cells / N);
      const v = smooth(y * cells / N - j);
      for (let x = 0; x < N; x++) {
        const i = Math.floor(x * cells / N);
        const u = smooth(x * cells / N - i);
        const lower = (1 - u) * at(i, j) + u * at(i + 1, j);
        const upper = (1 - u) * at(i, j + 1) + u * at(i + 1, j + 1);
        const k = y * N + x;
        peel[k] = (peel[k] ?? 0) + (1 - v) * lower + v * upper;
      }
    }
  }
  const heightAt = (x: number, y: number) => peel[pixel(x, y)] ?? 0;
  const data = Buffer.alloc(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = 4 * (y * N + x);
      const dx = (heightAt(x - 1, y) - heightAt(x + 1, y)) / 2 + random.range(-TILE.grain, TILE.grain);
      const dy = (heightAt(x, y - 1) - heightAt(x, y + 1)) / 2 + random.range(-TILE.grain, TILE.grain);
      const length = Math.sqrt(1 + dx * dx + dy * dy);
      const flake = random.range(-1, 1);
      data[i] = signed(dx / length);
      data[i + 1] = signed(dy / length);
      data[i + 2] = byte(128 + TILE.roughPeel * heightAt(x, y) - TILE.roughGrain * flake);
      data[i + 3] = byte(TILE.tint - TILE.tintPeel * heightAt(x, y) + TILE.tintGrain * flake);
    }
  }
  return data;
}

export function paintRain(): Buffer {
  const random = createRng(TILE.rainSeed);
  const data = Buffer.alloc(N * N * 4, Buffer.from([128, 128, 0, 255]));
  const depth = new Float32Array(N * N);
  function bead(cx: number, cy: number, r: number, stretch: number): void {
    const ry = r * stretch;
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const u = (x - cx) / r;
        const v = (y - cy) / ry;
        const radius = Math.sqrt(u * u + v * v);
        const edge = (1 - radius) * r + 0.5;
        if (edge <= 0) continue;
        const k = pixel(x, y);
        const height = edge * (1 + radius);
        if (height <= (depth[k] ?? 0)) continue;
        depth[k] = height;
        const coverage = Math.min(1, edge);
        const slope = TILE.curvature * coverage / Math.max(1, radius, 1 / stretch);
        data[k * 4] = signed(u * slope);
        data[k * 4 + 1] = signed(v * slope / stretch);
        data[k * 4 + 2] = byte(255 * coverage);
      }
    }
  }
  for (const [count, low, high] of TILE.drops) {
    for (let i = 0; i < count; i++) {
      const x = random.next() * N;
      const y = random.next() * N;
      const r = random.range(low, high) * N / (2 * TILE.millimetres);
      bead(x, y, r, random.range(...TILE.stretch));
      if (high > 10 && i < TILE.trails) {
        const length = random.range(...TILE.trailLength);
        const drift = random.range(-TILE.drift, TILE.drift) * r;
        for (let d = 1; d < length; d++) {
          const t = d / length;
          const width = r * TILE.trailWidth * (1 - t * t);
          bead(x + drift * Math.sin(t * Math.PI), y + d, width, 2);
        }
      }
    }
  }
  return data;
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) {
  const layers = Buffer.concat([paintFlakes(), paintRain()]);
  writeFileSync('public/textures/car-finish.bin', gzipSync(layers));
}
