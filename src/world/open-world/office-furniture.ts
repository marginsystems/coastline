import { OFFICE_FLOOR_SPEC, type OfficeFloorPlan, type OfficeRoomKind, type OfficeRoomPlan } from '../../../sim/world/office-floors.ts';
import { mulberry32 } from '../../../sim/rng.ts';
import { cabinet, chair, drawers, fridge, kitchen, sofa } from './furniture-pieces.ts';
import { turned, type FittingPut } from './interior-put.ts';
import { artwork, cup, FIT, roundTable, shelfWall } from './shop-fixtures.ts';

export const OFFICE = {
  walnut: 0x523724,
  oak: 0xb68d60,
  leather: 0x2f3237,
  felt: 0x5f7a86,
  carpetRugs: [0x6e544a, 0x4c606d, 0x776856],
  sofas: [0x4b5965, 0x6d5847, 0x55695c],
  iron: 0x2d3339,
  steel: 0x9aa4ac,
  white: 0xe9ecee,
  paper: 0xf1eee6,
  screen: 0x122b3a,
  screenBars: [0x3f9fc9, 0x9fd3e6, 0xd9a441, 0x4fae7c],
  panel: 0x1b1f23,
  unit: 0x4a525a,
  vent: 0x23282d,
  machine: 0x2f4d6b,
  cupboards: 0x5f7268,
  bottle: 0xa8cfe0,
  coldTap: 0x2f75b5,
  hotTap: 0xc43c2e,
  ledGreen: 0x56f092,
  ledAmber: 0xffb84d,
  covers: [0x3a4a5c, 0x6b2f28, 0x3e5f43, 0x8a6a2e],
  binders: [0x2f5f7a, 0x8a3b4a, 0x3b4148],
  snacks: [0xc9963a, 0x9e3b33, 0x2f6f9c],
  notes: [0xf0d264, 0xf2a0a8, 0x9fd0b4],
  inset: 0.1,
  reach: 0.72,
  deskTop: 0.74,
  barTop: 1.03,
  screenPitch: 0.12,
} as const;

export const officeSeed = (blockIndex: number, floor: number): number => blockIndex * 7 + floor * 3;

const at = (colors: readonly number[], index: number): number => colors[Math.abs(index) % colors.length] ?? OFFICE.oak;

export function taskChair(put: FittingPut, floor: number, tint: number): void {
  for (let i = 0; i < 5; i++) {
    const yaw = i * Math.PI * 0.4;
    put('joinery', Math.sin(yaw) * 0.15, floor + 0.07, Math.cos(yaw) * 0.15, 0.045, 0.035, 0.3, OFFICE.iron, { yaw });
    put('round', Math.sin(yaw) * 0.28, floor + 0.03, Math.cos(yaw) * 0.28, 0.058, 0.04, 0.058, OFFICE.iron, { yaw: yaw + Math.PI / 2, pitch: Math.PI / 2 });
  }
  put('round', 0, floor + 0.25, 0, 0.055, 0.34, 0.055, OFFICE.steel);
  put('fabric', 0, floor + 0.47, 0.01, 0.5, 0.1, 0.49, tint);
  put('joinery', 0, floor + 0.62, -0.26, 0.06, 0.34, 0.025, OFFICE.iron);
  put('fabric', 0, floor + 0.82, -0.25, 0.47, 0.54, 0.085, tint, { pitch: -0.1 });
  for (const side of [-0.28, 0.28]) {
    put('joinery', side, floor + 0.57, -0.02, 0.03, 0.2, 0.04, OFFICE.iron);
    put('joinery', side, floor + 0.68, 0, 0.06, 0.03, 0.27, OFFICE.iron);
  }
}

