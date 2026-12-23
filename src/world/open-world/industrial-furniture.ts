import { GARAGE_INTERIOR, type GarageInteriorLayout } from '../../../sim/world/garage-interior.ts';
import { STANDALONE_SPEC, WAREHOUSE_RACKS, warehouseRacks, type StandaloneInterior } from '../../../sim/world/standalone-interiors.ts';
import { mulberry32 } from '../../../sim/rng.ts';
import { cabinet, drawers } from './furniture-pieces.ts';
import { turned, type FittingPut } from './interior-put.ts';
import { taskChair, workstation } from './office-furniture.ts';
import { artwork, FIT, shelfWall } from './shop-fixtures.ts';
import { toolBoard } from './shop-goods.ts';

export const INDUSTRIAL = {
  floor: 0.08,
  red: 0xb2362a,
  yellow: 0xe0a92b,
  post: 0x2c5480,
  beam: 0xc8682a,
  steel: 0x8f999f,
  iron: 0x32383c,
  rubber: 0x24272a,
  timber: 0xa07a4c,
  bench: 0x8a6238,
  cartons: [0xb18a5c, 0xa47c50, 0xc19c6c, 0x96764f],
  totes: [0x3a6d92, 0xb8412f, 0x54785a, 0x6b7379],
  drums: [0x2f6382, 0xb2362a, 0x51704f],
  parts: [0xb2362a, 0x2f6382, 0xd4a33a],
  film: 0xc9d3d6,
  band: 0x2f5068,
  stripe: 0xd8dedd,
  screen: 0x122b3a,
  slot: 2.7,
  face: 1.15,
  levels: [0.08, 1.92, 3.76],
  tyre: 0.68,
  paint: 0.02,
} as const;

const at = (colors: readonly number[], index: number): number => colors[Math.abs(Math.floor(index)) % colors.length] ?? INDUSTRIAL.timber;

export function pallet(put: FittingPut, u: number, y: number, w: number): void {
  for (const side of [-0.48, 0, 0.48]) put('matte', u + side, y + 0.05, w, 0.09, 0.09, 1.0, INDUSTRIAL.timber);
  for (let slat = 0; slat < 5; slat++) put('matte', u, y + 0.11, w - 0.44 + slat * 0.22, 1.1, 0.022, 0.14, INDUSTRIAL.timber);
}

export function palletLoad(put: FittingPut, u: number, y: number, w: number, tall: number, random: () => number): void {
  const kind = random(), base = y + 0.122, yaw = (random() - 0.5) * 0.06;
  pallet(put, u, y, w);
  if (kind < 0.16) {
    for (const x of [-0.27, 0.27]) for (const z of [-0.25, 0.25]) {
      const tint = at(INDUSTRIAL.drums, random() * 3);
      put('round', u + x, base + 0.42, w + z, 0.5, 0.84, 0.5, tint);
      put('round', u + x, base + 0.845, w + z, 0.44, 0.014, 0.44, INDUSTRIAL.iron);
    }
    return;
  }
  if (kind < 0.36) {
    const layers = 1 + Math.floor(random() * Math.min(3, tall / 0.4));
    for (let layer = 0; layer < layers; layer++) for (const x of [-0.27, 0.27]) put('joinery', u + x, base + 0.17 + layer * 0.345, w, 0.52, 0.33, 0.86, at(INDUSTRIAL.totes, random() * 4));
    return;
  }
  const tint = at(INDUSTRIAL.cartons, random() * 4), layers = Math.max(1, Math.floor((0.45 + random() * 0.55) * tall / 0.42));
  for (let layer = 0; layer < layers; layer++) {
    const split = layer % 2 ? 0 : 1;
    for (const side of [-0.255, 0.255]) put('joinery', u + side * split, base + 0.205 + layer * 0.415, w + side * (1 - split), split ? 0.5 : 1.02, 0.405, split ? 1.0 : 0.49, tint, { yaw });
  }
  if (kind > 0.8) put('glass', u, base + layers * 0.2075, w, 1.06, layers * 0.415 + 0.02, 1.05, INDUSTRIAL.film);
}

