import { mulberry32 } from '../../../sim/rng.ts';
import { STANDALONE_SPEC, type StandaloneInterior } from '../../../sim/world/standalone-interiors.ts';
import { cabinet, chair, plant, sofa, table } from './furniture-pieces.ts';
import { pallet, palletLoad } from './industrial-furniture.ts';
import { turned, type FittingPut } from './interior-put.ts';
import { workstation } from './office-furniture.ts';
import { artwork, backBar, bistroSet, counter, cup, displayCase, FIT, menuBoard, pendant, register, shelfWall } from './shop-fixtures.ts';
import { espressoMachine, fillCase, fruitCrate, GOODS, surfboard } from './shop-goods.ts';

export const STANDALONE_FURNITURE = {
  floor: 0.08,
  cafe: 0x2f6470,
  cafeCap: 0xb58d60,
  cushions: [0xd77a4f, 0x3f7f8c, 0xe0b65a],
  jars: [0xd8c8a4, 0x9b6a3f, 0x5f7d56],
  boards: [0xe85d44, 0x2f9eb3, 0xf2c14e, 0xf3efe6],
  plaster: 0xd9cdb8,
  navy: 0x2c4a5a,
  rope: 0xb99b6a,
  goods: [0x2f6382, 0xb2362a, 0xd4a33a],
  covers: [0x3a4a5c, 0x6b2f28, 0x3e5f43],
  rug: 0x7c5a48,
  grime: 0x5b584f,
  rust: 0x7a4a30,
  sack: 0x23262a,
  board: 0x7b6547,
  posters: [0x9c4436, 0x3d6f7a, 0xb28d43, 0x57584a],
  concrete: 0x807c72,
  pillarCollars: [[0.12, 0.2], [1.0, 0.1]],
  tableStep: { u: 2.5, v: 2.2 },
  booth: 2.1,
  slab: 0.14,
} as const;

const LOOK = STANDALONE_FURNITURE;
const at = (colors: readonly number[], index: number): number => colors[Math.abs(Math.floor(index)) % colors.length] ?? FIT.oak;

interface Zone { readonly u0: number; readonly u1: number; readonly v0: number; readonly v1: number }

export function cafeTables(width: number, depth: number): readonly { readonly u: number; readonly v: number }[] {
  const { wall, backBar: bar } = STANDALONE_SPEC, hw = width / 2, hd = depth / 2, left = -hw + wall, right = hw - wall;
  const busy: readonly Zone[] = [
    { u0: left, u1: left + bar.from + bar.width + 0.5, v0: bar.v - bar.depth - 0.3, v1: 1.7 },
    { u0: right - LOOK.booth, u1: right, v0: -hd, v1: hd },
    { u0: -0.95, u1: 0.95, v0: -hd, v1: hd },
    { u0: left, u1: left + 1.3, v0: hd - 2, v1: hd },
  ];
  const spots: { u: number; v: number }[] = [], across = 0.95, deep = 0.5;
  for (let v = -hd + wall + 1.1; v < hd - wall - 1; v += LOOK.tableStep.v) for (const side of [-1, 1]) for (let u = 2.05; u < hw - wall - across; u += LOOK.tableStep.u) {
    const x = side * u;
    if (!busy.some(({ u0, u1, v0, v1 }) => x + across > u0 && x - across < u1 && v + deep > v0 && v - deep < v1)) spots.push({ u: x, v });
  }
  return spots;
}

