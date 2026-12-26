import * as THREE from 'three';
import { GROCERY_STORE, type StoreLayout } from '../../../sim/world/grocery-store.ts';
import { GROCERY_ART, paintMural, paintPosters, paintVines } from './grocery-art.ts';
import { canvasTexture } from './grocery-mesh.ts';
import { createDraft, type Draft, type Face, type Footprint, type Skin } from './residence-draft.ts';
import { residenceMaterial } from './residence-material.ts';

export const GROCERY_DRESSING = {
  paint: { brick: 0xa4654b, cap: 0xd9cdb6, white: 0xe6dcc6, green: 0x2f5a4f, steel: 0x9aa09d, dark: 0x2c3236, timber: 0x7d5a3c, amber: 0xffd9a0 },
  base: { low: -0.3, high: 1.05, out: 0.06, rail: 0.09, railOut: 0.1 },
  pier: { width: 0.9, out: 0.13, high: 6.86, litFrom: { front: 1, left: 1, right: 1, back: 0 } },
  portal: { h: 13.55, width: 0.9, from: 2.4, out: 0.32, ledge: 0.12, ledgeOver: 0.06, ledgeOut: 0.05 },
  piers: { front: [-30, -24.9, -19.4, 19.4, 24.9, 30], left: [-16.5, -11, 5.5, 11, 16.5], right: [-16.5, -11, -5.5, 0, 5.5, 11, 16.5], back: [-30, -24, -18, -12, -6, 0, 6, 12, 18, 24, 30] },
  cornice: { low: 6.6, high: 6.9, out: 0.1, over: 0.1 },
  trellis: { left: [-13.75, 8.25, 13.75], right: [-13.75, -2.75, 8.25], half: 1.75, top: 5.7, columns: 6, plants: [{ out: 0.09, shift: 0 }, { out: 0.17, shift: 0.5 }], lath: 0.05, lathOut: 0.06, firstRow: 0.5, rowEvery: 0.75, rowOut: 0.07 },
  louvres: { right: [-8.25, 2.75, 13.75], back: [-21, 15, 21], width: 2.6, low: 4.7, high: 5.7, out: 0.06 },
  lamp: { low: 3.5, high: 3.95, width: 0.2, out: 0.32, hood: 0.06, hoodOver: 0.05 },
  delivery: {
    at: [-15, -9], width: 3.5, high: 3.9, low: 0.06, out: 0.09, frame: 0.22, frameOut: 0.15,
    bumper: { half: 0.14, low: 0.4, high: 0.85, out: 0.27 }, hood: { over: 0.5, lift: 0.5, thick: 0.12, out: 1.1 },
  },
  staffDoor: { at: 3, gap: 0.65, half: 0.52, low: 0.06, high: 2.18, out: 0.06, handle: { from: 0.34, to: 0.43, low: 1, high: 1.18, out: 0.13 } },
  meters: { at: 9, apart: 0.6, half: 0.22, low: 1.25, high: 1.95, out: 0.18, conduit: 0.04, conduitOut: 0.08 },
  mural: { from: -10.4, to: 4.9, low: 1.7, high: 6.3, out: 0.05 },
  rim: { width: 0.1, out: 0.1 },
  finish: { vines: { alphaTest: 0.5, roughness: 0.9 }, print: { roughness: 0.86 } },
  posters: { at: [-27.45, -22.15, -16.7, 16.7, 22.15, 27.45], width: 3.4, low: 2.35, high: 5.75, out: 0.05 },
} as const;

const D = GROCERY_DRESSING;
type Paint = keyof typeof D.paint;
const paint = (tint: Paint, skin: Skin['skin'] = 'plain'): Skin => ({ skin, tint: D.paint[tint] });

export const groceryFootprint = ({ footprint }: Pick<StoreLayout, 'footprint'>): Footprint =>
  ({ u0: footprint.minX, u1: footprint.maxX, back: footprint.minZ, front: footprint.maxZ });

function base(draft: Draft, on: Footprint, face: Face, from: number, to: number): void {
  const { low, high, out, rail, railOut } = D.base;
  draft.plate(on, face, from, to, low, high, 0, out, paint('brick', 'brick'));
  draft.plate(on, face, from, to, high, high + rail, 0, railOut, paint('cap'));
}

function pier(draft: Draft, on: Footprint, face: Face, h: number, lit: boolean): void {
  const { width, out, high } = D.pier, { lamp } = D;
  draft.plate(on, face, h - width / 2, h + width / 2, D.base.low, high, 0, out, paint('brick', 'brick'));
  if (!lit) return;
  draft.plate(on, face, h - lamp.width / 2, h + lamp.width / 2, lamp.low, lamp.high, out, lamp.out, paint('amber', 'glow'));
  draft.plate(on, face, h - lamp.width, h + lamp.width, lamp.high, lamp.high + lamp.hood, out, lamp.out + lamp.hoodOver, paint('dark'));
}

