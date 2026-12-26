import type { HomeRoom, HomeRoomName, HomeRooms } from '../../../sim/world/home-rooms.ts';
import type { HomeCell, HomePrint } from './home-art.ts';
import { cellShape } from './home-art.ts';
import type { HomeStyle } from './home-pieces.ts';
import { roundShade } from './home-pieces.ts';
import type { FittingPut } from './interior-put.ts';
import { dressWindow, type RoomWindow } from './residence-windows.ts';

type Side = 'rear' | 'street' | 'left' | 'right';
type Along = readonly [from: 'low' | 'mid' | 'high', offset: number];

interface Picture { readonly room: HomeRoomName; readonly side: Side; readonly along: Along; readonly y: number; readonly width: number; readonly cells: readonly HomeCell[]; readonly least?: number }
interface Rug { readonly room: HomeRoomName; readonly at: readonly [Along, Along]; readonly width: number; readonly turned?: boolean; readonly shift: number }
interface View { readonly room: HomeRoomName; readonly side: Side; readonly along: Along; readonly y: number; readonly width: number; readonly height: number; readonly curtains: number }

export const HOME_DECOR = {
  pictures: [
    { room: 'foyer', side: 'left', along: ['high', -0.95], y: 1.6, width: 0.62, cells: ['botanical', 'palm'] },
    { room: 'foyer', side: 'rear', along: ['low', 1.02], y: 1.62, width: 1.3, cells: ['photos', 'hills'] },
    { room: 'living', side: 'rear', along: ['low', 1.25], y: 1.72, width: 1.2, cells: ['sea', 'surf'] },
    { room: 'living', side: 'left', along: ['low', 1.1], y: 1.62, width: 0.72, cells: ['shapes', 'botanical'] },
    { room: 'living', side: 'street', along: ['high', -1.35], y: 1.62, width: 0.72, cells: ['palm', 'shapes'], least: 9 },
    { room: 'study', side: 'right', along: ['high', -0.95], y: 1.62, width: 0.6, cells: ['surf', 'hills'] },
    { room: 'kitchen', side: 'right', along: ['high', -0.85], y: 1.95, width: 0.42, cells: ['clock', 'clock'] },
    { room: 'kitchen', side: 'left', along: ['low', 0.75], y: 1.68, width: 0.56, cells: ['botanical', 'shapes'] },
    { room: 'dining', side: 'right', along: ['mid', 0], y: 1.78, width: 1.9, cells: ['coast', 'coast'] },
    { room: 'dining', side: 'left', along: ['low', 0.85], y: 1.62, width: 0.68, cells: ['shapes', 'palm'] },
    { room: 'master', side: 'rear', along: ['mid', -0.2], y: 1.86, width: 1.5, cells: ['coast', 'hills'] },
    { room: 'master', side: 'left', along: ['high', -1.1], y: 1.62, width: 0.66, cells: ['palm', 'botanical'] },
    { room: 'bath', side: 'rear', along: ['mid', 0], y: 1.85, width: 1.1, cells: ['sea', 'surf'] },
    { room: 'guest', side: 'right', along: ['low', 1.15], y: 1.62, width: 1, cells: ['surf', 'sea'] },
    { room: 'guest', side: 'left', along: ['low', 1.6], y: 1.62, width: 0.62, cells: ['shapes', 'palm'] },
  ],
  rugs: [
    { room: 'living', at: [['high', -2.95], ['mid', 0.1]], width: 4.1, turned: true, shift: 0 },
    { room: 'foyer', at: [['mid', 0.2], ['mid', 0.4]], width: 2.6, turned: true, shift: 1 },
    { room: 'dining', at: [['mid', 0.35], ['mid', 0]], width: 4, shift: 2 },
    { room: 'master', at: [['mid', -0.2], ['low', 2.15]], width: 3.4, shift: 3 },
    { room: 'guest', at: [['mid', 0], ['low', 2.95]], width: 2, shift: 1 },
    { room: 'bath', at: [['mid', 0], ['low', 1.45]], width: 1.2, shift: 0 },
    { room: 'kitchen', at: [['low', 1.4], ['low', 1.3]], width: 2.7, shift: 3 },
    { room: 'study', at: [['mid', 0.1], ['mid', 0.3]], width: 1.8, turned: true, shift: 2 },
  ],
  rugCells: ['rugCoast', 'rugTerra', 'rugSage', 'rugIndigo'],
  rug: { base: 0.012, print: 0.022, margin: 0.03 },
  windows: [
    { room: 'master', side: 'rear', along: ['mid', 2.55], y: 1.68, width: 1.05, height: 1.3, curtains: 9 },
    { room: 'master', side: 'rear', along: ['mid', -2.95], y: 1.68, width: 1.05, height: 1.3, curtains: 9 },
    { room: 'guest', side: 'rear', along: ['mid', 0], y: 1.75, width: 1.15, height: 1.1, curtains: 99 },
    { room: 'kitchen', side: 'left', along: ['mid', 0.15], y: 1.68, width: 1.4, height: 1.2, curtains: 0 },
    { room: 'study', side: 'left', along: ['mid', 0.3], y: 1.78, width: 1.3, height: 1, curtains: 0 },
  ],
  frame: { over: 0.07, thick: 0.03, face: 0.034, bare: 'clock' },
  lamp: { wide: 7, size: 0.48, height: 0.055, rim: 0.62, rimHeight: 0.035, ceiling: 3.04, tint: 0xc2a162 },
  curtain: { share: 0.27, folds: 7, deep: 0.05, out: 0.11, top: 2.74, bottom: 0.1, wave: 0.028, rod: 0.03, over: 0.24, lap: 1.2, rodTint: 0x4a4138 },
} as const satisfies { readonly pictures: readonly Picture[]; readonly rugs: readonly Rug[]; readonly windows: readonly View[]; readonly rugCells: readonly HomeCell[]; readonly [key: string]: unknown };