function rackFace(put: FittingPut, length: number, seed: number): void {
  const random = mulberry32(seed), bays = Math.max(1, Math.round(length / INDUSTRIAL.slot)), each = length / bays, depth = INDUSTRIAL.face, middle = -depth / 2;
  for (let post = 0; post <= bays; post++) {
    const u = -length / 2 + Math.min(length - 0.05, Math.max(0.05, post * each));
    for (const w of [-0.05, -depth + 0.05]) put('metal', u, WAREHOUSE_RACKS.height / 2, w, 0.09, WAREHOUSE_RACKS.height, 0.07, INDUSTRIAL.post);
    for (let brace = 0; brace < 4; brace++) put('metal', u, 0.75 + brace * 1.35, middle, 0.03, 0.035, depth * 1.08, INDUSTRIAL.post, { pitch: brace % 2 ? 0.62 : -0.62 });
  }
  for (const y of INDUSTRIAL.levels.slice(1)) for (const w of [-0.06, -depth + 0.06]) put('metal', 0, y - 0.06, w, length, 0.12, 0.05, INDUSTRIAL.beam);
  for (let bay = 0; bay < bays; bay++) for (const [level, y] of INDUSTRIAL.levels.entries()) for (const side of [-1, 1]) {
    if (random() < (level ? 0.14 : 0.24)) continue;
    palletLoad(put, -length / 2 + (bay + 0.5) * each + side * each * 0.235, y, middle, 1.5, random);
  }
}

export function forklift(put: FittingPut, floor: number): void {
  put('joinery', 0, floor + 0.55, -0.15, 1.04, 0.5, 1.5, INDUSTRIAL.yellow);
  put('joinery', 0, floor + 0.78, -0.72, 1.02, 0.5, 0.5, INDUSTRIAL.iron);
  put('fabric', 0, floor + 0.9, -0.28, 0.5, 0.12, 0.48, INDUSTRIAL.rubber);
  put('fabric', 0, floor + 1.18, -0.5, 0.48, 0.5, 0.1, INDUSTRIAL.rubber, { pitch: -0.12 });
  put('round', 0, floor + 1.02, 0.3, 0.04, 0.5, 0.04, INDUSTRIAL.iron, { pitch: -0.5 });
  put('ring', 0, floor + 1.24, 0.18, 0.36, 0.36, 0.36, INDUSTRIAL.rubber, { pitch: 1.05 });
  for (const u of [-0.48, 0.48]) {
    put('metal', u, floor + 1.48, 0.5, 0.055, 1.4, 0.055, INDUSTRIAL.iron, { pitch: -0.12 });
    put('metal', u, floor + 1.55, -0.86, 0.055, 1.24, 0.055, INDUSTRIAL.iron);
    put('metal', u * 0.72, floor + 1.14, 0.78, 0.1, 2.2, 0.12, INDUSTRIAL.steel);
    put('metal', u * 0.66, floor + 0.09, 1.38, 0.12, 0.045, 1.15, INDUSTRIAL.steel);
    put('metal', u * 0.66, floor + 0.4, 0.86, 0.12, 0.62, 0.05, INDUSTRIAL.steel);
    for (const [w, size] of [[0.42, 0.6], [-0.62, 0.5]] as const) {
      put('round', u * 1.06, floor + size / 2, w, size, 0.22, size, INDUSTRIAL.rubber, { yaw: Math.PI / 2, pitch: Math.PI / 2 });
      put('round', u * 1.06, floor + size / 2, w, size * 0.5, 0.235, size * 0.5, INDUSTRIAL.yellow, { yaw: Math.PI / 2, pitch: Math.PI / 2 });
    }
  }
  put('metal', 0, floor + 2.18, -0.2, 1.06, 0.05, 1.4, INDUSTRIAL.iron);
  put('metal', 0, floor + 0.62, 0.84, 0.86, 0.07, 0.06, INDUSTRIAL.steel);
  put('metal', 0, floor + 2.2, 0.78, 0.8, 0.08, 0.1, INDUSTRIAL.steel);
  put('round', 0, floor + 2.27, -0.5, 0.12, 0.13, 0.12, INDUSTRIAL.beam);
}