export function furnishCafe(put: FittingPut, st: StandaloneInterior): void {
  const { wall, backBar: bar } = STANDALONE_SPEC, floor = LOOK.floor, hw = st.width / 2, hd = st.depth / 2, left = -hw + wall, right = hw - wall, ceiling = st.height - 0.34;
  const middle = left + bar.from + bar.width / 2, seed = st.index * 13 + 5;
  for (const side of [-1, 1]) {
    const panel = turned(put, side * (hw - wall - 0.085), 0, -side * Math.PI / 2), run = st.depth - wall * 2 - 0.2;
    panel('matte', 0, floor + 0.56, 0.012, run, 0.96, 0.02, LOOK.cafe);
    panel('joinery', 0, floor + 1.06, 0.02, run, 0.05, 0.05, LOOK.cafeCap);
  }

  const service = turned(put, middle, 0.05), short = 2.0, long = bar.width - short;
  counter(turned(service, -bar.width / 2 + short / 2, 0), floor, short, 0.86, FIT.walnut);
  espressoMachine(service, -bar.width / 2 + 0.62, floor + FIT.counter + 0.022, -0.05);
  register(service, -bar.width / 2 + 1.6, floor + FIT.counter + 0.022, -0.02);
  const food = turned(service, bar.width / 2 - long / 2, 0);
  fillCase(food, 'bakery', displayCase(food, floor, long - 0.02, 0.84, FIT.walnut), long - 0.02, 0.84, seed);
  const divider = turned(put, middle, bar.v - bar.depth);
  divider('joinery', 0, floor + (bar.height - floor) / 2, 0.03, bar.width, bar.height - floor, 0.06, LOOK.cafe);
  backBar(turned(divider, 0, 0.06), floor, bar.width - 0.1, FIT.walnut, LOOK.jars, seed);
  menuBoard(turned(divider, 0, 0.06), floor + 2.02, 1.7, seed);
  const rear = turned(divider, 0, 0, Math.PI), slats = Math.floor(bar.width / 0.17);
  for (let i = 0; i < slats; i++) rear('joinery', ((i + 0.5) / slats - 0.5) * bar.width, floor + (bar.height - floor) / 2, 0.018, 0.085, bar.height - floor - 0.12, 0.035, LOOK.cafeCap);
  artwork(turned(rear, 0, 0.035), floor + 1.55, 1.9, 0.95, seed + 21);
  for (const u of [-1.2, 0, 1.2]) pendant(turned(service, u, 0.1), ceiling, ceiling - 2.5, FIT.cream);

  const wood = turned(put, right - 1.9, -0.5);
  table(wood, { u: 0, w: 0, floor, facing: 1 }, 1.36, 1.36, 0.74, FIT.oak);
  for (let seat = 0; seat < 4; seat++) {
    const yaw = seat * Math.PI / 2;
    chair(turned(wood, Math.sin(yaw) * 0.86, Math.cos(yaw) * 0.86, yaw + Math.PI), { u: 0, w: 0, floor, facing: 1 }, FIT.walnut, at(LOOK.cushions, seat));
    if (seat % 2) cup(wood, Math.sin(yaw) * 0.4, floor + 0.742, Math.cos(yaw) * 0.4);
  }
  pendant(wood, ceiling, ceiling - 2.3, FIT.cream);

  for (const [from, to] of [[-hd + wall + 0.5, -2.1], [1.1, hd - wall - 0.5]] as const) {
    const run = to - from, tables = Math.max(1, Math.floor(run / 1.6)), booth = turned(put, right - 0.12, (from + to) / 2, -Math.PI / 2);
    booth('joinery', 0, floor + 0.2, 0.27, run, 0.36, 0.48, FIT.walnut);
    booth('fabric', 0, floor + 0.43, 0.29, run - 0.02, 0.14, 0.52, LOOK.cushions[1]);
    booth('fabric', 0, floor + 0.76, 0.08, run - 0.02, 0.5, 0.13, LOOK.cushions[1], { pitch: -0.08 });
    for (let i = 0; i < tables; i++) {
      const spot = turned(booth, ((i + 0.5) / tables - 0.5) * run, 0.92);
      spot('joinery', 0, floor + FIT.tableTop, 0, 0.66, 0.035, 0.6, FIT.oak);
      spot('round', 0, floor + 0.37, 0, 0.06, 0.7, 0.06, FIT.iron);
      spot('round', 0, floor + 0.015, 0, 0.42, 0.024, 0.42, FIT.iron);
      cup(spot, -0.12, floor + FIT.tableTop + 0.018, 0.1);
      chair(turned(spot, 0, 0.62, Math.PI), { u: 0, w: 0, floor, facing: 1 }, FIT.walnut, at(LOOK.cushions, i + seed));
    }
    artwork(turned(booth, 0, 0), floor + 1.75, Math.min(1.5, run * 0.5), 0.8, seed + tables);
  }
  for (const [i, { u, v }] of cafeTables(st.width, st.depth).entries()) {
    bistroSet(turned(put, u, v), floor, i % 3 ? FIT.oak : FIT.cream, at(LOOK.cushions, i));
    if (i % 3 === 0) pendant(turned(put, u, v), ceiling, ceiling - 2.35, FIT.cream);
  }
  for (let i = 0; i < 3; i++) surfboard(turned(put, left + 0.17, hd - wall - 2.8 - i * 0.62, Math.PI / 2), floor + 1.12, 1.95, at(LOOK.boards, i + st.index), at(LOOK.boards, i + st.index + 2));
  for (const side of [-1, 1]) plant(put, { u: side * 1.2, w: -hd + wall + 0.45, floor, facing: 1 });
}