function display(put: FittingPut, y: number, w: number, width: number, height: number, pitch: number, seed: number): void {
  const random = mulberry32(seed), rise = Math.cos(pitch), lean = Math.sin(pitch), out = w < 0 ? -0.004 : 0.004;
  put('lamps', 0, y, w, width, height, 0.006, OFFICE.screen, { pitch });
  const bar = (u: number, up: number, across: number, tall: number, tint: number): void => {
    put('lamps', u * width, y + up * height * rise, w + out + up * height * lean, across * width, tall * height, 0.006, tint, { pitch });
  };
  bar(0, 0.42, 0.94, 0.05, OFFICE.screenBars[0]);
  for (let line = 0; line < 5; line++) {
    const across = 0.16 + random() * 0.22;
    bar(-0.44 + across / 2, 0.26 - line * 0.13, across, 0.04, OFFICE.screenBars[1]);
  }
  for (let column = 0; column < 5; column++) {
    const tall = 0.14 + random() * 0.5;
    bar(0.06 + column * 0.09, -0.38 + tall / 2, 0.055, tall, at(OFFICE.screenBars, column));
  }
}

function monitor(put: FittingPut, u: number, y: number, w: number, width: number, yaw = 0): void {
  const stand = turned(put, u, w, yaw);
  stand('joinery', 0, y + 0.008, 0, 0.22, 0.016, 0.16, OFFICE.iron);
  stand('joinery', 0, y + 0.12, 0.02, 0.04, 0.22, 0.025, OFFICE.iron);
  stand('joinery', 0, y + 0.28, 0, width, width * 0.58, 0.028, OFFICE.iron, { pitch: OFFICE.screenPitch });
  display(stand, y + 0.28, -0.016, width - 0.03, width * 0.58 - 0.03, OFFICE.screenPitch, Math.round(u * 100 + w * 1000) + 99);
}

export function workstation(put: FittingPut, floor: number, width: number, depth: number, tint: number, screens: number, seed: number): void {
  const top = floor + OFFICE.deskTop, surface = top + 0.02, random = mulberry32(seed);
  put('joinery', 0, top, 0, width, 0.036, depth, tint);
  put('joinery', 0, floor + 0.47, depth / 2 - 0.05, width - 0.1, 0.42, 0.022, tint);
  put('joinery', -width / 2 + 0.03, floor + 0.36, 0, 0.034, 0.72, depth - 0.06, tint);
  drawers(put, { u: width / 2 - 0.24, w: 0.02, floor, facing: -1 }, 0.4, depth - 0.12, 0.7, 3, tint);
  for (let i = 0; i < screens; i++) {
    const side = screens === 1 ? 0 : i ? 0.29 : -0.29;
    monitor(put, side - 0.06, surface, depth * 0.2, 0.54, -side * 0.5);
  }
  put('joinery', -0.06, surface + 0.01, -depth * 0.2, 0.42, 0.018, 0.14, OFFICE.iron);
  put('ball', 0.24, surface + 0.012, -depth * 0.2, 0.065, 0.034, 0.1, OFFICE.iron);
  for (let sheet = 0; sheet < 3; sheet++) put('joinery', -width / 2 + 0.24, surface + 0.004 + sheet * 0.007, -0.05 + sheet * 0.02, 0.21, 0.007, 0.29, OFFICE.paper, { yaw: (random() - 0.5) * 0.4 });
  cup(put, width / 2 - 0.2, surface, -depth * 0.12);
}

function deskLamp(put: FittingPut, u: number, y: number, w: number): void {
  put('round', u, y + 0.012, w, 0.15, 0.024, 0.15, FIT.brass);
  put('round', u, y + 0.19, w, 0.018, 0.34, 0.018, FIT.brass);
  put('cone', u, y + 0.38, w, 0.26, 0.16, 0.26, FIT.cream);
  put('lamps', u, y + 0.296, w, 0.1, 0.012, 0.1, FIT.lamp);
}

function visitorChair(put: FittingPut, floor: number, tint: number): void {
  chair(put, { u: 0, w: 0, floor, facing: 1 }, OFFICE.walnut, tint);
}

interface Room {
  readonly plan: OfficeRoomPlan;
  readonly put: FittingPut;
  readonly floor: number;
  readonly outer: number;
  readonly inward: 1 | -1;
  readonly mid: number;
  readonly seed: number;
}

