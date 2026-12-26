import * as THREE from 'three';
import { clamp, smoothstep } from '../../sim/math.ts';
import type { CarVisual } from './car-model.ts';

export const ROAD_WAVES = {
  size: 288, pitch: 0.06, shift: 12, margin: 1.4,
  step: 1 / 48, maxFrame: 0.1, rest: 2.6,
  speed: 1.12, decay: 2.7, refill: 2.15,
  tyreRadius: 0.186, tread: 0.105, tyrePower: 0.62,
  footRadius: 0.175, footPower: 0.88,
  rolling: [0.4, 12], maxHeight: 0.32, cover: 0.5, water: 0.02,
  discontinuity: 0.55, speedMargin: 1.65,
  tilt: 0.11, drawdown: 0.74, slopeFade: [0.045, 0.23],
} as const;

const W = ROAD_WAVES;
const N = W.size;
const interior = new THREE.Box2(new THREE.Vector2(1, 1), new THREE.Vector2(N - 2, N - 2));
const courant = (W.speed * W.step / W.pitch) ** 2;
const velocityDecay = Math.exp(-W.decay * W.step);
const refill = Math.exp(-W.refill * W.step);

type WheelSource = Pick<CarVisual, 'wheels' | 'localToWorld'>;

function shiftGrid(grid: Float32Array, dx: number, dz: number): void {
  const rows = dz * N;
  if (rows > 0) grid.copyWithin(0, rows).fill(0, grid.length - rows);
  if (rows < 0) grid.copyWithin(-rows, 0).fill(0, 0, -rows);
  grid.fill(0, 0, N);
  grid.fill(0, grid.length - N);
  for (let row = N; row < grid.length - N; row += N) {
    const end = row + N;
    if (dx > 0) grid.copyWithin(row, row + dx, end).fill(0, end - dx, end);
    else if (dx < 0) grid.copyWithin(row - dx, row, end + dx).fill(0, row, row - dx);
    grid[row] = grid[end - 1] = 0;
  }
}

export class RoadWaves {
  private height = new Float32Array(N * N);
  private previous = new Float32Array(N * N);
  private film = new Float32Array(N * N);
  private readonly activeCells = new THREE.Box2();
  private readonly cell = new THREE.Vector2();
  private dirty = false;
  private since = 0;
  private remaining = 0;
  private left = 0;
  private bottom = 0;
  private id: number | null = null;
  private source: WheelSource | null = null;
  private tracks: THREE.Vector3[] = [];
  private readonly hit = new THREE.Vector3();
  private readonly data = new Uint8Array(N * N * 2);
  readonly texture = new THREE.DataTexture(this.data, N, N, THREE.RGFormat);
  readonly region = new THREE.Vector3();

  constructor() {
    this.texture.name = 'Road water height and displaced film';
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
  }

  private clear(): void {
    this.remaining = this.since = 0;
    this.height.fill(0);
    this.previous.fill(0);
    this.film.fill(0);
    this.activeCells.makeEmpty();
    this.region.z = 0;
    this.dirty = false;
  }

  private solve(): void {
    const h = this.height, next = this.previous;
    const { min, max } = this.activeCells.expandByScalar(1).intersect(interior);
    for (let z = min.y; z <= max.y; z++) {
      const end = z * N + max.x;
      for (let i = z * N + min.x; i <= end; i++) {
        const y = h[i] ?? 0;
        const laplace = (h[i - 1] ?? 0) + (h[i + 1] ?? 0) + (h[i - N] ?? 0) + (h[i + N] ?? 0) - 4 * y;
        next[i] = y + (y - (next[i] ?? 0)) * velocityDecay + courant * laplace;
        this.film[i] = (this.film[i] ?? 0) * refill;
      }
    }
    this.previous = h;
    this.height = next;
    this.dirty = true;
  }