function wallBand(put: FittingPut, floor: number, width: number): void {
  put('matte', 0, floor + 0.68, 0.012, width, 1.2, 0.02, INDUSTRIAL.band);
  put('matte', 0, floor + 1.32, 0.014, width, 0.09, 0.024, INDUSTRIAL.stripe);
}

export function furnishWarehouse(put: FittingPut, st: StandaloneInterior): void {
  const floor = INDUSTRIAL.floor, hw = st.width / 2, hd = st.depth / 2, { wall } = STANDALONE_SPEC, random = mulberry32(st.index * 31 + 7);
  const inset = wall + 0.09, back = -hd + inset;
  for (const [i, rack] of warehouseRacks(st.width, st.depth).entries()) for (const face of rack.faces) {
    rackFace(turned(put, rack.u + face * rack.across / 2, rack.v, face * Math.PI / 2), rack.length, st.index * 101 + i * 7 + face);
  }
  wallBand(turned(put, 0, back), floor, st.width - inset * 2 - 0.02);
  for (const side of [-1, 1]) wallBand(turned(put, side * (hw - inset), 0, -side * Math.PI / 2), floor, st.depth - inset * 2 - 0.02);
  forklift(turned(put, -1.6, -hd * 0.25), floor);
  for (const side of [-1, 1]) {
    put('matte', side * 3.4, floor + INDUSTRIAL.paint / 2, 0, 0.14, INDUSTRIAL.paint, st.depth - 5, INDUSTRIAL.yellow);
    put('matte', side * 6.6, floor + INDUSTRIAL.paint / 2, 0, 0.14, INDUSTRIAL.paint, st.depth - 5, INDUSTRIAL.yellow);
    for (const from of [-hd * 0.62, hd * 0.08]) for (let spot = 0; spot < 4; spot++) palletLoad(put, side * 5, floor, from + spot * 1.6, 1.3, random);
  }
  for (const u of [-3.1, 1.8]) {
    const desk = turned(put, u, back + 1.5);
    workstation(desk, floor, 1.8, 0.8, INDUSTRIAL.bench, 2, st.index * 5 + 3 + Math.round(u));
    taskChair(turned(desk, 0, -0.72), floor, INDUSTRIAL.iron);
  }
  artwork(turned(put, -0.6, back + 0.02), floor + 2.3, 2.2, 1.1, st.index * 11 + 4);
  for (const u of [-6.2, 5.4]) shelfWall(turned(put, u, back + 0.02), floor, 3.1, { height: 2.2, depth: 0.45, rows: 4, tint: INDUSTRIAL.steel, stock: 'goods', colors: INDUSTRIAL.parts, seed: st.index * 3 + Math.round(u) + 20 });
}

function tyre(put: FittingPut, u: number, y: number, w: number, size: number): void {
  put('ring', u, y, w, size, size, 2.3, INDUSTRIAL.rubber);
  put('round', u, y, w, size * 0.58, 0.13, size * 0.58, INDUSTRIAL.steel, { pitch: Math.PI / 2 });
}

function tyreRack(put: FittingPut, floor: number, width: number): void {
  const levels = [0.3, 1.12, 1.94], count = Math.floor((width - 0.2) / 0.26);
  for (const y of levels) {
    for (const w of [0.14, 0.5]) put('metal', 0, floor + y - 0.05, w, width, 0.05, 0.05, INDUSTRIAL.iron);
    for (let i = 0; i < count; i++) if ((i * 7 + Math.round(y * 10)) % 9) {
      const spot = turned(put, ((i + 0.5) / count - 0.5) * (width - 0.2), 0.34, Math.PI / 2);
      tyre(spot, 0, floor + y + INDUSTRIAL.tyre / 2 - 0.05, 0, INDUSTRIAL.tyre);
    }
  }
  for (const u of [-width / 2 + 0.03, width / 2 - 0.03]) for (const w of [0.1, 0.56]) put('metal', u, floor + 1.35, w, 0.06, 2.7, 0.06, INDUSTRIAL.red);
}

