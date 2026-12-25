import * as THREE from 'three';
import { YARD_SHAPES, type YardKind } from '../../../sim/world/yard-life.ts';
import { createDraft, type Draft, type Skin, type Spot } from './residence-draft.ts';

export const YARD_FORM = {
  smallest: 1e-9,
  steel: 0x6f7477,
  dark: 0x2c2f31,
  chrome: 0xb4b9bb,
  timber: 0x9a7350,
  paleTimber: 0xb8946a,
  white: 0xece8de,
  soil: 0x3d2c20,
  ash: 0x2b2725,
  stone: 0x9b9184,
  leaf: 0x5f8a3a,
  paleLeaf: 0x86a84a,
  tomato: 0xc23a26,
  rope: 0xc9b48c,
  linen: [0xf0ece2, 0x8fb0c4, 0xe6d3a8, 0xc77b62, 0xf0ece2, 0x7f9a86],
  umbrella: { height: 2.62, reach: 1.42, hem: 2.1, shoulder: 0.78, crown: 2.44, sides: 8, lining: 0.03 },
  chairReach: 1.1,
  loungeReach: 1.65,
} as const;

const F = YARD_FORM, TAU = Math.PI * 2;
const plain = (tint: number): Skin => ({ skin: 'plain', tint });
const paint: Skin = { skin: 'plain', coat: 'wall' };
const accent: Skin = { skin: 'plain', coat: 'accent' };
const plank = (tint: number): Skin => ({ skin: 'plank', tint });

export type Stand = (x: number, y: number, z: number) => Spot;

export const standAt = (u: number, w: number, turn = 0): Stand => {
  const c = Math.cos(turn), s = Math.sin(turn);
  return (x, y, z) => [u + x * c + z * s, y, w - x * s + z * c];
};

const upright = standAt(0, 0);

type Range = readonly [from: number, to: number];

export function block(draft: Draft, at: Stand, [x0, x1]: Range, [y0, y1]: Range, [z0, z1]: Range, style: Skin): void {
  const face = (a: Spot, b: Spot, c: Spot, d: Spot, wide: number, tall: number, foot: number): void =>
    draft.quad([a, b, c, d], [[0, foot], [wide, foot], [wide, foot + tall], [0, foot + tall]], style);
  face(at(x0, y0, z1), at(x1, y0, z1), at(x1, y1, z1), at(x0, y1, z1), x1 - x0, y1 - y0, y0);
  face(at(x1, y0, z0), at(x0, y0, z0), at(x0, y1, z0), at(x1, y1, z0), x1 - x0, y1 - y0, y0);
  face(at(x1, y0, z1), at(x1, y0, z0), at(x1, y1, z0), at(x1, y1, z1), z1 - z0, y1 - y0, y0);
  face(at(x0, y0, z0), at(x0, y0, z1), at(x0, y1, z1), at(x0, y1, z0), z1 - z0, y1 - y0, y0);
  face(at(x0, y1, z1), at(x1, y1, z1), at(x1, y1, z0), at(x0, y1, z0), x1 - x0, z1 - z0, 0);
  if (y0 > 0.02) face(at(x0, y0, z0), at(x1, y0, z0), at(x1, y0, z1), at(x0, y0, z1), x1 - x0, z1 - z0, 0);
}

export function bar(draft: Draft, from: Spot, to: Spot, size: number, style: Skin): void {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), along = b.clone().sub(a), length = along.length();
  along.normalize();
  const side = new THREE.Vector3(0, 1, 0).cross(along);
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
  side.normalize().multiplyScalar(size / 2);
  const over = along.clone().cross(side);
  const corner = (end: THREE.Vector3, i: number): Spot => {
    const [s, o] = [[-1, -1], [1, -1], [1, 1], [-1, 1]][i % 4] ?? [0, 0];
    return [end.x + side.x * (s ?? 0) + over.x * (o ?? 0), end.y + side.y * (s ?? 0) + over.y * (o ?? 0), end.z + side.z * (s ?? 0) + over.z * (o ?? 0)];
  };
  for (let i = 0; i < 4; i++) draft.quad([corner(a, i), corner(a, i + 1), corner(b, i + 1), corner(b, i)], [[0, 0], [0, size], [length, size], [length, 0]], style);
  draft.quad([corner(b, 0), corner(b, 1), corner(b, 2), corner(b, 3)], [[0, 0], [size, 0], [size, size], [0, size]], style);
  draft.quad([corner(a, 3), corner(a, 2), corner(a, 1), corner(a, 0)], [[0, 0], [size, 0], [size, size], [0, size]], style);
}

