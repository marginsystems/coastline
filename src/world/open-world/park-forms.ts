import type * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { YardKind } from '../../../sim/world/yard-life.ts';
import { createDraft, type Draft, type Skin } from './residence-draft.ts';
import { bar, block, lathe, standAt, yardForm, YARD_FORM, type Stand } from './yard-forms.ts';

export const PARK_FORM = {
  swings: [-4.9, -1.3],
  swingZ: -1.4,
  tower: { x: 2.9, z: -1.2, half: 0.7, deck: 1.38, rail: 2.02, eaves: 2.36, peak: 2.94 },
  slide: { profile: [[0.72, 1.38], [1.05, 1.32], [2.7, 0.36], [3.1, 0.28], [3.5, 0.28]], half: 0.26, rim: 0.06, thick: 0.035 },
  holds: [[-0.45, 0.35], [0.3, 0.42], [-0.1, 0.68], [0.45, 0.86], [-0.4, 0.98], [0.12, 1.14]],
  seesaw: { x: -3.6, z: 2.7, reach: 1.55, tilt: 0.19, height: 0.5 },
  riders: [0.3, 2.1],
  riderZ: 2.8,
  sand: { x: 5, z: 2.8, half: 1.2, wall: 0.12, height: 0.22, fill: 0.16 },
  kerb: { half: [7, 4.7], thick: 0.12, height: 0.13 },
  yellow: 0xd9a32b,
  teal: 0x2f8076,
  coral: 0xa63d2a,
  sandTint: 0xb8986a,
  smallest: 1e-9,
} as const;

const F = PARK_FORM;
const plain = (tint: number): Skin => ({ skin: 'plain', tint });
const plank = (tint: number): Skin => ({ skin: 'plank', tint });
const paint: Skin = { skin: 'plain', coat: 'wall' };
const steel = plain(YARD_FORM.steel), timber = plank(YARD_FORM.timber), pale = plank(YARD_FORM.paleTimber);

function slide(draft: Draft, at: Stand): void {
  const { profile, half, rim, thick } = F.slide, chute = plain(F.yellow);
  for (let i = 1; i < profile.length; i++) {
    const [x0, y0] = profile[i - 1] ?? [0, 0], [x1, y1] = profile[i] ?? [0, 0], run = Math.hypot(x1 - x0, y1 - y0);
    const marks = [[0, 0], [run, 0], [run, 1], [0, 1]] as const;
    draft.quad([at(x0, y0, half), at(x1, y1, half), at(x1, y1, -half), at(x0, y0, -half)], marks, chute);
    draft.quad([at(x0, y0 - thick, -half), at(x1, y1 - thick, -half), at(x1, y1 - thick, half), at(x0, y0 - thick, half)], marks, chute);
    for (const z of [-half, half]) bar(draft, at(x0, y0 + rim, z), at(x1, y1 + rim, z), rim * 2, chute);
  }
  for (const [x, top] of [[1.9, 0.78], [3.3, 0.24]] as const) for (const z of [-half, half]) bar(draft, at(x, 0, z), at(x, top, z), 0.05, steel);
}

function tower(draft: Draft): void {
  const { x, z, half, deck, rail, eaves, peak } = F.tower, at = standAt(x, z), out = half + 0.05;
  for (const u of [-half, half]) for (const w of [-half, half]) block(draft, at, [u - 0.05, u + 0.05], [0, eaves], [w - 0.05, w + 0.05], paint);
  block(draft, at, [-out, out], [deck - 0.08, deck], [-out, out], pale);
  for (const w of [-half, half]) {
    block(draft, at, [-half + 0.05, half - 0.05], [0.06, deck - 0.1], [w - 0.02, w + 0.02], timber);
    block(draft, at, [-half, half], [rail - 0.06, rail], [w - 0.03, w + 0.03], paint);
    for (let i = 0; i < 6; i++) bar(draft, at(-0.5 + i * 0.2, deck, w), at(-0.5 + i * 0.2, rail - 0.03, w), 0.035, paint);
  }
  for (const u of [-half, half]) {
    block(draft, at, [u - 0.02, u + 0.02], [0.06, deck - 0.1], [-half + 0.05, half - 0.05], timber);
    for (const w of [-0.48, 0.48]) block(draft, at, [u - 0.02, u + 0.02], [deck, rail], [w - 0.17, w + 0.17], plain(F.teal));
  }
  for (const [i, [u, y]] of F.holds.entries()) block(draft, at, [u - 0.06, u + 0.06], [y - 0.04, y + 0.04], [half + 0.02, half + 0.09], plain([F.yellow, F.coral, F.teal][i % 3] ?? F.yellow));
  const roof = standAt(x, z, Math.PI / 4), span = (half + 0.22) * Math.SQRT2;
  lathe(draft, roof, [[0, eaves + 0.02], [span, eaves], [span, eaves + 0.05], [0, peak]], 4, plain(F.coral));
  for (const w of [-0.24, 0.24]) bar(draft, at(-1.3, 0, w), at(-half - 0.06, deck + 0.5, w), 0.05, steel);
  for (let i = 1; i < 6; i++) {
    const t = i / 6 * deck / (deck + 0.5) * 1.12, u = -1.3 + (1.3 - half - 0.06) * t;
    bar(draft, at(u, (deck + 0.5) * t, -0.24), at(u, (deck + 0.5) * t, 0.24), 0.04, steel);
  }
  slide(draft, at);
}