function carLift(put: FittingPut, floor: number): void {
  const { liftX, liftZ } = GARAGE_INTERIOR;
  for (const [u, inward] of [[liftX, 1], [liftX + 3.25, -1]] as const) {
    put('joinery', u, floor + 1.76, liftZ, 0.44, 3.52, 0.4, INDUSTRIAL.red);
    put('metal', u + inward * 0.2, floor + 1.76, liftZ, 0.06, 3.4, 0.2, INDUSTRIAL.iron);
    put('metal', u, floor + 0.015, liftZ, 0.62, 0.03, 0.6, INDUSTRIAL.iron);
    put('joinery', u + inward * 0.26, floor + 0.5, liftZ, 0.16, 0.7, 0.46, INDUSTRIAL.yellow);
    for (const swing of [-1, 1]) {
      const arm = turned(put, u + inward * 0.3, liftZ, inward * (Math.PI / 2 - swing * 0.75));
      arm('metal', 0, floor + 0.2, 0.62, 0.13, 0.1, 1.24, INDUSTRIAL.iron);
      arm('round', 0, floor + 0.28, 1.16, 0.18, 0.07, 0.18, INDUSTRIAL.rubber);
    }
  }
  put('joinery', liftX + 1.625, floor + 3.47, liftZ, 3.6, 0.2, 0.3, INDUSTRIAL.red);
  put('joinery', liftX - 0.29, floor + 1.4, liftZ, 0.16, 0.46, 0.3, INDUSTRIAL.iron);
  for (const [i, tint] of [0x4fae7c, INDUSTRIAL.red].entries()) put('round', liftX - 0.38, floor + 1.48 - i * 0.13, liftZ, 0.05, 0.03, 0.05, tint, { yaw: Math.PI / 2, pitch: Math.PI / 2 });
}

function compressor(put: FittingPut, floor: number): void {
  put('round', 0, floor + 0.44, 0, 0.5, 1.2, 0.5, INDUSTRIAL.red, { yaw: Math.PI / 2, pitch: Math.PI / 2 });
  for (const u of [-0.42, 0.42]) for (const w of [-0.16, 0.16]) put('metal', u, floor + 0.11, w, 0.05, 0.22, 0.05, INDUSTRIAL.iron);
  put('joinery', -0.18, floor + 0.86, 0, 0.42, 0.34, 0.34, INDUSTRIAL.iron);
  put('round', 0.26, floor + 0.86, 0.02, 0.4, 0.07, 0.4, INDUSTRIAL.iron, { pitch: Math.PI / 2 });
  put('round', 0.5, floor + 0.77, 0, 0.09, 0.03, 0.09, FIT.cream, { pitch: Math.PI / 2 });
}