export function lathe(draft: Draft, at: Stand, profile: readonly (readonly [radius: number, y: number])[], sides: number, style: Skin): void {
  let run = 0;
  for (let k = 1; k < profile.length; k++) {
    const [r0, y0] = profile[k - 1] ?? [0, 0], [r1, y1] = profile[k] ?? [0, 0], step = Math.hypot(r1 - r0, y1 - y0), wide = Math.max(r0, r1) * TAU / sides;
    for (let i = 0; i < sides; i++) {
      const a = (i + 1) / sides * TAU, b = i / sides * TAU;
      const spot = (r: number, y: number, turn: number): Spot => at(Math.cos(turn) * r, y, Math.sin(turn) * r);
      draft.quad([spot(r0, y0, a), spot(r0, y0, b), spot(r1, y1, b), spot(r1, y1, a)], [[i * wide, run], [(i + 1) * wide, run], [(i + 1) * wide, run + step], [i * wide, run + step]], style);
    }
    run += step;
  }
}

function sheetOf(draft: Draft, spots: readonly [Spot, Spot, Spot, Spot], style: Skin): void {
  const [a, b, c, d] = spots;
  draft.quad([a, b, c, d], [[0, 0], [1, 0], [1, 1], [0, 1]], style);
  draft.quad([b, a, d, c], [[1, 0], [0, 0], [0, 1], [1, 1]], style);
}

function gardenChair(draft: Draft, at: Stand): void {
  const frame = plain(F.steel);
  for (const x of [-0.23, 0.23]) {
    bar(draft, at(x, 0, 0.22), at(x, 0.64, 0.2), 0.032, frame);
    bar(draft, at(x, 0, -0.26), at(x, 0.42, -0.2), 0.032, frame);
    bar(draft, at(x, 0.42, -0.2), at(x, 0.9, -0.31), 0.032, frame);
    block(draft, at, [x - 0.03, x + 0.03], [0.63, 0.66], [-0.24, 0.24], plank(F.timber));
  }
  block(draft, at, [-0.23, 0.23], [0.39, 0.42], [-0.21, 0.22], frame);
  block(draft, at, [-0.21, 0.21], [0.42, 0.485], [-0.19, 0.21], paint);
  const back = (x: number, y: number, out: number): Spot => at(x, y, -0.2 - (y - 0.42) * 0.23 + out);
  for (const [low, high] of [[0.5, 0.61], [0.63, 0.74], [0.76, 0.87]] as const) sheetOf(draft, [back(-0.22, low, 0.01), back(0.22, low, 0.01), back(0.22, high, 0.01), back(-0.22, high, 0.01)], frame);
}

function patio(draft: Draft): void {
  const timber = plank(F.paleTimber), U = F.umbrella;
  lathe(draft, upright, [[0.58, 0.7], [0.62, 0.71], [0.62, 0.745], [0, 0.746]], 20, timber);
  for (let i = 0; i < 4; i++) {
    const turn = standAt(0, 0, (i + 0.5) / 4 * TAU);
    bar(draft, turn(0.12, 0.7, 0), turn(0.44, 0, 0), 0.05, timber);
  }
  bar(draft, [0, 0, 0], [0, U.height, 0], 0.045, plain(F.timber));
  lathe(draft, upright, [[0.24, 0], [0.24, 0.08], [0.06, 0.13]], 12, plain(F.dark));
  const cloth = [[U.reach, U.hem - 0.14], [U.reach, U.hem], [U.shoulder, U.crown - 0.06], [0, U.height - 0.03]] as const;
  lathe(draft, upright, cloth, U.sides, paint);
  lathe(draft, upright, cloth.map(([r, y]) => [Math.max(0, r - U.lining * 0.4), y - U.lining] as const).reverse(), U.sides, paint);
  for (let i = 0; i < U.sides; i++) {
    const rib = standAt(0, 0, i / U.sides * TAU);
    bar(draft, rib(0.03, U.height - 0.3, 0), rib(U.reach * 0.72, U.hem + 0.13, 0), 0.016, plain(F.timber));
  }
  for (let i = 0; i < 4; i++) {
    const turn = i / 4 * TAU + 0.12 * (i % 2 ? 1 : -1);
    gardenChair(draft, standAt(Math.sin(turn) * F.chairReach, Math.cos(turn) * F.chairReach, turn + Math.PI));
  }
}