const D = HOME_DECOR;
const INWARD: Readonly<Record<Side, number>> = { rear: 0, left: Math.PI / 2, street: Math.PI, right: -Math.PI / 2 };

interface WallSpot { readonly x: number; readonly z: number; readonly yaw: number; readonly side: Side }

const measure = (middle: number, span: number, [from, offset]: Along): number => middle + offset + (from === 'low' ? -span / 2 : from === 'high' ? span / 2 : 0);

function floorSpot(room: HomeRoom, mirror: 1 | -1, [across, deep]: readonly [Along, Along]): readonly [number, number] {
  return [measure(room.x * mirror, room.width, across) * mirror, measure(room.z, room.depth, deep)];
}

export function wallSpot(room: HomeRoom, mirror: 1 | -1, side: Side, along: Along): WallSpot {
  if (side === 'rear' || side === 'street') {
    return { x: floorSpot(room, mirror, [along, along])[0], z: room.z + (side === 'rear' ? -1 : 1) * room.depth / 2, yaw: INWARD[side], side };
  }
  const shown: Side = mirror > 0 ? side : side === 'left' ? 'right' : 'left';
  return { x: room.x + (shown === 'left' ? -1 : 1) * room.width / 2, z: measure(room.z, room.depth, along), yaw: INWARD[shown], side: shown };
}

const named = (inside: HomeRooms, name: HomeRoomName): readonly HomeRoom[] => inside.rooms.filter((room) => room.name === name);

export interface HungPicture { readonly cell: HomeCell; readonly spot: WallSpot; readonly y: number; readonly width: number; readonly height: number }

export function homePictures(inside: HomeRooms, pick: number): HungPicture[] {
  const pictures: readonly Picture[] = D.pictures;
  return pictures.flatMap(({ room: name, side, along, y, width, cells, least = 0 }, i) => named(inside, name).flatMap((room) => {
    const cell = cells[(pick + i) % cells.length];
    return cell && room.width >= least ? [{ cell, spot: wallSpot(room, inside.mirror, side, along), y, width, height: width * cellShape(cell) }] : [];
  }));
}