function outerWall({ put, outer, inward }: Room, v: number): FittingPut {
  return turned(put, outer + inward * OFFICE.inset, v, inward * Math.PI / 2);
}

function privateOffice(room: Room, chairV: number, facing: 1 | -1, books: number): void {
  const { plan, put, floor, outer, inward, mid, seed } = room, back = facing > 0 ? plan.v0 : plan.v1, turn = facing > 0 ? 0 : Math.PI;
  const desk = turned(put, mid, chairV + facing * OFFICE.reach, turn), wall = turned(put, mid, back + facing * OFFICE.inset, turn);
  put('fabric', mid, floor + 0.013, chairV + facing * 1.35, 2.9, 0.024, 2.3, at(OFFICE.carpetRugs, seed));
  workstation(desk, floor, 1.8, 0.86, OFFICE.walnut, 1, seed);
  deskLamp(desk, -0.72, floor + OFFICE.deskTop + 0.02, 0.24);
  for (const side of [-0.45, 0.45]) visitorChair(turned(desk, side, 1.0, Math.PI + side * 0.3), floor, at(OFFICE.sofas, seed));
  if (books) shelfWall(turned(wall, 0, 0.01), floor, books, { height: 2.1, depth: 0.34, rows: 5, tint: OFFICE.walnut, stock: 'spines', colors: OFFICE.covers, seed });
  else artwork(turned(wall, 0, -0.02), floor + 1.62, 1.5, 0.92, seed * 5 + 1);
  const side = turned(put, outer + inward * OFFICE.inset, chairV + facing * 2.2, inward * Math.PI / 2);
  cabinet(side, { u: 0, w: 0.22, floor, facing: 1 }, 2.0, 0.42, 0.74, OFFICE.walnut);
  for (const [i, u] of [-0.7, -0.6, 0.75].entries()) side('joinery', u, floor + 0.84, 0.2, 0.07, 0.2 + i * 0.02, 0.22, at(OFFICE.binders, i + seed));
  artwork(turned(side, 0, -0.02), floor + 1.55, 1.2, 0.86, seed * 5 + 2);
}

function lounge({ put, floor, mid, seed }: Room, v: number): void {
  put('fabric', mid, floor + 0.013, v, 3.0, 0.024, 2.5, at(OFFICE.carpetRugs, seed + 1));
  sofa(put, { u: mid, w: v - 1.0, floor, facing: 1 }, 2.1, 0.86, at(OFFICE.sofas, seed), FIT.brass);
  for (const side of [-1, 1]) sofa(turned(put, mid + side * 1.55, v + 0.35, -side * Math.PI / 2), { u: 0, w: 0, floor, facing: 1 }, 0.95, 0.82, at(OFFICE.sofas, seed + 1), FIT.cream);
  put('joinery', mid, floor + 0.38, v + 0.25, 1.15, 0.04, 0.62, OFFICE.walnut);
  put('joinery', mid, floor + 0.16, v + 0.25, 1.0, 0.024, 0.5, OFFICE.walnut);
  for (const u of [-0.52, 0.52]) for (const w of [-0.26, 0.26]) put('joinery', mid + u, floor + 0.18, v + 0.25 + w, 0.045, 0.36, 0.045, OFFICE.walnut);
  for (let i = 0; i < 3; i++) put('joinery', mid - 0.26, floor + 0.408 + i * 0.014, v + 0.25, 0.21, 0.013, 0.28, at(OFFICE.binders, i), { yaw: i * 0.25 });
  cup(put, mid + 0.25, floor + 0.4, v + 0.18);
}