function grill(draft: Draft): void {
  const steel = plain(F.steel), dark = plain(F.dark), chrome = plain(F.chrome);
  block(draft, upright, [-0.34, 0.34], [0.14, 0.8], [-0.24, 0.24], dark);
  for (const x of [-0.17, 0.17]) {
    block(draft, upright, [x - 0.15, x + 0.15], [0.18, 0.66], [0.24, 0.252], steel);
    bar(draft, [x > 0 ? 0.05 : -0.05, 0.4, 0.275], [x > 0 ? 0.05 : -0.05, 0.62, 0.275], 0.018, chrome);
  }
  block(draft, upright, [-0.34, 0.34], [0.7, 0.82], [0.24, 0.3], chrome);
  for (const x of [-0.24, -0.08, 0.08, 0.24]) block(draft, upright, [x - 0.025, x + 0.025], [0.735, 0.785], [0.3, 0.33], dark);
  for (const side of [-1, 1]) {
    block(draft, upright, side < 0 ? [-0.68, -0.34] : [0.34, 0.68], [0.8, 0.835], [-0.22, 0.24], steel);
    for (const z of [-0.2, 0.2]) block(draft, upright, [side * 0.31 - 0.03, side * 0.31 + 0.03], [0, 0.14], [z - 0.03, z + 0.03], dark);
  }
  const hood = [[0.27, 0.82], [0.26, 0.98], [0.17, 1.1], [0, 1.14], [-0.17, 1.1], [-0.25, 0.98], [-0.25, 0.82]] as const, wide = 0.35;
  for (let i = 1; i < hood.length; i++) {
    const [z0, y0] = hood[i - 1] ?? [0, 0], [z1, y1] = hood[i] ?? [0, 0];
    draft.quad([[-wide, y0, z0], [wide, y0, z0], [wide, y1, z1], [-wide, y1, z1]], [[0, 0], [0.7, 0], [0.7, 0.2], [0, 0.2]], paint);
    const marks = [[0, 0], [1, 0], [0, 1]] as const;
    draft.triangle([[wide, 0.82, 0], [wide, y1, z1], [wide, y0, z0]], marks, paint);
    draft.triangle([[-wide, 0.82, 0], [-wide, y0, z0], [-wide, y1, z1]], marks, paint);
  }
  bar(draft, [-0.27, 0.95, 0.32], [0.27, 0.95, 0.32], 0.028, chrome);
  for (const x of [-0.24, 0.24]) bar(draft, [x, 0.95, 0.25], [x, 0.95, 0.32], 0.02, chrome);
}

function loungers(draft: Draft): void {
  const frame = plain(F.timber);
  for (const x of [-0.72, 0.72]) {
    for (const side of [-0.3, 0.3]) {
      bar(draft, [x + side, 0.26, 0.94], [x + side, 0.26, -0.92], 0.05, frame);
      bar(draft, [x + side, 0.27, -0.12], [x + side, 0.72, -0.84], 0.04, frame);
      for (const z of [-0.8, 0.8]) bar(draft, [x + side, 0, z], [x + side, 0.25, z], 0.05, frame);
    }
    block(draft, upright, [x - 0.29, x + 0.29], [0.28, 0.37], [-0.14, 0.93], paint);
    const slope = (y: number, z: number, out: number): readonly [number, number] => [y + out * 0.85, z + out * 0.53];
    const [lowY, lowZ] = slope(0.29, -0.14, 0), [highY, highZ] = slope(0.76, -0.86, 0), [lowTop, lowOut] = slope(0.29, -0.14, 0.09), [highTop, highOut] = slope(0.76, -0.86, 0.09);
    draft.quad([[x - 0.29, lowTop, lowOut], [x + 0.29, lowTop, lowOut], [x + 0.29, highTop, highOut], [x - 0.29, highTop, highOut]], [[0, 0], [0.58, 0], [0.58, 0.86], [0, 0.86]], paint);
    draft.quad([[x + 0.29, lowY, lowZ], [x - 0.29, lowY, lowZ], [x - 0.29, highY, highZ], [x + 0.29, highY, highZ]], [[0, 0], [0.58, 0], [0.58, 0.86], [0, 0.86]], paint);
    draft.quad([[x - 0.29, highTop, highOut], [x + 0.29, highTop, highOut], [x + 0.29, highY, highZ], [x - 0.29, highY, highZ]], [[0, 0], [0.58, 0], [0.58, 0.1], [0, 0.1]], paint);
    draft.quad([[x + 0.29, lowTop, lowOut], [x + 0.29, lowY, lowZ], [x + 0.29, highY, highZ], [x + 0.29, highTop, highOut]], [[0, 0], [0.1, 0], [0.1, 0.86], [0, 0.86]], paint);
    draft.quad([[x - 0.29, lowY, lowZ], [x - 0.29, lowTop, lowOut], [x - 0.29, highTop, highOut], [x - 0.29, highY, highZ]], [[0, 0], [0.1, 0], [0.1, 0.86], [0, 0.86]], paint);
    block(draft, upright, [x - 0.2, x + 0.2], [0.68, 0.76], [-0.72, -0.56], plain(F.white));
  }
  lathe(draft, upright, [[0.14, 0], [0.05, 0.05], [0.05, 0.4], [0.22, 0.42], [0.22, 0.45], [0, 0.45]], 14, plank(F.paleTimber));
}

