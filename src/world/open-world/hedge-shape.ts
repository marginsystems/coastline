import * as THREE from 'three';
import type { GardenStrip } from '../../../sim/world/neighborhoods.ts';
import type { ShellPoint } from './residence-draft.ts';

export const HEDGE_SHAPE = {
  tint: 0x5d7a3a,
  foot: -0.4,
  step: 1,
  shoulder: 0.13,
  shoulderShare: 0.3,
  sideDip: 0.035,
  topDip: 0.06,
  footShade: 0.3,
  sideShade: 0.98,
  topShade: 1.08,
  patch: [0.84, 1.14],
  dry: [0.16, -0.12],
} as const;

export interface HedgeShell {
  readonly points: readonly ShellPoint[];
  readonly faces: readonly (readonly [number, number, number])[];
}

const scatter = (a: number, b: number, c: number): number => {
  const wave = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
  return wave - Math.floor(wave);
};

export function hedgeShell({ minX, maxX, minZ, maxZ, height }: GardenStrip): HedgeShell {
  const look = HEDGE_SHAPE, alongX = maxX - minX > maxZ - minZ, length = alongX ? maxX - minX : maxZ - minZ, half = (alongX ? maxZ - minZ : maxX - minX) / 2;
  const middle = alongX ? (minZ + maxZ) / 2 : (minX + maxX) / 2, start = alongX ? minX : minZ, round = Math.min(look.shoulder, half * 2 * look.shoulderShare);
  const inner = Math.max(1, Math.round((length - round * 2) / look.step)), base = new THREE.Color(look.tint);
  const rings = [0, ...Array.from({ length: inner + 1 }, (_, i) => round + (length - round * 2) * i / inner), length];
  const points: ShellPoint[] = [], faces: [number, number, number][] = [];
  const place = (run: number, across: number, y: number, normal: readonly [run: number, across: number, up: number], mark: readonly [number, number], shade: number, dry: number): void => {
    const [n, m, up] = normal, size = Math.hypot(n, m, up) || 1, at = start + run, side = middle + across;
    points.push({
      at: alongX ? [at, y, side] : [side, y, at],
      normal: alongX ? [n / size, up / size, m / size] : [m / size, up / size, n / size],
      mark,
      tint: [base.r * shade * (1 + dry * look.dry[0]), base.g * shade, base.b * shade * (1 + dry * look.dry[1])],
    });
  };
  const outline = (run: number, i: number) => {
    const pick = (k: number): number => scatter(start + i, middle, k), end = i === 0 || i === rings.length - 1, tuck = end ? round : 0;
    const top = height - pick(1) * look.topDip - tuck, left = half - pick(2) * look.sideDip - tuck, right = half - pick(3) * look.sideDip - tuck;
    const shade = look.patch[0] + (look.patch[1] - look.patch[0]) * pick(4), lean = i === 0 ? -1 : end ? 1 : 0, bend = round * (1 - Math.SQRT1_2);
    const spots = [
      [-left, look.foot, -1, 0, look.footShade], [-left, top - round, -1, 0.3, look.sideShade], [-left + bend, top - bend, -1, 1, look.topShade], [-left + round, top, -0.3, 1, look.topShade],
      [right - round, top, 0.3, 1, look.topShade], [right - bend, top - bend, 1, 1, look.topShade], [right, top - round, 1, 0.3, look.sideShade], [right, look.foot, 1, 0, look.footShade],
    ] as const;
    return { run, lean, shade, dry: pick(5) * 2 - 1, spots };
  };
  const outlines = rings.map(outline);
  for (const { run, lean, shade, dry, spots } of outlines) {
    let mark = 0, before: readonly [number, number] | null = null;
    for (const [across, y, m, up, tone] of spots) {
      mark += before ? Math.hypot(across - before[0], y - before[1]) : y;
      before = [across, y];
      place(run, across, y, [lean, m, up], [run, mark], tone * shade, dry);
    }
  }
  const stride = 8;
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k + 1 < stride; k++) {
    const p = i * stride + k;
    faces.push([p, p + 1, p + stride], [p + 1, p + stride + 1, p + stride]);
  }
  for (const { run, lean, shade, dry, spots } of outlines) {
    if (lean === 0) continue;
    const first = points.length;
    for (const [across, y, , , tone] of spots) place(run, across, y, [lean, 0, 0], [across, y], tone * shade, dry);
    for (let k = 1; k + 1 < stride; k++) faces.push([first, first + k, first + k + 1]);
  }
  return { points, faces };
}