function trellis(draft: Draft, on: Footprint, face: Face, h: number): void {
  const { half, top, columns, lath, lathOut, firstRow, rowEvery, rowOut } = D.trellis, step = 2 * half / columns, foot = D.base.high + D.base.rail;
  for (let i = 0; i <= columns; i++) draft.plate(on, face, h - half + i * step - lath / 2, h - half + i * step + lath / 2, foot, top, 0, lathOut, paint('timber'));
  for (let y = foot + firstRow; y < top; y += rowEvery) draft.plate(on, face, h - half, h + half, y, y + lath, 0, rowOut, paint('timber'));
}

function delivery(draft: Draft, on: Footprint, h: number): void {
  const { width, high, low, out, frame, frameOut, bumper, hood } = D.delivery, half = width / 2, green = paint('green');
  draft.plate(on, 'back', h - half, h + half, low, high, 0, out, paint('steel', 'lap'));
  for (const side of [-1, 1]) {
    const edge = h + side * (half + frame / 2);
    draft.plate(on, 'back', edge - frame / 2, edge + frame / 2, 0, high + frame, 0, frameOut, green);
    draft.plate(on, 'back', edge - bumper.half, edge + bumper.half, bumper.low, bumper.high, frameOut, bumper.out, paint('dark'));
  }
  draft.plate(on, 'back', h - half, h + half, high, high + frame, 0, frameOut, green);
  draft.plate(on, 'back', h - half - hood.over, h + half + hood.over, high + hood.lift, high + hood.lift + hood.thick, 0, hood.out, green);
}

function staffDoor(draft: Draft, on: Footprint): void {
  const { at, half, low, high, out, handle } = D.staffDoor;
  draft.door(on, 'back', at, paint('white'), paint('green'), low, false);
  draft.plate(on, 'back', at - half, at + half, low, high, 0, out, paint('green'));
  draft.plate(on, 'back', at + handle.from, at + handle.to, handle.low, handle.high, out, handle.out, paint('dark'));
}

function meters(draft: Draft, on: Footprint): void {
  const { at, apart, half, low, high, out, conduit, conduitOut } = D.meters, steel = paint('steel');
  for (const h of [at - apart, at, at + apart]) draft.plate(on, 'back', h - half, h + half, low, high, 0, out, steel);
  draft.plate(on, 'back', at - conduit, at + conduit, high, D.cornice.low, 0, conduitOut, steel);
}

function louvre(draft: Draft, on: Footprint, face: Face, h: number): void {
  const { width, low, high, out } = D.louvres;
  draft.plate(on, face, h - width / 2, h + width / 2, low, high, 0, out, paint('steel', 'lap'));
}

function rear(draft: Draft, on: Footprint): void {
  const reach = D.delivery.width / 2 + D.delivery.frame, end = (on.u1 - on.u0) / 2 + D.base.out;
  const gaps = [...D.delivery.at.map((h) => [h - reach, h + reach] as const), [D.staffDoor.at - D.staffDoor.gap, D.staffDoor.at + D.staffDoor.gap] as const];
  let from = -end;
  for (const [low, high] of gaps) {
    base(draft, on, 'back', from, low);
    from = high;
  }
  base(draft, on, 'back', from, end);
  for (const h of D.delivery.at) delivery(draft, on, h);
  staffDoor(draft, on);
  meters(draft, on);
  for (const h of D.louvres.back) louvre(draft, on, 'back', h);
}

export function draftGrocery(store: StoreLayout): THREE.BufferGeometry {
  const draft = createDraft(), on = groceryFootprint(store);
  const wide = (on.u1 - on.u0) / 2, deep = (on.front - on.back) / 2, glass = GROCERY_STORE.glass.halfWidth, out = D.base.out;
  base(draft, on, 'front', -wide - out, -glass);
  base(draft, on, 'front', glass, wide + out);
  for (const face of ['left', 'right'] as const) {
    base(draft, on, face, -deep, deep);
    for (const h of D.trellis[face]) trellis(draft, on, face, h);
  }
  rear(draft, on);
  for (const face of ['front', 'left', 'right', 'back'] as const) {
    D.piers[face].forEach((h, i) => pier(draft, on, face, h, i % 2 === D.pier.litFrom[face]));
  }
  const { low, high, over } = D.cornice;
  for (const [face, half] of [['left', deep], ['right', deep], ['back', wide]] as const) draft.plate(on, face, -half - over, half + over, low, high, 0, D.cornice.out, paint('cap'));
  for (const side of [-1, 1]) {
    const inner = GROCERY_STORE.parapet.halfWidth, a = side * inner, b = side * (wide + over);
    draft.plate(on, 'front', Math.min(a, b), Math.max(a, b), low, high, 0, D.cornice.out, paint('cap'));
    const { h, width, from, out: deepest, ledge, ledgeOver, ledgeOut } = D.portal, x = side * h;
    draft.plate(on, 'front', x - width / 2, x + width / 2, D.base.low, from, 0, D.pier.out, paint('brick', 'brick'));
    draft.plate(on, 'front', x - width / 2 - ledgeOver, x + width / 2 + ledgeOver, from, from + ledge, 0, deepest + ledgeOut, paint('cap'));
    draft.plate(on, 'front', x - width / 2, x + width / 2, from + ledge, GROCERY_STORE.parapet.height, 0, deepest, paint('brick', 'brick'));
  }
  for (const h of D.louvres.right) louvre(draft, on, 'right', h);
  return draft.geometry();
}