function shed(draft: Draft): void {
  const on = { u0: -1.3, u1: 1.3, back: -1.3, front: 0.7 }, walls: Skin = { skin: 'batten', coat: 'wall' }, trim = plain(F.white), height = 2.02;
  draft.box(on, -0.3, height, walls, null);
  draft.box({ u0: -1.36, u1: 1.36, back: -1.36, front: 0.76 }, -0.3, 0.1, { skin: 'gravel', tint: F.stone });
  draft.gable(on, height, 0.62, 'across', 0.18, walls, { skin: 'shingle', coat: 'roof' }, trim);
  for (const u of [on.u0, on.u1]) for (const w of [on.back, on.front]) draft.post(u, w, 0.1, height, 0.1, trim);
  for (const side of [-1, 1]) {
    draft.plate(on, 'front', side < 0 ? -0.7 : 0.01, side < 0 ? -0.01 : 0.7, 0.14, 1.86, 0, 0.05, { skin: 'plank', coat: 'accent' });
    for (const y of [0.3, 1.02, 1.72]) draft.plate(on, 'front', side < 0 ? -0.7 : 0.01, side < 0 ? -0.01 : 0.7, y - 0.05, y + 0.05, 0.05, 0.075, trim);
    draft.plate(on, 'front', side * 0.75 - 0.05, side * 0.75 + 0.05, 0.1, 1.95, 0, 0.07, trim);
    bar(draft, [side * 0.07, 0.96, 0.8], [side * 0.07, 1.16, 0.8], 0.022, plain(F.dark));
  }
  draft.plate(on, 'front', -0.8, 0.8, 1.86, 1.96, 0, 0.07, trim);
  for (const face of ['left', 'right'] as const) {
    draft.plate(on, face, -0.32, 0.32, 1.1, 1.62, 0, 0.02, plain(F.dark));
    for (const [h0, h1, y0, y1] of [[-0.38, -0.32, 1.04, 1.68], [0.32, 0.38, 1.04, 1.68], [-0.32, 0.32, 1.62, 1.68], [-0.4, 0.4, 1.02, 1.1], [-0.015, 0.015, 1.1, 1.62], [-0.32, 0.32, 1.345, 1.375]] as const) {
      draft.plate(on, face, h0, h1, y0, y1, 0, 0.05, trim);
    }
  }
  draft.quad([[-0.66, 0.005, 1.25], [0.66, 0.005, 1.25], [0.66, 0.13, 0.76], [-0.66, 0.13, 0.76]], [[0, 0], [0, 1.3], [0.5, 1.3], [0.5, 0]], plank(F.timber));
}

function swings(draft: Draft): void {
  const top = 2.16;
  bar(draft, [-1.74, top, 0], [1.74, top, 0], 0.11, paint);
  for (const x of [-1.62, 1.62]) {
    for (const z of [-0.95, 0.95]) bar(draft, [x * 1.05, 0, z], [x, top, 0], 0.085, paint);
    bar(draft, [x * 1.034, 0.72, -0.64], [x * 1.034, 0.72, 0.64], 0.06, paint);
  }
  for (const [x, sway] of [[-0.72, 0.16], [0.72, -0.05]] as const) {
    for (const side of [-0.22, 0.22]) bar(draft, [x + side, top, 0], [x + side, 0.47, sway], 0.02, plain(F.rope));
    block(draft, upright, [x - 0.26, x + 0.26], [0.43, 0.47], [sway - 0.1, sway + 0.1], accent);
  }
}