function conference({ plan, put, floor, mid, seed }: Room): void {
  const center = (plan.v0 + plan.v1) / 2 + 0.12, wide = plan.u1 - plan.u0, length = 3.9;
  put('joinery', mid, floor + 0.735, center, length, 0.05, 1.3, OFFICE.walnut);
  put('joinery', mid, floor + 0.69, center, length - 0.3, 0.05, 1.0, OFFICE.walnut);
  put('joinery', mid, floor + 0.763, center, length * 0.42, 0.012, 0.16, OFFICE.iron);
  for (const side of [-1, 1]) {
    put('joinery', mid + side * 1.25, floor + 0.35, center, 0.12, 0.66, 0.8, OFFICE.walnut);
    put('joinery', mid + side * 1.25, floor + 0.02, center, 0.3, 0.036, 0.95, OFFICE.iron);
    for (let i = 0; i < 4; i++) if (side < 0 || i % 3 === 0) taskChair(turned(put, mid - 1.44 + i * 0.96, center + side * 0.98, (side > 0 ? Math.PI : 0) + Math.sin(i * 3 + seed) * 0.16), floor, OFFICE.leather);
    for (let i = 0; i < 4; i++) if ((i + seed) % 2) put('joinery', mid - 1.44 + i * 0.96, floor + 0.767, center + side * 0.42, 0.21, 0.012, 0.29, OFFICE.paper, { yaw: Math.sin(i * 7) * 0.2 });
    cup(put, mid + side * 0.96, floor + 0.76, center - side * 0.36);
  }
  put('joinery', mid, floor + 1.66, plan.v0 + 0.13, 2.1, 1.22, 0.05, OFFICE.iron);
  display(turned(put, mid, plan.v0 + 0.16), floor + 1.66, 0, 2.02, 1.14, 0, seed);
  const board = turned(put, plan.u0 + 0.13, center, Math.PI / 2);
  board('joinery', 0, floor + 1.52, 0.01, 2.0, 1.1, 0.03, OFFICE.steel);
  board('matte', 0, floor + 1.52, 0.028, 1.92, 1.02, 0.01, OFFICE.white);
  board('joinery', 0, floor + 0.96, 0.06, 0.9, 0.02, 0.08, OFFICE.steel);
  for (let i = 0; i < 6; i++) board('matte', -0.6 + (i % 3) * 0.3, floor + 1.74 - Math.floor(i / 3) * 0.28, 0.035, 0.18, 0.18, 0.006, at(OFFICE.notes, i + seed));
  for (let i = 0; i < 4; i++) board('matte', 0.55, floor + 1.82 - i * 0.13, 0.034, 0.5 - i * 0.07, 0.018, 0.005, OFFICE.iron);
  if (wide > 6) artwork(turned(put, plan.u1 - 0.12, center, -Math.PI / 2), floor + 1.6, 1.2, 0.86, seed * 3 + 2);
}

function breakRoom(room: Room): void {
  const { plan, put, floor, outer, inward, mid, seed } = room, center = (plan.v0 + plan.v1) / 2, long = 3.6, wall = outerWall(room, center);
  kitchen(wall, { u: 0, w: 0.35, floor, facing: 1 }, long, OFFICE.cupboards, true);
  fridge(wall, { u: -inward * (long / 2 + 0.55), w: 0.4, floor, facing: 1 }, 0.82, 0.76, 1.9);
  const machine = turned(put, outer + inward * 2.6, plan.v0 + OFFICE.inset);
  machine('joinery', 0, floor + 0.94, 0.36, 0.98, 1.86, 0.7, OFFICE.machine);
  for (let row = 0; row < 4; row++) {
    machine('goods', -0.12, floor + 0.62 + row * 0.3, 0.7, 0.66, 0.2, 0.06, at(OFFICE.snacks, row + seed));
    machine('metal', -0.12, floor + 0.505 + row * 0.3, 0.715, 0.7, 0.014, 0.07, OFFICE.steel);
  }
  machine('glass', -0.12, floor + 1.07, 0.752, 0.74, 1.26, 0.01, FIT.glass);
  machine('lamps', 0.38, floor + 1.32, 0.716, 0.12, 0.09, 0.01, OFFICE.screenBars[1]);
  machine('joinery', -0.12, floor + 0.28, 0.715, 0.7, 0.16, 0.02, OFFICE.iron);
  const table = turned(put, mid + inward * 0.35, center + 1.35);
  roundTable(table, floor, 1.05, FIT.oak);
  for (let seat = 0; seat < 4; seat++) {
    const yaw = seat * Math.PI / 2 + 0.6;
    visitorChair(turned(table, Math.sin(yaw) * 0.8, Math.cos(yaw) * 0.8, yaw + Math.PI), floor, at(OFFICE.sofas, seed + seat));
  }
  cup(table, 0.2, floor + FIT.tableTop + 0.018, 0.1);
  const bar = turned(put, mid + 0.55, center - 1.45);
  bar('round', 0, floor + 0.02, 0, 0.44, 0.03, 0.44, OFFICE.iron);
  bar('round', 0, floor + 0.52, 0, 0.06, 1.0, 0.06, OFFICE.iron);
  bar('round', 0, floor + OFFICE.barTop, 0, 0.7, 0.036, 0.7, FIT.oak);
  cup(bar, -0.12, floor + OFFICE.barTop + 0.018, 0.08);
}