function vines(store: StoreLayout): THREE.Mesh {
  const draft = createDraft(), on = groceryFootprint(store), { half, top, plants } = D.trellis, [w, h] = GROCERY_ART.vines.pixels, middle = (on.back + on.front) / 2;
  for (const [side, x, turn] of [['left', on.u0, 1], ['right', on.u1, -1]] as const) D.trellis[side].forEach((at, i) => {
    const centre = middle + turn * at;
    for (const { out, shift } of plants) {
      const u = (shift + (i % 2) * 0.5) % 1, z0 = centre - turn * half, z1 = centre + turn * half, face = x - turn * out;
      draft.quad([[face, 0, z0], [face, 0, z1], [face, top, z1], [face, top, z0]], [[u, 0], [u + 0.5, 0], [u + 0.5, 1], [u, 1]], { skin: 'plain' });
    }
  });
  const material = new THREE.MeshStandardMaterial({ map: canvasTexture(w * 2, h, paintVines), ...D.finish.vines });
  const mesh = new THREE.Mesh(draft.geometry(), material);
  mesh.name = 'Saltgrass climbing vines';
  mesh.receiveShadow = true;
  return mesh;
}

function printed(name: string, geometry: THREE.BufferGeometry, map: THREE.Texture): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map, ...D.finish.print }));
  mesh.name = name;
  mesh.receiveShadow = true;
  return mesh;
}

function rim(draft: Draft, on: Footprint, face: Face, [from, to, low, high]: readonly [number, number, number, number], style: Skin): void {
  const { width, out } = D.rim;
  for (const [a, b] of [[from - width, from], [to, to + width]] as const) draft.plate(on, face, a, b, low - width, high + width, 0, out, style);
  for (const [a, b] of [[low - width, low], [high, high + width]] as const) draft.plate(on, face, from, to, a, b, 0, out, style);
}

function prints(store: StoreLayout): { readonly mural: THREE.BufferGeometry; readonly posters: THREE.BufferGeometry; readonly frames: THREE.BufferGeometry } {
  const on = groceryFootprint(store), mural = createDraft(), posters = createDraft(), frames = createDraft();
  const { mural: m, posters: p } = D, middle = (on.back + on.front) / 2, x = on.u0 - m.out;
  mural.quad([[x, m.low, middle + m.from], [x, m.low, middle + m.to], [x, m.high, middle + m.to], [x, m.high, middle + m.from]], [[0, 0], [1, 0], [1, 1], [0, 1]], { skin: 'plain' });
  const centre = (on.u0 + on.u1) / 2, z = on.front + p.out, count = p.at.length, bleed = 1 / GROCERY_ART.posters.pixels[0] / count;
  p.at.forEach((h, i) => {
    const a = centre + h - p.width / 2, b = a + p.width, u0 = i / count + bleed, u1 = (i + 1) / count - bleed;
    posters.quad([[a, p.low, z], [b, p.low, z], [b, p.high, z], [a, p.high, z]], [[u0, 0], [u1, 0], [u1, 1], [u0, 1]], { skin: 'plain' });
    rim(frames, on, 'front', [h - p.width / 2, h + p.width / 2, p.low, p.high], paint('green'));
  });
  rim(frames, on, 'left', [m.from, m.to, m.low, m.high], paint('cap'));
  return { mural: mural.geometry(), posters: posters.geometry(), frames: frames.geometry() };
}

export function groceryDressing(store: StoreLayout): THREE.Object3D[] {
  const material = residenceMaterial({ roofs: [D.paint.steel], accents: [D.paint.green] });
  const { mural, posters, frames } = prints(store), solids: THREE.Mesh[] = [];
  for (const [name, geometry] of [['Saltgrass brickwork and trim', draftGrocery(store)], ['Saltgrass print frames', frames]] as const) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    solids.push(mesh);
  }
  const [mw, mh] = GROCERY_ART.mural.pixels, [pw, ph] = GROCERY_ART.posters.pixels;
  return [...solids, vines(store), printed('Saltgrass street mural', mural, canvasTexture(mw, mh, paintMural)), printed('Saltgrass front posters', posters, canvasTexture(pw * GROCERY_ART.posters.cards.length, ph, paintPosters))];
}