function trampoline(draft: Draft): void {
  const steel = plain(F.steel);
  lathe(draft, upright, [[1.52, 0.72], [1.53, 0.8], [1.46, 0.835], [1.2, 0.82]], 28, paint);
  lathe(draft, upright, [[1.2, 0.79], [0, 0.785]], 28, plain(F.dark));
  lathe(draft, upright, [[1.2, 0.76], [1.5, 0.72]], 28, steel);
  for (let i = 0; i < 6; i++) {
    const turn = standAt(0, 0, i / 6 * TAU);
    for (const z of [-0.24, 0.24]) bar(draft, turn(1.44, 0.04, z), turn(1.44, 0.74, z), 0.045, steel);
    bar(draft, turn(1.44, 0.03, -0.3), turn(1.44, 0.03, 0.3), 0.045, steel);
  }
  for (const x of [-0.18, 0.18]) bar(draft, [x, 0, 1.72], [x, 0.8, 1.5], 0.03, steel);
  for (const [y, z] of [[0.25, 1.65], [0.5, 1.58]] as const) bar(draft, [-0.18, y, z], [0.18, y, z], 0.03, steel);
}

function plantLeaves(draft: Draft, u: number, w: number, y: number, reach: number, rise: number, leaves: number, tint: number, start: number): void {
  for (let i = 0; i < leaves; i++) {
    const at = standAt(u, w, start + i / leaves * TAU), wide = reach * 0.34;
    sheetOf(draft, [at(-wide * 0.3, y, 0.01), at(wide * 0.3, y, 0.01), at(wide, y + rise * 0.8, reach * 0.6), at(-wide, y + rise * 0.8, reach * 0.6)], plain(tint));
    sheetOf(draft, [at(-wide, y + rise * 0.8, reach * 0.6), at(wide, y + rise * 0.8, reach * 0.6), at(wide * 0.4, y + rise, reach), at(-wide * 0.4, y + rise, reach)], plain(tint));
  }
}

function beds(draft: Draft): void {
  const board = plank(F.timber);
  for (const z of [-0.95, 0.95]) {
    block(draft, upright, [-1.2, 1.2], [0, 0.36], [z + 0.45, z + 0.5], board);
    block(draft, upright, [-1.2, 1.2], [0, 0.36], [z - 0.5, z - 0.45], board);
    for (const x of [-1.2, 1.15]) block(draft, upright, [x, x + 0.05], [0, 0.36], [z - 0.45, z + 0.45], board);
    for (const x of [-1.16, 1.16]) for (const side of [-0.46, 0.46]) draft.post(x, z + side, 0, 0.42, 0.09, plain(F.timber));
    draft.quad([[-1.15, 0.31, z + 0.45], [1.15, 0.31, z + 0.45], [1.15, 0.31, z - 0.45], [-1.15, 0.31, z - 0.45]], [[0, 0], [2.3, 0], [2.3, 0.9], [0, 0.9]], { skin: 'gravel', tint: F.soil });
  }
  for (let i = 0; i < 6; i++) for (const row of [-0.22, 0.22]) {
    plantLeaves(draft, -0.95 + i * 0.38, -0.95 + row, 0.31, 0.17 + (i % 3) * 0.02, 0.13 + (i % 2) * 0.04, 7, i % 2 ? F.leaf : F.paleLeaf, i * 1.7 + row);
  }
  for (let i = 0; i < 4; i++) {
    const x = -0.87 + i * 0.58, z = 0.95;
    bar(draft, [x, 0.3, z], [x, 1.32, z], 0.024, plain(F.paleTimber));
    for (let k = 0; k < 4; k++) plantLeaves(draft, x, z, 0.42 + k * 0.2, 0.3 - k * 0.045, 0.05, 5, k % 2 ? F.leaf : F.paleLeaf, i + k * 0.9);
    for (let k = 0; k < 4; k++) {
      const turn = i * 1.3 + k * 1.9, y = 0.5 + k * 0.17, r = 0.17 - k * 0.015;
      lathe(draft, standAt(x + Math.cos(turn) * r, z + Math.sin(turn) * r), [[0.01, y], [0.036, y + 0.03], [0.01, y + 0.065]], 5, plain(F.tomato));
    }
  }
}