  begin(x: number, z: number, dt: number, water: number, id: number | null): boolean {
    const wet = water > W.water;
    if (id === null || id !== this.id || !wet) this.source = null;
    this.id = id;
    const left = Math.round(x / W.pitch) - N / 2, bottom = Math.round(z / W.pitch) - N / 2;
    const dx = left - this.left, dz = bottom - this.bottom;
    const moved = Math.max(Math.abs(dx), Math.abs(dz));
    if (this.remaining > 0) {
      const elapsed = clamp(dt, 0, W.maxFrame);
      this.remaining -= elapsed;
      if (!wet || this.remaining <= 0 || moved >= N) {
        this.clear();
        this.source = null;
      } else {
        if (moved >= W.shift) {
          shiftGrid(this.previous, dx, dz);
          shiftGrid(this.height, dx, dz);
          shiftGrid(this.film, dx, dz);
          this.activeCells.translate(this.cell.set(-dx, -dz)).intersect(interior);
          this.dirty = true;
        }
        this.since += elapsed;
        while (this.since >= W.step) {
          this.solve();
          this.since -= W.step;
        }
      }
    }
    if (!this.remaining || moved >= W.shift) {
      this.left = left;
      this.bottom = bottom;
    }
    return wet;
  }

  private press(x: number, z: number, power: number, foot: boolean): void {
    const radius = foot ? W.footRadius : W.tyreRadius;
    const cx = x / W.pitch - this.left - 0.5, cz = z / W.pitch - this.bottom - 0.5;
    const cells = radius / W.pitch;
    const zStart = Math.max(1, Math.ceil(cz - cells)), xStart = Math.max(1, Math.ceil(cx - cells));
    const zEnd = Math.min(N - 2, Math.floor(cz + cells)), xEnd = Math.min(N - 2, Math.floor(cx + cells));
    if (xStart <= xEnd && zStart <= zEnd) {
      this.activeCells.expandByPoint(this.cell.set(xStart, zStart));
      this.activeCells.expandByPoint(this.cell.set(xEnd, zEnd));
    }
    for (let j = zStart; j <= zEnd; j++) {
      for (let i = xStart; i <= xEnd; i++) {
        const d2 = ((i - cx) ** 2 + (j - cz) ** 2) / (cells * cells);
        if (d2 >= 1) continue;
        const k = j * N + i;
        const pressure = power * (1 - d2) ** 2;
        const y = Math.min(this.height[k] ?? 0, -pressure);
        this.height[k] = this.previous[k] = y;
        const swept = foot ? pressure : power * (1 - smoothstep((W.tread / radius) ** 2, 1, d2));
        this.film[k] = Math.max(this.film[k] ?? 0, swept);
      }
    }
    this.remaining = W.rest;
    this.dirty = true;
  }

  foot(point: THREE.Vector3): void {
    if (Math.abs(point.y) <= W.maxHeight) this.press(point.x, point.z, W.footPower, true);
  }

  drive(visual: WheelSource, speed: number, dt: number): void {
    const power = W.tyrePower * smoothstep(...W.rolling, speed);
    const maxStep = W.discontinuity + speed * W.speedMargin * clamp(dt, 0, W.maxFrame);
    for (let i = 0; i < visual.wheels.length; i++) {
      const w = visual.wheels[i];
      if (!w) continue;
      const last = this.tracks[i] ??= new THREE.Vector3();
      const hit = this.hit;
      visual.localToWorld(w.x, 0, w.z, hit);
      if (power && this.source === visual && Math.abs(hit.y) <= W.maxHeight && Math.abs(last.y) <= W.maxHeight) {
        const dx = hit.x - last.x, dz = hit.z - last.z;
        const length = Math.hypot(dx, dz);
        if (length > 0 && length <= maxStep) {
          const n = Math.ceil(length / W.pitch);
          for (let j = 1; j <= n; j++) this.press(last.x + dx * j / n, last.z + dz * j / n, power, false);
        }
      }
      last.copy(hit);
    }
    this.source = visual;
  }

  publish(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.region.set(this.left * W.pitch, this.bottom * W.pitch, 1 / (N * W.pitch));
    for (let i = 0; i < N * N; i++) {
      this.data[2 * i] = clamp(128.5 + (this.height[i] ?? 0) * 127, 0, 255);
      this.data[2 * i + 1] = (this.film[i] ?? 0) * 255 + 0.5;
    }
    this.texture.needsUpdate = true;
  }
}
