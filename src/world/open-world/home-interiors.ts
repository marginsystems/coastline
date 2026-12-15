import { entryJoinery, homePorch } from './home-porch.ts';
import type { HomeLayout, RoomWall } from '../../../sim/world/home-layout.ts';
import type { AddPart, ArchitecturePart, CoastalHome } from './town-architecture.ts';
import { addressCell, SHOP_SIGN, TRADE_TILES } from './shop-signs.ts';

const ROOM = {
  brass: 0xc19a61,
  plaqueHeight: 0.18,
  frame: 0.11,
  frameReturn: 0.035,
} as const;

export function buildHomeInterior(plan: HomeLayout, home: CoastalHome, form: number, wallTint: number, address: number): {
  readonly shell: readonly ArchitecturePart[];
  readonly porch: readonly ArchitecturePart[];
  readonly front: readonly ArchitecturePart[];
  readonly interior: readonly ArchitecturePart[];
} {
  const c = Math.cos(plan.yaw), s = Math.sin(plan.yaw), frontZ = plan.depth / 2;
  const porch: ArchitecturePart[] = [], shell: ArchitecturePart[] = [], front: ArchitecturePart[] = [], interior: ArchitecturePart[] = [];
  const push = (parts: ArchitecturePart[], kind: ArchitecturePart['kind'], x: number, y: number, z: number, size: ArchitecturePart['size'], tint: number, pitch = 0): void => {
    parts.push({ kind, x: plan.x + x * c + z * s, z: plan.z - x * s + z * c, y, yaw: plan.yaw, size, tint, pitch });
  };
  const solid = (parts: ArchitecturePart[], wall: RoomWall, tint: number): void => push(parts, 'wall', wall.x, (wall.top + wall.bottom) / 2, wall.z,
    [wall.width, wall.top - wall.bottom, wall.depth], tint);
  for (const wall of plan.shell) solid(shell, wall, wallTint);
  const facade = (pieces: ArchitecturePart[]): AddPart => (kind, x, y, outset, size, tint, pitch) =>
    push(pieces, kind, x, y, frontZ + outset, size, tint, pitch);
  const add = facade(front), near = facade(interior);
  homePorch(facade(porch), add, near, plan, home, form);
  entryJoinery(add, near, plan, home, form);
  const door = plan.entry.x;
  const h = ROOM.plaqueHeight, w = h * SHOP_SIGN.aspect / SHOP_SIGN.plaquesPerCell;
  const plaqueX = door + (plan.entry.width * 0.5 + 0.34);
  add('metal', plaqueX, 1.85, 0.04, [w + 0.015, h + 0.015, 0.032], ROOM.brass);
  add('sign', plaqueX, 1.85, 0.058, [w, h, addressCell(TRADE_TILES + address)], 0xffffff);
  const { window: bay } = plan, { frame, frameReturn } = ROOM;
  const cy = (bay.bottom + bay.top) / 2, height = bay.top - bay.bottom;
  for (const sign of [-1, 1]) {
    add('metal', bay.x + sign * bay.width / 2, cy, frameReturn, [frame, height + frame, frame], home.trim);
    add('metal', bay.x, cy + sign * height / 2, frameReturn, [bay.width, frame, frame], home.trim);
  }
  add('metal', bay.x + bay.width * (form % 2 === 0 ? -0.21 : 0.21), cy, frameReturn, [frame, height, frame], home.trim);
  return { shell, front, interior, porch };
}