function plasterRoom(put: FittingPut, base: number, top: number, u0: number, u1: number, v0: number, v1: number): void {
  const tall = top - base, middle = base + tall / 2;
  put('matte', (u0 + u1) / 2, top - 0.012, (v0 + v1) / 2, u1 - u0, 0.02, v1 - v0, FIT.cream);
  put('matte', (u0 + u1) / 2, middle, v0 + 0.012, u1 - u0, tall, 0.02, LOOK.plaster);
  for (const [u, inward] of [[u0, 1], [u1, -1]] as const) put('matte', u + inward * 0.012, middle, (v0 + v1) / 2, 0.02, tall, v1 - v0, LOOK.plaster);
  put('joinery', (u0 + u1) / 2, base + 1.02, v0 + 0.03, u1 - u0, 0.06, 0.035, LOOK.navy);
  for (const [u, inward] of [[u0, 1], [u1, -1]] as const) put('joinery', u + inward * 0.03, base + 1.02, (v0 + v1) / 2, 0.035, 0.06, v1 - v0, LOOK.navy);
}

export function furnishBrickShop(put: FittingPut, st: StandaloneInterior): void {
  const wall = 0.34, edge = st.width / 2 - wall, back = -st.depth / 2 + wall, door = STANDALONE_SPEC.brickDoor * st.width / STANDALONE_SPEC.brickShopScale, floor = 0.13, upstairs = STANDALONE_SPEC.floorHeight + 0.06, seed = 17;
  plasterRoom(put, 0.09, STANDALONE_SPEC.floorHeight - STANDALONE_SPEC.slabThickness - 0.01, -edge, edge, back, door - 0.02);
  plasterRoom(put, STANDALONE_SPEC.floorHeight + 0.01, st.height - STANDALONE_SPEC.slabThickness - 0.01, -edge, edge, back, door - 0.02);

  const wide = edge - 0.3 - 1.5, island = turned(put, 1.5 + wide / 2, -0.1);
  counter(turned(island, 0, 1.06), floor, wide, 0.86, LOOK.navy);
  counter(turned(island, 0, -1.06, Math.PI), floor, wide, 0.86, LOOK.navy);
  island('joinery', 0, floor + 0.46, 0, wide - 0.04, 0.92, 1.4, LOOK.navy);
  register(island, -wide / 2 + 0.5, floor + FIT.counter + 0.022, 1.05);
  for (let i = 0; i < 4; i++) fruitCrate(turned(island, -0.55 + i * 0.52, 0.24), floor + 0.96, 0.48, 0.42, at(GOODS.fruit, i + seed), seed + i);
  for (let i = 0; i < 3; i++) island('goods', -0.7 + i * 0.75, floor + 1.14, -0.4, 0.66, 0.34, 0.3, at(LOOK.goods, i));
  for (let i = 0; i < 3; i++) island('goods', -0.7 + i * 0.75, floor + FIT.counter + 0.12, -1.1, 0.6, 0.18, 0.3, at(LOOK.goods, i + 1));
  shelfWall(turned(put, 2.5, back + 0.05), floor, 4.2, { height: 2.4, depth: 0.42, rows: 5, tint: FIT.oak, stock: 'goods', colors: LOOK.goods, seed });
  shelfWall(turned(put, -1.0, back + 0.05), floor, 2.2, { height: 2.4, depth: 0.42, rows: 5, tint: FIT.oak, stock: 'folded', colors: LOOK.cushions, seed: seed + 3 });
  for (let i = 0; i < 3; i++) for (let turn = 0; turn < 3; turn++) put('ring', edge - 0.12, floor + 2.0, 0.4 + i * 0.62, 0.46 - turn * 0.08, 0.46 - turn * 0.08, 1.1, LOOK.rope, { yaw: Math.PI / 2 });
  for (const u of [1.7, 3.6]) pendant(turned(put, u, -0.1), STANDALONE_SPEC.floorHeight - STANDALONE_SPEC.slabThickness, 1.2, LOOK.navy);

  const desk = turned(put, 2.6, 1.55 - 0.72, Math.PI);
  put('fabric', 2.4, upstairs + 0.013, 0.4, 3.0, 0.024, 2.6, LOOK.rug);
  workstation(desk, upstairs, 1.8, 0.84, FIT.walnut, 1, seed);
  shelfWall(turned(put, 2.8, back + 0.05), upstairs, 3.1, { height: 2.1, depth: 0.34, rows: 5, tint: FIT.walnut, stock: 'spines', colors: LOOK.covers, seed: seed + 6 });
  sofa(turned(put, edge - 0.5, -1.4, -Math.PI / 2), { u: 0, w: 0, floor: upstairs, facing: 1 }, 1.9, 0.84, LOOK.navy, LOOK.cushions[2]);
  cabinet(turned(put, edge - 0.05, 1.3, -Math.PI / 2), { u: 0, w: 0.24, floor: upstairs, facing: 1 }, 1.8, 0.44, 0.8, FIT.oak);
  artwork(turned(put, edge - 0.03, 1.3, -Math.PI / 2), upstairs + 1.65, 1.3, 0.86, seed + 8);
  artwork(turned(put, edge - 0.03, -1.4, -Math.PI / 2), upstairs + 1.7, 1.5, 0.8, seed + 2);
  for (let i = 0; i < 2; i++) put('joinery', -1.4 + i * 0.75, upstairs + 0.28, back + 0.5, 0.66, 0.54, 0.6, FIT.oak, { yaw: i * 0.14 });
  put('joinery', -1.1, upstairs + 0.8, back + 0.48, 0.6, 0.48, 0.52, FIT.oak, { yaw: -0.12 });
}

