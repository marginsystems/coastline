import * as THREE from 'three';
import { buildingSunSource } from '../../render/building-sun.ts';
import { LATIGO_FRONTAGE, type OpeningLot } from '../../../sim/world/latigo-opening.ts';
import { createDraft, type Draft, type DraftWindow, type Face, type Footprint, type Skin } from './residence-draft.ts';

const DRESSING = {
  paint: { white: 0xe0d5b6, olive: 0x52654d, sage: 0x5d7260, bark: 0x7b563b, ink: 0x3f4a42, stone: 0x9b8f7d, tile: 0xb0623f, steel: 0x8d918c, dark: 0x2f3331 },
  base: { low: -0.3, out: 0.045 },
  rail: { height: 0.08, out: 0.07 },
  pipe: { width: 0.1, out: 0.11, corner: 0.22, foot: 0.12 },
  meter: { width: 0.42, low: 1.15, high: 1.75, out: 0.17, conduit: 0.05 },
  vent: { width: 0.7, height: 0.42, out: 0.05 },
  door: { half: 0.52, low: 0.16, high: 2.28, out: 0.06, handle: { from: 0.36, to: 0.44, low: 1.1, high: 1.27, out: 0.13 } },
  awning: { over: 0.16, lift: 0.2, thick: 0.1, out: 0.75 },
  stack: { size: 0.24, rise: 0.75, cap: 0.36 },
  hip: { eave: 0.24, extra: 0.05 },
  shed: { eave: 0.24, curb: 0.3, rise: 1.24 },
} as const;

type Paint = keyof typeof DRESSING.paint;
const paint = (tint: Paint, skin: Skin['skin'] = 'plain'): Skin => ({ skin, tint: DRESSING.paint[tint] });

export const latigoFootprint = ({ width, depth }: OpeningLot): Footprint => ({ u0: -width / 2, u1: width / 2, back: -depth, front: 0 });
const wallTop = (lot: OpeningLot): number => LATIGO_FRONTAGE.slabY + lot.wallHeight;
const halfSpan = (on: Footprint, face: Face): number => (face === 'front' || face === 'back' ? on.u1 - on.u0 : on.front - on.back) / 2;

function panel(draft: Draft, on: Footprint, face: Face, from: number, to: number, high: number, style: Skin, rail: Skin | null): void {
  draft.plate(on, face, from, to, DRESSING.base.low, high, 0, DRESSING.base.out, style);
  if (rail) draft.plate(on, face, from, to, high, high + DRESSING.rail.height, 0, DRESSING.rail.out, rail);
}

function skirting(draft: Draft, on: Footprint, face: Face, high: number, style: Skin, rail: Skin | null, gap: readonly [from: number, to: number] | null = null): void {
  const end = halfSpan(on, face) + DRESSING.base.out;
  for (const [from, to] of gap ? [[-end, gap[0]], [gap[1], end]] as const : [[-end, end]] as const) panel(draft, on, face, from, to, high, style, rail);
}

function downpipes(draft: Draft, on: Footprint, face: Face, top: number, style: Skin, sides: readonly (-1 | 1)[] = [-1, 1]): void {
  const { width, out, corner, foot } = DRESSING.pipe;
  for (const side of sides) {
    const h = side * (halfSpan(on, face) - corner);
    draft.plate(on, face, h - width / 2, h + width / 2, foot, top, 0, out, style);
  }
}

function meter(draft: Draft, on: Footprint, face: Face, h: number, top: number): void {
  const { width, low, high, out, conduit } = DRESSING.meter, steel = paint('steel');
  draft.plate(on, face, h - width / 2, h + width / 2, low, high, 0, out, steel);
  draft.plate(on, face, h - conduit / 2, h + conduit / 2, high, top, 0, conduit, steel);
}

function vent(draft: Draft, on: Footprint, face: Face, h: number, y: number, style: Paint): void {
  const { width, height, out } = DRESSING.vent;
  draft.plate(on, face, h - width / 2, h + width / 2, y - height / 2, y + height / 2, 0, out, paint(style, 'lap'));
}

function backDoor(draft: Draft, on: Footprint, h: number, trim: Skin, leaf: Skin): void {
  const { half, low, high, out, handle } = DRESSING.door;
  draft.door(on, 'back', h, trim, leaf);
  draft.plate(on, 'back', h - half, h + half, low, high, 0, out, leaf);
  draft.plate(on, 'back', h + handle.from, h + handle.to, handle.low, handle.high, out, handle.out, paint('dark'));
}

function awning(draft: Draft, on: Footprint, face: Face, h: number, width: number, head: number, style: Skin): void {
  const { over, lift, thick, out } = DRESSING.awning;
  draft.plate(on, face, h - width / 2 - over, h + width / 2 + over, head + lift, head + lift + thick, 0, out, style);
}

function stack(draft: Draft, u: number, w: number, roof: number): void {
  const { size, rise, cap } = DRESSING.stack;
  draft.post(u, w, roof, roof + rise, size, paint('steel'));
  draft.post(u, w, roof + rise, roof + rise + 0.06, cap, paint('dark'));
}