export function homeSheetPrints(inside: HomeRooms, floor: number, form: number, pick: number): HomePrint[] {
  const { face, bare } = D.frame, rugs: readonly Rug[] = D.rugs;
  const hung = homePictures(inside, pick).map(({ cell, spot: { x, z, yaw }, y, width }): HomePrint => {
    const out = cell === bare ? face / 2 : face;
    return { cell, at: [x + Math.sin(yaw) * out, y, z + Math.cos(yaw) * out], width, yaw };
  });
  const laid = rugs.flatMap(({ room: name, at, width, turned = false, shift }) => named(inside, name).map((room): HomePrint => {
    const [x, z] = floorSpot(room, inside.mirror, at);
    return { cell: D.rugCells[(form + shift) % D.rugCells.length] ?? D.rugCells[0], at: [x, floor + D.rug.print, z], width, yaw: turned ? Math.PI / 2 : 0, flat: true };
  }));
  return [...hung, ...laid];
}

export function homeViews(inside: HomeRooms, floor: number): RoomWindow[] {
  const views: readonly View[] = D.windows;
  return views.flatMap(({ room: name, side, along, y, width, height, curtains }) => named(inside, name).map((room): RoomWindow => {
    const spot = wallSpot(room, inside.mirror, side, along), upright = spot.side === 'left' || spot.side === 'right';
    const middle = upright ? room.z : room.x, span = upright ? room.depth : room.width;
    return {
      wall: { face: spot.side === 'rear' ? 'back' : spot.side === 'street' ? 'front' : spot.side, surface: upright ? spot.x : spot.z, from: middle - span / 2, to: middle + span / 2, floor, ceiling: D.lamp.ceiling, opening: null, garage: false },
      along: upright ? spot.z : spot.x, y, width, height, grid: [2, 2], curtains: room.width > curtains,
    };
  }));
}

export function homeLampSpots({ rooms }: HomeRooms): { readonly x: number; readonly z: number }[] {
  return rooms.flatMap(({ x, z, width }) => width > D.lamp.wide ? [{ x: x - width / 4, z }, { x: x + width / 4, z }] : [{ x, z }]);
}

function drapes(put: FittingPut, bay: { readonly x: number; readonly width: number }, front: number, colour: number): void {
  const { share, folds, deep, out, top, bottom, wave, rod, over, lap, rodTint } = D.curtain, gather = bay.width * share, fold = gather / folds;
  for (const side of [-1, 1]) for (let i = 0; i < folds; i++) {
    put('fabric', bay.x + side * (bay.width / 2 + over / 2 - fold * (i + 0.5)), (top + bottom) / 2, front - out + (i % 2 ? wave : -wave), fold * lap, top - bottom, deep, colour);
  }
  put('round', bay.x, top + rod, front - out, rod, bay.width + over * 2, rod, rodTint, { yaw: Math.PI / 2, pitch: Math.PI / 2 });
}

export function dressHome(put: FittingPut, inside: HomeRooms, bay: { readonly x: number; readonly width: number }, front: number, floor: number, style: HomeStyle): void {
  const { over, thick, bare } = D.frame, { size, height, rim, rimHeight, ceiling } = D.lamp;
  for (const { cell, spot: { x, z, yaw }, y, width, height: tall } of homePictures(inside, style.pick)) {
    if (cell !== bare) put('joinery', x + Math.sin(yaw) * thick / 2, y, z + Math.cos(yaw) * thick / 2, width + over, tall + over, thick, style.wood, { yaw });
  }
  for (const { at: [x, , z], width, yaw = 0, cell, flat } of homeSheetPrints(inside, floor, 0, style.pick)) {
    if (flat) put('fabric', x, floor + D.rug.base / 2, z, width - D.rug.margin, D.rug.base, width * cellShape(cell) - D.rug.margin, style.accent, { yaw });
  }
  for (const { x, z } of homeLampSpots(inside)) {
    put('round', x, ceiling - rimHeight / 2, z, rim, rimHeight, rim, D.lamp.tint);
    roundShade(put, x, ceiling - height / 2, z, size, height);
  }
  homeViews(inside, floor).forEach((view, i) => dressWindow(put, view, style.pick + i));
  drapes(put, bay, front, style.bedding);
}