function serverRoom(room: Room): void {
  const { plan, put, floor, inward, seed, outer } = room, random = mulberry32(seed), racks = 7, step = 0.92;
  for (let rack = 0; rack < racks; rack++) {
    const spot = turned(outerWall(room, plan.v0 + 1.3 + rack * step), 0, 0.5);
    spot('joinery', 0, floor + 1.03, -0.02, 0.84, 2.04, 0.92, OFFICE.iron);
    spot('joinery', 0, floor + 1.03, 0.445, 0.76, 1.94, 0.03, OFFICE.panel);
    for (let unit = 0; unit < 9; unit++) {
      const y = floor + 0.2 + unit * 0.205;
      spot('metal', 0, y, 0.462, 0.68, 0.15, 0.02, unit % 3 === 1 ? OFFICE.steel : OFFICE.unit);
      for (let light = 0; light < 3; light++) if (random() < 0.7) spot('lamps', -0.28 + light * 0.05, y + 0.03, 0.474, 0.018, 0.018, 0.008, random() < 0.8 ? OFFICE.ledGreen : OFFICE.ledAmber);
      spot('metal', 0.12, y - 0.01, 0.474, 0.32, 0.05, 0.01, OFFICE.vent);
    }
  }
  put('metal', outer + inward * 0.6, floor + 2.5, (plan.v0 + plan.v1) / 2, 0.42, 0.06, plan.v1 - plan.v0 - 0.5, OFFICE.steel);
  for (let run = 0; run < 3; run++) put('round', outer + inward * (0.48 + run * 0.1), floor + 2.56, (plan.v0 + plan.v1) / 2, 0.05, plan.v1 - plan.v0 - 0.6, 0.05, at(OFFICE.binders, run), { pitch: Math.PI / 2 });
  const desk = turned(put, outer + inward * 4.0, plan.v0 + 0.62, Math.PI);
  workstation(desk, floor, 1.5, 0.7, OFFICE.oak, 2, seed);
  taskChair(turned(desk, 0, -0.68), floor, OFFICE.leather);
  const cooler = turned(put, outer + inward * 2.4, plan.v0 + OFFICE.inset);
  cooler('joinery', 0, floor + 0.95, 0.3, 1.0, 1.9, 0.56, OFFICE.white);
  for (let slat = 0; slat < 9; slat++) cooler('metal', 0, floor + 0.35 + slat * 0.09, 0.59, 0.82, 0.03, 0.02, OFFICE.steel, { pitch: 0.5 });
  cooler('lamps', 0.3, floor + 1.62, 0.584, 0.16, 0.07, 0.008, OFFICE.ledGreen);
}

const DESKS = [
  { u: -0.5, v: -3.78, yaw: 0, seated: false },
  { u: 1.2, v: -3.78, yaw: 0, seated: true },
  { u: 0.5, v: -6.22, yaw: Math.PI, seated: false },
  { u: -1.2, v: -6.22, yaw: Math.PI, seated: true },
] as const;