export function furnishGarage(put: FittingPut, g: GarageInteriorLayout, seed: number): void {
  const { wall, benchWidth, benchDepth, benchHeight, chestDepth, chestWidth, chestHeight, bayWidth } = GARAGE_INTERIOR, floor = INDUSTRIAL.floor;
  const inner = g.span / 2 - wall, back = -g.depth + wall, skin = 0.085, middle = -g.depth * 0.55, deep = g.depth - wall - GARAGE_INTERIOR.recess;
  const rear = turned(put, 0, back + skin), left = turned(put, -inner + skin, middle, Math.PI / 2), right = turned(put, inner - skin, middle, -Math.PI / 2);
  wallBand(rear, floor, inner * 2 - 0.2);
  for (const side of [-1, 1]) wallBand(turned(put, side * (inner - skin), -(g.depth - wall + GARAGE_INTERIOR.recess) / 2, -side * Math.PI / 2), floor, deep - 0.3);
  carLift(put, floor);

  const bench = turned(put, 0, back + benchDepth / 2);
  bench('joinery', 0, benchHeight - 0.03, 0, benchWidth, 0.07, benchDepth, INDUSTRIAL.bench);
  for (const u of [-1, 1]) drawers(bench, { u: u * (benchWidth / 2 - 0.42), w: 0.0, floor, facing: 1 }, 0.78, benchDepth - 0.1, benchHeight - 0.16, 4, INDUSTRIAL.red, 'metal');
  bench('metal', 0, floor + 0.2, 0, benchWidth - 1.7, 0.04, benchDepth - 0.16, INDUSTRIAL.steel);
  for (let i = 0; i < 4; i++) bench('joinery', -0.96 + i * 0.64, floor + 0.36, 0, 0.42, 0.28, 0.46, at(INDUSTRIAL.totes, seed + i));
  bench('metal', 1.5, benchHeight + 0.1, 0.16, 0.18, 0.2, 0.3, INDUSTRIAL.steel);
  bench('metal', 1.5, benchHeight + 0.22, 0.2, 0.24, 0.07, 0.34, INDUSTRIAL.steel);
  bench('joinery', -1.2, benchHeight + 0.13, 0.02, 0.5, 0.24, 0.26, INDUSTRIAL.red);
  for (let i = 0; i < 5; i++) bench('round', -0.5 + i * 0.16, benchHeight + 0.1, -0.2, 0.1, 0.2 + (i % 2) * 0.05, 0.1, at(INDUSTRIAL.parts, seed + i));
  toolBoard(rear, floor + 1.78, benchWidth - 0.2, seed);

  for (const u of [-1, 1]) shelfWall(turned(rear, u * (benchWidth / 2 + 1.75), 0.03), floor, 2.6, { height: 2.3, depth: 0.45, rows: 5, tint: INDUSTRIAL.steel, stock: 'goods', colors: INDUSTRIAL.parts, seed: seed + u * 5 });
  artwork(turned(rear, -4.05, 0.02), floor + 3.4, 2.5, 1.3, seed * 3 + 1);
  artwork(turned(rear, 4.05, 0.02), floor + 3.4, 2.5, 1.3, seed * 3 + 2);

  const chest = turned(put, inner - chestDepth / 2, middle, -Math.PI / 2);
  drawers(chest, { u: 0, w: 0, floor: floor + 0.12, facing: 1 }, chestWidth, chestDepth - 0.04, chestHeight - floor - 0.14, 6, INDUSTRIAL.red, 'metal');
  for (const u of [-0.62, 0.62]) for (const w of [-0.24, 0.24]) chest('round', u, floor + 0.06, w, 0.12, 0.05, 0.12, INDUSTRIAL.rubber, { yaw: Math.PI / 2, pitch: Math.PI / 2 });
  cabinet(right, { u: -2.5, w: 0.3, floor, facing: 1 }, 2.4, 0.56, 0.92, INDUSTRIAL.steel);
  for (let i = 0; i < 6; i++) right('round', -3.4 + i * 0.36, floor + 1.06, 0.3, 0.17, 0.26, 0.17, at(INDUSTRIAL.drums, i + seed));
  toolBoard(turned(right, -2.5, 0), floor + 2.0, 2.3, seed + 5);
  compressor(turned(right, 2.4, 0.45), floor);
  for (let i = 0; i < 3; i++) right('ring', 4.6 + i * 0.75, floor + 1.7, 0.09, 0.56, 0.56, 1.6, at([INDUSTRIAL.beam, INDUSTRIAL.yellow, INDUSTRIAL.iron], i));

  tyreRack(left, floor, 4.4);
  artwork(turned(left, 0, 0.02), floor + 3.5, 3.2, 1.0, seed * 3 + 7);
  const lounge = turned(left, -5.1, 0);
  shelfWall(turned(lounge, 0, 0.02), floor, 2.2, { height: 2.0, depth: 0.4, rows: 4, tint: INDUSTRIAL.iron, stock: 'goods', colors: INDUSTRIAL.parts, seed: seed + 9 });

  for (let i = 0; i < 9; i++) put('matte', -bayWidth / 2 + 0.6 + i * (bayWidth - 1.2) / 8, floor + INDUSTRIAL.paint / 2, -1.25, 0.34, INDUSTRIAL.paint, 0.8, i % 2 ? INDUSTRIAL.iron : INDUSTRIAL.yellow, { yaw: 0.6 });
}
