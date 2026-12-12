import { DISPLAY_GLASS, displayCaseFrame } from '../../../sim/world/building-facade.ts';
import type { AddPart } from './town-architecture.ts';

const ROOM = {
  inside: [0x5c5149, 0x5a6264, 0x554d44, 0x39383b],
  curtain: [0xcbc0ac, 0x9d9285, 0xa9a897, 0xa0846e],
  shelf: [0x75614b, 0x414e4a, 0x796756],
  pillows: [0xb5936f, 0x7c7967, 0x9e735b],
  olive: [0x4d604a, 0x657252, 0x3f5448],
  metal: 0x42433f,
  casing: 0xaca99d,
  shadow: 0x343036,
  floor: 0x715d4d,
  glazing: 0xa8b7b5,
  pleatCount: 5,
  roomLamp: 0xc89461,
  clay: 0x7a5344,
} as const;

interface RoomView {
  readonly x: number; readonly y: number; readonly width: number; readonly height: number;
  readonly variant: number;
}

function curtains(add: AddPart, view: RoomView, bottom: number): void {
  const { x, y, width, height, variant } = view;
  const fabric = ROOM.curtain[variant % ROOM.curtain.length] ?? ROOM.curtain[0];
  for (const side of [-1, 1]) {
    const gather = width * (variant % 4 === 1 ? 0.35 : side > 0 ? 0.19 : 0.26);
    const fold = gather / ROOM.pleatCount;
    for (let i = 0; i < ROOM.pleatCount; i++) {
      add('metal', x + side * (width / 2 - fold * (i + 0.6)), y + height * 0.03, 0.49 + (i % 2) * 0.058,
        [fold * 1.18, height * (i % 2 === 1 ? 0.79 : 0.83), 0.092], fabric);
    }
    if (variant % 4 === 3) add('metal', x + side * (width / 2 - gather / 2), bottom + height * 0.37, 0.565, [gather, 0.05, 0.05], ROOM.floor);
  }
}

function plant(add: AddPart, x: number, y: number, depth: number, size: number, variant: number): void {
  const greens = ROOM.olive[variant % ROOM.olive.length] ?? ROOM.olive[0];
  add('metal', x, y + size * 0.25, depth, [size * 0.62, size * 0.5, size * 0.57], ROOM.clay);
  add('metal', x, y + size * 0.54, depth, [size * 0.067, size * 0.32, size * 0.067], ROOM.floor);
  for (const axis of [-1, 0, 1]) {
    add('metal', x + axis * size * 0.22, y + size * (0.76 - Math.abs(axis) * 0.1), depth - axis * size * 0.13,
      [size * 0.35, size * 0.33, size * 0.29], axis === 0 ? greens : ROOM.olive[1], 0, true);
  }
}

export function windowRoom(add: AddPart, view: RoomView): void {
  const { x, y, width, height, variant } = view;
  const { frame, depth: paneDepth, thickness } = DISPLAY_GLASS;
  const bottom = y - height / 2;
  const back = ROOM.inside[variant % ROOM.inside.length] ?? ROOM.inside[0];
  const shelf = ROOM.shelf[variant % ROOM.shelf.length] ?? ROOM.shelf[0];
  add('wall', x, y, 0.12, [width * 0.99, height, 0.132], back);
  add('metal', x, bottom + 0.02, 0.41, [width, 0.074, 0.7], ROOM.floor);
  for (const side of [-1, 1]) {
    add('metal', x + side * (width / 2 - frame / 2), y, 0.41, [frame, height, 0.68], ROOM.shadow);
  }
  add('window', x, y, paneDepth, [width - frame, height - frame, thickness], ROOM.glazing);
  for (const part of displayCaseFrame(x, y, width, height)) add('metal', part.u, part.y, part.outset, part.size, ROOM.casing);
  curtains(add, view, bottom);
  const sofa = width * 0.58, tall = Math.min(0.56, height * 0.28);
  add('metal', x, bottom + tall * 0.43, 0.41, [sofa, tall * 0.83, 0.39], shelf);
  add('metal', x, bottom + tall * 0.73, 0.255, [sofa, tall * 0.6, 0.13], shelf);
  add('metal', x - sofa * 0.23, bottom + tall * 0.82, 0.49, [sofa * 0.23, tall * 0.35, 0.13], ROOM.pillows[variant % ROOM.pillows.length] ?? shelf);
  plant(add, x + width * 0.34, bottom + 0.06, 0.47, Math.min(width * 0.22, height * 0.56), variant);
  if (variant % 3 === 0) {
    const lampX = x - width * 0.31;
    add('metal', lampX, bottom + height * 0.24, 0.36, [0.05, height * 0.45, 0.06], ROOM.floor);
    add('lit', lampX, bottom + height * 0.49, 0.39, [width * 0.12, height * 0.11, 0.19], ROOM.roomLamp);
  }
}

export function balconyProps(add: AddPart, x: number, deck: number, width: number, depth: number, variant: number, centreClear = false): void {
  const side = variant % 2 ? 1 : -1;
  const left = x + side * width * 0.29;
  plant(add, left, deck + 0.13, depth * 0.78, Math.min(0.58, width * 0.23), variant);
  if (width < 2.1) return;
  if (variant % 4 === 1) {
    plant(add, x - side * width * 0.3, deck + 0.13, depth * 0.71, Math.min(0.77, width * 0.27), variant + 1);
    return;
  }
  const seat = x - side * width * (centreClear ? 0.29 : 0.21);
  add('metal', seat, deck + 0.56, depth * 0.59, [0.49, 0.12, 0.5], ROOM.shelf[1]);
  add('metal', seat, deck + 0.8, depth * 0.39, [0.49, 0.46, 0.094], ROOM.shelf[1]);
  for (const leg of [-1, 1]) add('metal', seat + leg * 0.18, deck + 0.31, depth * 0.59, [0.055, 0.39, 0.43], ROOM.metal);
  if (!centreClear && variant % 3 === 0) {
    add('wall', x + side * width * 0.12, deck + 0.57, depth * 0.67, [0.52, 0.083, 0.47], ROOM.casing);
    add('metal', x + side * width * 0.12, deck + 0.33, depth * 0.67, [0.09, 0.41, 0.09], ROOM.metal);
  }
}