function openPlan(put: FittingPut, plan: OfficeFloorPlan, floor: number, seed: number): void {
  const { stairCenterU: mid } = plan, west = mid - OFFICE_FLOOR_SPEC.corridorHalfU, east = mid + OFFICE_FLOOR_SPEC.corridorHalfU;
  for (const [i, { u, v, yaw, seated }] of DESKS.entries()) {
    const desk = turned(put, mid + u, v, yaw);
    workstation(desk, floor, 1.6, 0.76, OFFICE.oak, 2, seed + i);
    if (seated) taskChair(turned(desk, -0.05, -OFFICE.reach, Math.sin(seed + i * 5) * 0.4), floor, OFFICE.leather);
    desk('fabric', 0, floor + 0.93, 0.42, 1.66, 0.62, 0.05, OFFICE.felt);
    desk('joinery', 0, floor + 1.25, 0.42, 1.68, 0.024, 0.06, OFFICE.oak);
    for (let note = 0; note < 3; note++) desk('matte', -0.6 + note * 0.13, floor + 1.06 + (note % 2) * 0.05, 0.39, 0.09, 0.09, 0.006, at(OFFICE.notes, note + seed));
  }
  const copier = turned(put, east - 0.42, -2.1, -Math.PI / 2);
  copier('joinery', 0, floor + 0.36, 0, 0.72, 0.7, 0.6, OFFICE.white);
  for (const y of [0.2, 0.4, 0.6]) copier('joinery', 0, floor + y, 0.3, 0.64, 0.17, 0.02, OFFICE.white);
  copier('joinery', 0, floor + 0.84, 0, 0.74, 0.22, 0.62, OFFICE.iron);
  copier('joinery', 0, floor + 0.98, -0.02, 0.7, 0.06, 0.56, OFFICE.white);
  copier('lamps', 0.2, floor + 0.98, 0.29, 0.16, 0.05, 0.01, OFFICE.screenBars[1]);
  const water = turned(put, west + 0.36, -1.7, Math.PI / 2);
  water('joinery', 0, floor + 0.5, 0, 0.32, 1.0, 0.32, OFFICE.white);
  water('round', 0, floor + 1.19, 0, 0.27, 0.34, 0.27, OFFICE.bottle);
  water('round', 0, floor + 1.03, 0, 0.14, 0.05, 0.14, OFFICE.bottle);
  for (const [side, tint] of [[-0.06, OFFICE.coldTap], [0.06, OFFICE.hotTap]] as const) water('joinery', side, floor + 0.84, 0.17, 0.035, 0.05, 0.05, tint);
  for (const [i, v] of [-3.1, -7.0].entries()) {
    artwork(turned(put, west + 0.11, v, Math.PI / 2), floor + 1.62, 1.2, 0.86, seed + i * 7 + 3);
    artwork(turned(put, east - 0.11, v - 0.7, -Math.PI / 2), floor + 1.62, 1.2, 0.86, seed + i * 7 + 5);
  }
}

const FURNISH: Readonly<Record<OfficeRoomKind, (room: Room) => void>> = {
  conf: conference,
  break: breakRoom,
  server: serverRoom,
  exec0: (room) => {
    privateOffice(room, room.plan.v0 + 1.1, 1, 2.6);
    lounge(room, room.plan.v1 - 2.4);
  },
  mgr: (room) => privateOffice(room, room.plan.v0 + 0.9, 1, 0),
  exec1: (room) => {
    privateOffice(room, room.plan.v1 - 0.9, -1, 0);
    lounge(room, room.plan.v0 + 2.3);
  },
};

export function furnishOfficeFloor(put: FittingPut, plan: OfficeFloorPlan, seed: number): void {
  const floor = plan.floorY + 0.04;
  for (const [i, room] of plan.rooms.entries()) {
    const west = room.u0 < plan.stairCenterU - 2, inward = west ? 1 : -1;
    FURNISH[room.kind]({ plan: room, put, floor, outer: west ? room.u0 : room.u1, inward, mid: (room.u0 + room.u1) / 2, seed: seed + i * 13 });
  }
  openPlan(put, plan, floor, seed);
}