function rubbish(put: FittingPut, floor: number, seed: number, spread: number): void {
  const random = mulberry32(seed);
  for (let i = 0; i < 4; i++) {
    const size = 0.42 + random() * 0.22, yaw = random() * 6, reach = random() * spread;
    put('ball', Math.sin(yaw) * reach, floor + size * 0.4, Math.cos(yaw) * reach, size, size * 0.86, size * 0.92, LOOK.sack, { yaw });
  }
  for (let i = 0; i < 9; i++) {
    const yaw = random() * 6, reach = spread * (0.4 + random()), size = 0.06 + random() * 0.12;
    put('joinery', Math.sin(yaw) * reach, floor + size * 0.35, Math.cos(yaw) * reach, size * 1.6, size * 0.7, size, i % 3 ? LOOK.grime : LOOK.rust, { yaw: yaw * 2, pitch: 0.12 });
  }
}

function posters(put: FittingPut, y: number, seed: number): void {
  const random = mulberry32(seed);
  for (let i = 0; i < 8; i++) {
    const wide = 0.44 + random() * 0.3, tall = wide * (1.25 + random() * 0.25), u = -1.75 + i * 0.5, up = y + (random() - 0.5) * 0.5, out = 0.005 + (i % 3) * 0.005;
    put('matte', u, up, out, wide, tall, 0.006, random() < 0.5 ? FIT.canvas : at(LOOK.posters, random() * 4));
    put('matte', u, up + tall * 0.18, out + 0.005, wide * 0.8, tall * 0.4, 0.006, at(LOOK.posters, random() * 4));
    for (let line = 0; line < 3; line++) put('matte', u - wide * 0.05 * line, up - tall * (0.14 + line * 0.1), out + 0.005, wide * (0.74 - line * 0.12), tall * 0.04, 0.006, LOOK.sack);
  }
}

function plankStack(put: FittingPut, floor: number, count: number, seed: number): void {
  const random = mulberry32(seed);
  for (let i = 0; i < count; i++) put('joinery', (random() - 0.5) * 0.3, floor + 0.025 + Math.floor(i / 3) * 0.05, -0.22 + (i % 3) * 0.22, 2.2 + random() * 0.5, 0.045, 0.19, LOOK.board, { yaw: (random() - 0.5) * 0.09 });
}