function seesaw(draft: Draft): void {
  const { x, z, reach, tilt, height } = F.seesaw, at = standAt(x, z), y = (u: number): number => height + u * tilt;
  for (const w of [-0.2, 0.2]) for (const u of [-0.24, 0.24]) bar(draft, at(u, 0, w), at(0, height - 0.04, w), 0.05, steel);
  bar(draft, at(0, height - 0.04, -0.24), at(0, height - 0.04, 0.24), 0.06, steel);
  bar(draft, at(-reach, y(-reach), 0), at(reach, y(reach), 0), 0.13, paint);
  for (const side of [-1, 1]) {
    const seat = side * (reach - 0.2), grip = side * (reach - 0.55);
    block(draft, at, [seat - 0.18, seat + 0.18], [y(seat) + 0.06, y(seat) + 0.1], [-0.13, 0.13], plain(F.yellow));
    bar(draft, at(grip, y(grip), 0), at(grip, y(grip) + 0.3, 0), 0.035, steel);
    bar(draft, at(grip, y(grip) + 0.3, -0.17), at(grip, y(grip) + 0.3, 0.17), 0.035, steel);
  }
}

function rider(draft: Draft, x: number, tint: number): void {
  const at = standAt(x, F.riderZ), body = plain(tint);
  lathe(draft, at, [[0.17, 0], [0.17, 0.03], [0, 0.03]], 12, steel);
  for (let i = 0; i < 5; i++) lathe(draft, at, [[0.07, 0.05 + i * 0.07], [0.11, 0.075 + i * 0.07], [0.07, 0.1 + i * 0.07]], 10, steel);
  for (const side of [-0.1, 0.1]) {
    block(draft, at, [side - 0.02, side + 0.02], [0.4, 0.66], [-0.38, 0.3], body);
    block(draft, at, [side - 0.02, side + 0.02], [0.6, 0.94], [0.16, 0.4], body);
  }
  block(draft, at, [-0.15, 0.15], [0.56, 0.6], [-0.3, 0.1], plain(YARD_FORM.dark));
  bar(draft, at(-0.24, 0.8, 0.24), at(0.24, 0.8, 0.24), 0.035, steel);
  bar(draft, at(-0.24, 0.45, 0.12), at(0.24, 0.45, 0.12), 0.035, steel);
}

function sandbox(draft: Draft): void {
  const { x, z, half, wall, height, fill } = F.sand, at = standAt(x, z);
  for (const side of [-1, 1]) {
    const range = side < 0 ? [-half, -half + wall] as const : [half - wall, half] as const;
    block(draft, at, [-half, half], [0, height], range, timber);
    block(draft, at, range, [0, height], [-half + wall, half - wall], timber);
  }
  const reach = half - wall;
  draft.quad([at(-reach, fill, reach), at(reach, fill, reach), at(reach, fill, -reach), at(-reach, fill, -reach)], [[0, 0], [reach * 2, 0], [reach * 2, reach * 2], [0, reach * 2]], { skin: 'stucco', tint: F.sandTint });
}

function kerb(draft: Draft): void {
  const { half: [wide, long], thick, height } = F.kerb, at = standAt(0, 0);
  for (const side of [-1, 1]) {
    block(draft, at, [-wide, wide], [0, height], side < 0 ? [-long, -long + thick] : [long - thick, long], pale);
    block(draft, at, side < 0 ? [-wide, -wide + thick] : [wide - thick, wide], [0, height], [-long + thick, long - thick], pale);
  }
}

function playground(): THREE.BufferGeometry {
  const draft = createDraft(false, false, F.smallest);
  tower(draft);
  seesaw(draft);
  for (const [i, x] of F.riders.entries()) rider(draft, x, i ? F.coral : F.teal);
  sandbox(draft);
  kerb(draft);
  const parts = [draft.geometry(), ...F.swings.map((x) => yardForm('swings').translate(x, 0, F.swingZ))], whole = mergeGeometries(parts);
  if (!whole) throw new Error('Playground parts do not merge');
  for (const part of parts) part.dispose();
  whole.computeBoundingBox();
  whole.computeBoundingSphere();
  return whole;
}

function picnic(): THREE.BufferGeometry {
  const draft = createDraft(false, false, F.smallest), at = standAt(0, 0);
  for (let i = 0; i < 5; i++) block(draft, at, [-0.9, 0.9], [0.71, 0.75], [-0.38 + i * 0.154, -0.238 + i * 0.154], i % 2 ? timber : pale);
  for (const side of [-1, 1]) for (const from of [0.58, 0.725]) block(draft, at, [-0.9, 0.9], [0.41, 0.45], side < 0 ? [-from - 0.135, -from] : [from, from + 0.135], pale);
  for (const x of [-0.62, 0.62]) {
    for (const side of [-1, 1]) bar(draft, at(x, 0, side * 0.62), at(x, 0.71, side * 0.24), 0.07, timber);
    block(draft, at, [x + 0.04, x + 0.08], [0.33, 0.41], [-0.84, 0.84], timber);
    block(draft, at, [x + 0.04, x + 0.08], [0.63, 0.71], [-0.36, 0.36], timber);
    bar(draft, at(x, 0.37, 0), at(x * 0.25, 0.7, 0), 0.05, timber);
  }
  return draft.geometry();
}

export function outdoorForm(kind: YardKind): THREE.BufferGeometry {
  switch (kind) {
    case 'playground': return playground();
    case 'picnic': return picnic();
    default: return yardForm(kind);
  }
}