function coffee(draft: Draft, on: Footprint, top: number): void {
  const trim = paint('ink'), white = paint('white'), olive = paint('olive', 'batten'), canvas = paint('olive');
  for (const face of ['left', 'right'] as const) skirting(draft, on, face, 0.95, olive, white);
  for (const [from, to] of [[-6.45, -4.52], [0.55, 2.84], [4.66, 6.45]] as const) panel(draft, on, 'front', from, to, 0.95, olive, white);
  panel(draft, on, 'front', -4.52, 0.55, 0.64, olive, null);
  skirting(draft, on, 'back', 0.95, olive, white, [-3.17, -1.83]);
  for (const h of [-2, 1.9]) {
    draft.pane(on, 'left', h, 1.88, 2.4, 1.3, trim, [3, 1]);
    awning(draft, on, 'left', h, 2.4, 2.53, canvas);
  }
  draft.pane(on, 'right', 2.7, 2.1, 1.7, 1, trim, [2, 1]);
  for (const h of [1.3, 3.6]) draft.pane(on, 'back', h, 2.3, 1.2, 0.7, trim, [2, 1]);
  backDoor(draft, on, -2.5, white, canvas);
  downpipes(draft, on, 'left', top, white, [-1]);
  downpipes(draft, on, 'right', top, white, [1]);
  meter(draft, on, 'back', 5.5, top);
  vent(draft, on, 'back', -4.6, 2.9, 'steel');
  for (const [u, w] of [[-3.2, -6.4], [2.6, -7.2]] as const) stack(draft, u, w, top + 0.47);
}

function repair(draft: Draft, on: Footprint, top: number): void {
  const trim = paint('ink'), steel = paint('steel');
  draft.pane(on, 'front', -1.75, 2.06, 1.4, 1.4, trim, [2, 2]);
  draft.pane(on, 'front', -5.85, 1.95, 0.88, 1.16, trim, [1, 2]);
  for (const face of ['left', 'right'] as const) {
    for (const h of [-2.7, 0, 2.7]) draft.pane(on, face, h, 2.55, 1.7, 0.95, trim, [3, 2]);
    skirting(draft, on, face, 0.35, paint('stone', 'gravel'), null);
  }
  for (const h of [-4.6, -1.5]) draft.pane(on, 'back', h, 2.55, 1.7, 0.95, trim, [3, 2]);
  skirting(draft, on, 'back', 0.35, paint('stone', 'gravel'), null, [1.33, 2.67]);
  backDoor(draft, on, 2, trim, paint('sage'));
  downpipes(draft, on, 'back', top, steel);
  meter(draft, on, 'back', 4.4, top);
  const { curb, rise, eave } = DRESSING.shed, siding = paint('sage', 'batten');
  draft.box(on, top, top + curb, siding);
  draft.shed(on, top + curb, rise, 'right', eave, siding, paint('steel', 'seam'), paint('white'));
}

function cottage(draft: Draft, on: Footprint, top: number, lot: OpeningLot): void {
  const trim = paint('white'), shutters = paint('sage', 'batten'), stone = paint('stone', 'gravel');
  draft.pane(on, 'front', -2.15, 1.55, 2.2, 1.35, trim, [4, 2], shutters);
  draft.pane(on, 'front', -5.05, 1.6, 0.9, 1.25, trim, [2, 2]);
  draft.pane(on, 'front', 4.75, 1.6, 0.9, 1.25, trim, [2, 2]);
  skirting(draft, on, 'front', 0.42, stone, null, [1.6, 2.94]);
  for (const face of ['left', 'right'] as const) skirting(draft, on, face, 0.42, stone, null);
  for (const h of [-1.75, 1.75]) draft.pane(on, 'left', h, 1.6, 1.1, 1.25, trim, [2, 3], shutters);
  draft.pane(on, 'right', -1.75, 1.6, 1.1, 1.25, trim, [2, 3], shutters);
  draft.pane(on, 'right', 1.5, 1.9, 0.8, 0.7, trim, [2, 1]);
  meter(draft, on, 'right', 2.9, top);
  for (const h of [-3.7, 3.4]) draft.pane(on, 'back', h, 1.6, 1.6, 1.25, trim, [3, 2], shutters);
  skirting(draft, on, 'back', 0.42, stone, null, [-0.77, 0.57]);
  backDoor(draft, on, -0.1, trim, paint('sage', 'panel'));
  downpipes(draft, on, 'back', top, trim);
  draft.hip(on, top, lot.roofRise + DRESSING.hip.extra, DRESSING.hip.eave, paint('tile', 'barrel'), trim);
  stack(draft, 2.4, -5.6, top + lot.roofRise * 0.5);
}

export function draftLatigo(lot: OpeningLot): { readonly geometry: THREE.BufferGeometry; readonly windows: readonly DraftWindow[] } {
  const draft = createDraft(), on = latigoFootprint(lot), top = wallTop(lot);
  if (lot.use === 'coffee') coffee(draft, on, top);
  else if (lot.use === 'repair') repair(draft, on, top);
  else cottage(draft, on, top, lot);
  return { geometry: draft.geometry(), windows: draft.windows };
}

export function latigoDressing(lot: OpeningLot, material: THREE.MeshStandardMaterial): THREE.Mesh {
  const mesh = new THREE.Mesh(draftLatigo(lot).geometry, material);
  mesh.name = `Latigo ${lot.use} windows and trim`;
  mesh.castShadow = mesh.receiveShadow = true;
  return buildingSunSource(mesh);
}
