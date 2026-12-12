import { HOME, type HomeLayout, type RoomWall } from '../../../sim/world/home-layout.ts';
import { entrance, type AddPart, type ArchitecturePart, type CoastalHome } from './town-architecture.ts';
import { addressCell, SHOP_SIGN } from './shop-signs.ts';

const ROOM = {
  brass: 0xc19a61,
  letterSlot: 0x1b1511,
  plaqueHeight: 0.18,
  floor: [0xa48e73, 0xab9d86, 0x867d6f, 0xa99989],
  plaster: [0xbcb0a1, 0x9caa9c, 0xc4bda9, 0xabb1b3],
  fabric: [0x718777, 0x837e6a, 0x6b7c87, 0x886e63],
  counter: [0x686860, 0x887862, 0x6e7d79, 0x776d68],
  wood: 0x675649,
  glass: 0x8eaaa8,
  lamp: 0xd5b88b,
  floorThickness: 0.045,
  floorY: 0.024,
  windowDepth: 0.08,
  frame: 0.11,
  frameReturn: 0.035,
  sofaSize: [2.45, 0.45, 1.05],
  sofaBack: [2.45, 0.75, 0.2],
  tableSize: [1.26, 0.12, 0.77],
  counterSize: [2.65, 0.93, 0.64],
  fixtureSize: [1.31, 0.07, 0.23],
} as const;

export function buildHomeInterior(plan: HomeLayout, home: CoastalHome, form: number, wallTint: number, address: number): {
  readonly shell: readonly ArchitecturePart[];
  readonly front: readonly ArchitecturePart[];
  readonly interior: readonly ArchitecturePart[];
} {
  const c = Math.cos(plan.yaw), s = Math.sin(plan.yaw), frontZ = plan.depth / 2;
  const shell: ArchitecturePart[] = [], front: ArchitecturePart[] = [], interior: ArchitecturePart[] = [];
  const push = (parts: ArchitecturePart[], kind: ArchitecturePart['kind'], x: number, y: number, z: number, size: ArchitecturePart['size'], tint: number): void => {
    parts.push({ kind, x: plan.x + x * c + z * s, z: plan.z - x * s + z * c, y, yaw: plan.yaw, size, tint });
  };
  const solid = (parts: ArchitecturePart[], wall: RoomWall, tint: number): void => push(parts, 'wall', wall.x, (wall.top + wall.bottom) / 2, wall.z,
    [wall.width, wall.top - wall.bottom, wall.depth], tint);
  for (const wall of plan.shell) solid(shell, wall, wallTint);
  const add: AddPart = (kind, x, y, outset, size, tint) => push(front, kind, x, y, frontZ + outset, size, tint);
  entrance(add, plan.entry.x, 0, plan.entry.width, home.door, home.trim, false);
  const door = plan.entry.x;
  const h = ROOM.plaqueHeight, w = h * SHOP_SIGN.aspect / SHOP_SIGN.plaquesPerCell;
  add('metal', door, 1.988, 0.235, [w + 0.015, h + 0.015, 0.032], ROOM.brass);
  add('sign', door, 1.988, 0.254, [w, h, addressCell(address)], 0xffffff);
  add('metal', door, 0.84, 0.237, [0.345, 0.112, 0.033], ROOM.brass);
  add('metal', door, 0.84, 0.257, [0.294, 0.066, 0.012], ROOM.letterSlot);
  add('metal', door, 0.851, 0.268, [0.284, 0.044, 0.012], ROOM.brass);
  add('metal', door, 0.876, 0.273, [0.31, 0.012, 0.032], ROOM.brass);
  const { window: bay } = plan, { frame, frameReturn, windowDepth } = ROOM;
  const cy = (bay.bottom + bay.top) / 2, height = bay.top - bay.bottom;
  add('window', bay.x, cy, -frameReturn, [bay.width, height, windowDepth], ROOM.glass);
  for (const sign of [-1, 1]) {
    add('metal', bay.x + sign * bay.width / 2, cy, frameReturn, [frame, height + frame, frame], home.trim);
    add('metal', bay.x, cy + sign * height / 2, frameReturn, [bay.width, frame, frame], home.trim);
  }
  add('metal', bay.x + bay.width * (form % 2 === 0 ? -0.21 : 0.21), cy, frameReturn, [frame, height, frame], home.trim);
  const plaster = ROOM.plaster[form] ?? ROOM.plaster[0];
  const floor = ROOM.floor[form] ?? ROOM.floor[0];
  const textile = ROOM.fabric[form] ?? ROOM.fabric[0];
  const countertop = ROOM.counter[form] ?? ROOM.counter[0];
  for (const wall of plan.partitions) solid(interior, wall, plaster);
  push(interior, 'paving', 0, ROOM.floorY, 0, [plan.width - HOME.wall * 2, ROOM.floorThickness, plan.depth - HOME.wall * 2], floor);
  const living = plan.livingX, kitchen = plan.kitchenX;
  const sofaZ = frontZ * 0.29, kitchenZ = -frontZ * 0.56;
  push(interior, 'metal', living, 0.3, sofaZ, ROOM.sofaSize, textile);
  push(interior, 'metal', living, 0.62, sofaZ - 0.5, ROOM.sofaBack, textile);
  push(interior, 'metal', living, 0.37, sofaZ + 1.66, ROOM.tableSize, ROOM.wood);
  for (const across of [-0.47, 0.47]) push(interior, 'metal', living + across, 0.17, sofaZ + 1.66, [0.09, 0.33, 0.58], ROOM.wood);
  push(interior, 'metal', kitchen, ROOM.counterSize[1] / 2, kitchenZ, ROOM.counterSize, countertop);
  push(interior, 'metal', kitchen, 0.96, kitchenZ, [ROOM.counterSize[0] + 0.08, 0.08, ROOM.counterSize[2] + 0.08], ROOM.wood);
  const shade = form === 2 ? 'metal' : 'lit';
  push(interior, shade, living, HOME.ceiling - 0.13, sofaZ, ROOM.fixtureSize, ROOM.lamp);
  return { shell, front, interior };
}
