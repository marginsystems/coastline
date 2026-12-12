import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import type { World } from '../../../sim/world/world.ts';

export const COURT = {
  route: [[9.86, 205.1], [13, 205.1], [19, 205.8], [28, 210], [38, 211.8], [55, 207.1],
    [68, 207.6], [80, 201], [85.5, 188], [82, 174], [79.7, 154], [73.4, 140], [72.7, 134], [72.7, 129.86]],
  width: 1.26, fringe: 0.31, segments: 214, searchStep: 4, precision: 1100,
  mulch: 1.48, spread: 0.98, flare: 0.18, pinch: 0.39, length: 11,
  bounds: [9, 88, 129, 214],
} as const;

export const hasCourt = (world: World) => world.map.id === MALIBU.id;

function makePath() {
  const curve = new THREE.CatmullRomCurve3(COURT.route.map(([x, z]) => new THREE.Vector3(x, 0, z)));
  curve.arcLengthDivisions = COURT.precision;
  const length = curve.getLength();
  const steps = curve.getSpacedPoints(COURT.segments).map(({ x, z }, index) => {
    const t = index / COURT.segments, m = t * length;
    const tangent = curve.getTangentAt(t);
    return { x, z, nx: -tangent.z, nz: tangent.x, m };
  });
  return { length, steps };
}

export const gardenPath = makePath();

export function pathOffset(m: number) {
  const end = Math.min(m, gardenPath.length - m);
  const gate = Math.max(0, 1 - end / COURT.length);
  const half = COURT.width + COURT.flare * gate + 0.045 * Math.sin(0.57 * m);
  const side = (s: number) => {
    const run = 0.56 * Math.cos(m * 0.46 + s * 1.18) + 0.44 * Math.sin(m * 0.17 - s);
    return half + COURT.pinch + (1 - gate) * (COURT.mulch + COURT.spread * run);
  };
  return { half, left: side(-1), right: side(1) };
}

export function onGardenPath(world: World, x: number, z: number, padding = 0): boolean {
  if (!hasCourt(world)) return false;
  const limit = COURT.width + COURT.fringe + padding;
  const [x0, x1, z0, z1] = COURT.bounds;
  if (x < x0 - limit || x > x1 + limit || z < z0 - limit || z > z1 + limit) return false;
  const points = gardenPath.steps;
  for (let i = 0; i < COURT.segments; i += COURT.searchStep) {
    const a = points[i], b = points[Math.min(i + COURT.searchStep, COURT.segments)];
    if (!a || !b) continue;
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
    if ((x - a.x - dx * t) ** 2 + (z - a.z - dz * t) ** 2 < limit * limit) return true;
  }
  return false;
}