function hang(draft: Draft, from: number, to: number, z: number, top: number, drop: number, tint: number): void {
  const folds = Math.max(2, Math.round((to - from) / 0.17)), step = (to - from) / folds;
  const sag = (i: number): number => (i % 2 ? 0.035 : -0.035);
  for (let i = 0; i < folds; i++) {
    const x0 = from + i * step, x1 = x0 + step;
    sheetOf(draft, [[x0, top - drop, z + sag(i)], [x1, top - drop, z + sag(i + 1)], [x1, top, z + sag(i + 1) * 0.2], [x0, top, z + sag(i) * 0.2]], plain(tint));
  }
}

function line(draft: Draft): void {
  const top = 1.98, wires = [-0.42, 0, 0.42];
  for (const x of [-2.45, 2.45]) {
    bar(draft, [x, 0, 0], [x, top + 0.06, 0], 0.08, paint);
    bar(draft, [x, top, -0.52], [x, top, 0.52], 0.06, paint);
    for (const z of [-0.36, 0.36]) bar(draft, [x, top - 0.36, 0], [x, top - 0.03, z], 0.035, paint);
  }
  for (const z of wires) bar(draft, [-2.45, top, z], [2.45, top, z], 0.009, plain(F.white));
  const washing = [[-2.1, -0.75, 0, 1.25], [-0.55, 0.05, 0, 0.62], [0.2, 0.8, 0, 0.62], [1, 2.1, 0, 0.95], [-1.7, -0.9, 2, 0.6], [-0.1, 1.35, 2, 1.05]] as const;
  for (const [i, [from, to, wire, drop]] of washing.entries()) hang(draft, from, to, wires[wire] ?? 0, top - 0.005, drop, F.linen[i] ?? F.white);
}

function lounge(draft: Draft, at: Stand): void {
  for (const x of [-0.29, 0.29]) {
    block(draft, at, [x - 0.035, x + 0.035], [0, 0.54], [0.3, 0.38], paint);
    bar(draft, at(x, 0.36, 0.36), at(x, 0.06, -0.42), 0.07, paint);
    block(draft, at, [x * 1.14 - 0.07, x * 1.14 + 0.07], [0.54, 0.57], [-0.3, 0.42], paint);
  }
  for (let i = 0; i < 4; i++) {
    const z = 0.3 - i * 0.14, y = 0.37 - i * 0.05;
    block(draft, at, [-0.27, 0.27], [y - 0.02, y], [z - 0.06, z + 0.06], paint);
  }
  const heights = [0.84, 0.95, 1, 0.95, 0.84];
  for (const [i, high] of heights.entries()) {
    const x = (i - 2) * 0.112;
    bar(draft, at(x, 0.2, -0.2), at(x * 1.18, high, -0.52), 0.05, paint);
    bar(draft, at(x + (i < 2 ? 0.045 : -0.045), 0.2, -0.2), at((x + (i < 2 ? 0.045 : -0.045)) * 1.18, high - 0.02, -0.52), 0.05, paint);
  }
}

function firepit(draft: Draft): void {
  const stone: Skin = { skin: 'brick', tint: F.stone };
  lathe(draft, upright, [[0.63, 0], [0.62, 0.34]], 20, stone);
  lathe(draft, upright, [[0.66, 0.34], [0.66, 0.41], [0.42, 0.41], [0.42, 0.34]], 20, { skin: 'gravel', tint: F.stone });
  lathe(draft, upright, [[0.44, 0.38], [0.44, 0.2], [0, 0.22]], 20, plain(F.ash));
  for (let i = 0; i < 4; i++) {
    const turn = standAt(0, 0, i / 4 * TAU + 0.4);
    bar(draft, turn(0.32, 0.23, 0.05), turn(0.02, 0.44, 0), 0.09, plank(i % 2 ? F.timber : F.dark));
  }
  for (const turn of [-Math.PI / 2, 0, Math.PI / 2]) lounge(draft, standAt(Math.sin(turn) * F.loungeReach, Math.cos(turn) * F.loungeReach, turn + Math.PI));
}

export type GardenKind = Exclude<YardKind, 'playground' | 'picnic'>;

const FORMS: Readonly<Record<GardenKind, (draft: Draft) => void>> = { patio, grill, loungers, shed, swings, trampoline, beds, line, firepit };

export function yardForm(kind: GardenKind): THREE.BufferGeometry {
  const draft = createDraft(false, false, F.smallest);
  FORMS[kind](draft);
  return draft.geometry();
}

export const yardReach = (kind: YardKind): number => Math.max(...YARD_SHAPES[kind].plot) / 2;