export function furnishAbandoned(put: FittingPut, st: StandaloneInterior): void {
  const wall = STANDALONE_SPEC.abandonedWall, hw = st.width / 2 - wall, hd = st.depth / 2 - wall, front = st.depth / 2 - STANDALONE_SPEC.abandonedFront;
  const floor = 0.09, upstairs = STANDALONE_SPEC.abandonedFloorY + 0.01, random = mulberry32(41);
  for (const [u, v] of [[0, -1.5], [2.8, 1.5]] as const) for (const [collar, tall] of LOOK.pillarCollars) put('matte', u, floor + collar, v, 0.6, tall, 0.6, LOOK.rust);
  for (const [u, v, yaw] of [[-2.5, 2.2, 0.3], [3.4, -3.5, -0.2]] as const) palletLoad(turned(put, u, v, yaw), 0, floor, 0, 0.9, random);
  for (let i = 0; i < 4; i++) pallet(turned(put, hw - 1.1, 2.2, 0.12 * i), 0, floor + i * 0.125, 0);
  plankStack(turned(put, 0.6, -hd + 0.8, 0.04), floor, 12, 5);
  rubbish(turned(put, hw - 1.3, -hd + 1.4), floor, 9, 0.7);
  rubbish(turned(put, -3.2, front - 1.3), floor, 12, 0.6);
  for (let i = 0; i < 4; i++) put('ring', 4.8, floor + 0.1 + i * 0.17, 0, 0.66, 0.66, 2.0, LOOK.sack, { pitch: Math.PI / 2 });
  sofa(turned(put, hw - 0.6, -2.4, -Math.PI / 2 + 0.12), { u: 0, w: 0, floor, facing: 1 }, 2.0, 0.86, LOOK.grime, LOOK.rust);
  posters(turned(put, 1.6, -hd + 0.02), floor + 1.9, 3);
  posters(turned(put, hw - 0.02, 2.6, -Math.PI / 2), floor + 1.9, 8);

  const stairs = -hw + 1.75;
  put('tile', (stairs + hw) / 2, upstairs, (front - hd) / 2, hw - stairs, 0.02, hd + front, LOOK.concrete);
  const desk = turned(put, 2.2, -1.2);
  table(desk, { u: 0, w: 0, floor: upstairs, facing: 1 }, 1.6, 0.86, 0.76, LOOK.board);
  desk('joinery', 0.3, upstairs + 0.79, 0, 0.3, 0.05, 0.22, LOOK.grime, { yaw: 0.5 });
  shelfWall(turned(put, 3.6, -hd + 0.05), upstairs, 3.2, { height: 2.0, depth: 0.4, rows: 4, tint: LOOK.board, stock: 'spines', colors: LOOK.covers, seed: 23 });
  put('fabric', hw - 1.2, upstairs + 0.1, 3.9, 1.0, 0.18, 1.95, FIT.cream, { yaw: 0.1 });
  put('fabric', hw - 1.2, upstairs + 0.24, 3.2, 0.62, 0.13, 0.38, LOOK.grime, { yaw: 0.2 });
  put('fabric', hw - 1.15, upstairs + 0.21, 4.3, 1.04, 0.05, 1.0, LOOK.rust, { yaw: 0.13 });
  palletLoad(turned(put, -1.0, 2.4, 0.2), 0, upstairs, 0, 0.8, random);
  plankStack(turned(put, -0.6, front - 0.7, -0.06), upstairs, 9, 11);
  rubbish(turned(put, 1.2, 4.6), upstairs, 15, 0.8);
  rubbish(turned(put, -3.4, -5.2), upstairs, 19, 0.9);
  palletLoad(turned(put, 5.2, 0.6, -0.15), 0, upstairs, 0, 1.2, random);
  palletLoad(turned(put, -2.6, -2.2, 0.35), 0, upstairs, 0, 0.6, random);
  for (let i = 0; i < 5; i++) put('ring', 5.6, upstairs + 0.1 + i * 0.17, -1.6, 0.66, 0.66, 2.0, LOOK.sack, { pitch: Math.PI / 2 });
  for (const side of [0, 1]) put('fabric', -2.2 + side * 1.4, upstairs + 0.09, 5.3, 0.95, 0.17, 1.9, side ? LOOK.grime : FIT.cream, { yaw: 0.2 - side * 0.35 });
  posters(turned(put, hw - 0.02, -1.0, -Math.PI / 2), upstairs + 1.8, 14);
  posters(turned(put, 0, front - 0.02, Math.PI), upstairs + 1.8, 6);
}
