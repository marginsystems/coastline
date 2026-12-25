import { M } from '../dmath.ts';
import { buildingFrontage, type FrontageMap } from './building-facade.ts';
import type { DoorInput } from './doors.ts';
import { makeSlopedRamp, type SlopedRamp } from './roof-geometry.ts';
import type { BuildingSolid } from './storefront.ts';
import type { Block } from './world.ts';

export const STANDALONE_SPEC = {
  wall: 0.32,
  floorHeight: 4.1,
  slabThickness: 0.24,
  warehouseBayWidth: 4.6,
  warehouseBayHeight: 3.8,
  warehouseDoorWidth: 1.15,
  warehouseDoorHeight: 2.3,
  cafeFrontDoorWidth: 1.8,
  cafeFrontDoorHeight: 2.4,
  cafeRearDoorWidth: 1.4,
  cafeRearDoorHeight: 2.32,
  cafeWindowSill: 0.82,
  cafeWindowHead: 2.55,
  brickShopScale: 10.4,
  brickDoor: 3.38,
  brickReveal: 0.997,
  brickPane: 4.05,
  brickPier: 4.19,
  brickJamb: 1.62,
  brickHeader: 3.42,
  brickStep: 0.17,
  brickSill: 3.98,
  abandonedWall: 0.66,
  abandonedFront: 0.84,
  abandonedDoorU: 5.285,
  abandonedDoorSet: 0.08,
  abandonedDoorWidth: 2.0,
  abandonedDoorHeight: 2.77,
  abandonedFloorY: 4.4,
  backBar: { from: 0.8, width: 3.6, v: -2.0, depth: 0.5, height: 2.5 },
} as const;

export const WAREHOUSE_RACKS = {
  across: 1.2,
  height: 5.6,
  wallGap: 1,
  lane: 8.4,
  twin: 2.5,
  pitch: 7.5,
  front: 6,
  back: 2.6,
  crossing: 4.2,
  minLength: 4,
} as const;

export interface WarehouseRack {
  readonly u: number;
  readonly v: number;
  readonly across: number;
  readonly length: number;
  readonly faces: readonly (1 | -1)[];
}

export function warehouseRacks(width: number, depth: number): readonly WarehouseRack[] {
  const { across, wallGap, lane, twin, pitch, front, back, crossing, minLength } = WAREHOUSE_RACKS, { wall } = STANDALONE_SPEC;
  const racks: WarehouseRack[] = [], side = width * 0.5 - wall - wallGap, far = -depth * 0.5 + wall + back, near = depth * 0.5 - wall - front;
  const middle = (far + near) * 0.5, half = middle - crossing * 0.5 - far;
  for (const sign of [-1, 1] as const) {
    racks.push({ u: sign * side, v: middle, across, length: near - far, faces: [sign === 1 ? -1 : 1] });
    if (half < minLength) continue;
    for (let inner = lane; inner + twin < side - across * 0.5 - pitch * 0.45; inner += pitch) {
      for (const v of [far + half * 0.5, near - half * 0.5]) racks.push({ u: sign * (inner + twin * 0.5), v, across: twin, length: half, faces: [-1, 1] });
    }
  }
  return racks;
}

export type StandaloneKind = 'warehouse' | 'cafe' | 'brick-shop' | 'abandoned';

export interface StandaloneInterior {
  readonly block: Block;
  readonly kind: StandaloneKind;
  readonly index: number;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly shell: readonly BuildingSolid[];
  readonly solids: readonly BuildingSolid[];
  readonly doors: readonly DoorInput[];
  readonly ramps: readonly SlopedRamp[];
}

function localToSolid(
  cx: number,
  cz: number,
  yaw: number,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  minY: number,
  maxY: number,
): BuildingSolid {
  const c = M.cos(yaw);
  const s = M.sin(yaw);
  const x0 = cx + u0 * c + v0 * s;
  const x1 = cx + u1 * c + v1 * s;
  const z0 = cz - u0 * s + v0 * c;
  const z1 = cz - u1 * s + v1 * c;
  return {
    minX: Math.min(x0, x1),
    maxX: Math.max(x0, x1),
    minZ: Math.min(z0, z1),
    maxZ: Math.max(z0, z1),
    minY,
    maxY,
  };
}

function localPoint(cx: number, cz: number, yaw: number, u: number, v: number): { readonly x: number; readonly z: number } {
  const c = M.cos(yaw);
  const s = M.sin(yaw);
  return { x: cx + u * c + v * s, z: cz - u * s + v * c };
}

function planWarehouse(block: Block, world: FrontageMap, index: number): StandaloneInterior {
  const sp = STANDALONE_SPEC;
  const f = buildingFrontage(world, block);
  const rotated = Math.abs(M.sin(f.yaw)) > 0.5;
  const w = rotated ? f.depth : f.width;
  const d = rotated ? f.width : f.depth;
  const h = f.height;
  const hw = w * 0.5;
  const hd = d * 0.5;
  const box = (u0: number, u1: number, v0: number, v1: number, y0: number, y1: number) =>
    localToSolid(f.x, f.z, f.yaw, u0, u1, v0, v1, y0, y1);

  const bayW = Math.min(sp.warehouseBayWidth, w * 0.42);
  const bayLo = -bayW * 0.5;
  const bayHi = bayW * 0.5;
  const sideU = Math.min(hw - sp.wall - 0.9, bayHi + 2.2);
  const sLo = sideU - sp.warehouseDoorWidth * 0.5;
  const sHi = sideU + sp.warehouseDoorWidth * 0.5;
  const hasSide = sHi < hw - sp.wall - 0.25 && sLo > bayHi + 0.4;

  const shell: BuildingSolid[] = [
    box(-hw, hw, -hd, -hd + sp.wall, 0, h),
    box(-hw, -hw + sp.wall, -hd + sp.wall, hd - sp.wall, 0, h),
    box(hw - sp.wall, hw, -hd + sp.wall, hd - sp.wall, 0, h),
    box(-hw, hw, -hd, hd, h - sp.slabThickness, h),
    box(-hw, bayLo, hd - sp.wall, hd, 0, h),
    box(bayLo, bayHi, hd - sp.wall, hd, sp.warehouseBayHeight, h),
  ];

  if (hasSide) {
    shell.push(
      box(bayHi, sLo, hd - sp.wall, hd, 0, h),
      box(sLo, sHi, hd - sp.wall, hd, sp.warehouseDoorHeight, h),
      box(sHi, hw, hd - sp.wall, hd, 0, h),
    );
  } else {
    shell.push(box(bayHi, hw, hd - sp.wall, hd, 0, h));
  }

  const fixtures: BuildingSolid[] = warehouseRacks(w, d).map(({ u, v, across, length }) =>
    box(u - across * 0.5, u + across * 0.5, v - length * 0.5, v + length * 0.5, 0, WAREHOUSE_RACKS.height));

  const bayPos = localPoint(f.x, f.z, f.yaw, 0, hd - sp.wall * 0.5);
  const doors: DoorInput[] = [{
    tag: `warehouse:${index}:bay`,
    kind: 'rollup',
    label: 'Warehouse Loading Bay',
    x: bayPos.x,
    y: 0.04,
    z: bayPos.z,
    yaw: f.yaw,
    width: bayW - 0.08,
    height: sp.warehouseBayHeight - 0.06,
    thickness: 0.14,
    openSeconds: 0.72,
    interactRadius: 4.0,
    style: 'shutter',
    color: 0x5c666d,
    trimColor: 0x32393e,
  }];

  if (hasSide) {
    const sidePos = localPoint(f.x, f.z, f.yaw, sideU, hd - sp.wall * 0.5);
    doors.push({
      tag: `warehouse:${index}:side`,
      kind: 'hinged',
      label: 'Warehouse Side Door',
      x: sidePos.x,
      y: 0.04,
      z: sidePos.z,
      yaw: f.yaw,
      width: sp.warehouseDoorWidth - 0.04,
      height: sp.warehouseDoorHeight - 0.04,
      thickness: 0.09,
      hingeSide: -1,
      swingDir: -1,
      style: 'wood',
      color: 0x4f5a5c,
      trimColor: 0x2c3236,
    });
  }

  return {
    block,
    kind: 'warehouse',
    index,
    x: f.x,
    z: f.z,
    yaw: f.yaw,
    width: w,
    depth: d,
    height: h,
    shell,
    solids: [...shell, ...fixtures],
    doors,
    ramps: [],
  };
}

function planShoreCafe(block: Block, world: FrontageMap, index: number): StandaloneInterior {
  const sp = STANDALONE_SPEC;
  const f = buildingFrontage(world, block);
  const rotated = Math.abs(M.sin(f.yaw)) > 0.5;
  const w = rotated ? f.depth : f.width;
  const d = rotated ? f.width : f.depth;
  const h = f.height;
  const hw = w * 0.5;
  const hd = d * 0.5;
  const box = (u0: number, u1: number, v0: number, v1: number, y0: number, y1: number) =>
    localToSolid(f.x, f.z, f.yaw, u0, u1, v0, v1, y0, y1);

  const frontHalf = sp.cafeFrontDoorWidth * 0.5;
  const rearHalf = sp.cafeRearDoorWidth * 0.5;
  const shell: BuildingSolid[] = [
    box(-hw, -hw + sp.wall, -hd + sp.wall, hd - sp.wall, 0, h),
    box(hw - sp.wall, hw, -hd + sp.wall, hd - sp.wall, 0, h),
    box(-hw, hw, -hd, hd, h - sp.slabThickness, h),
    box(-hw, -frontHalf, hd - sp.wall, hd, 0, sp.cafeWindowSill),
    box(-hw, -frontHalf, hd - sp.wall, hd, sp.cafeWindowHead, h),
    box(-hw, -frontHalf, hd - 0.08, hd, sp.cafeWindowSill, sp.cafeWindowHead),
    box(frontHalf, hw, hd - sp.wall, hd, 0, sp.cafeWindowSill),
    box(frontHalf, hw, hd - sp.wall, hd, sp.cafeWindowHead, h),
    box(frontHalf, hw, hd - 0.08, hd, sp.cafeWindowSill, sp.cafeWindowHead),
    box(-frontHalf, frontHalf, hd - sp.wall, hd, sp.cafeFrontDoorHeight, h),
    box(-hw, -rearHalf, -hd, -hd + sp.wall, 0, h),
    box(rearHalf, hw, -hd, -hd + sp.wall, 0, h),
    box(-rearHalf, rearHalf, -hd, -hd + sp.wall, sp.cafeRearDoorHeight, h),
  ];

  const fixtures: BuildingSolid[] = [
    box(-hw + sp.wall + 0.8, -hw + sp.wall + 4.4, -0.4, 0.5, 0, 1.08),
    box(hw - sp.wall - 2.6, hw - sp.wall - 1.2, -1.2, 0.2, 0, 0.82),
    box(-hw + sp.wall + sp.backBar.from, -hw + sp.wall + sp.backBar.from + sp.backBar.width, sp.backBar.v - sp.backBar.depth, sp.backBar.v, 0, sp.backBar.height),
  ];

  const frontPt = localPoint(f.x, f.z, f.yaw, 0, hd - sp.wall * 0.5);
  const rearPt = localPoint(f.x, f.z, f.yaw, 0, -hd + sp.wall * 0.5);
  const doors: DoorInput[] = [
    {
      tag: `cafe:${index}:front`,
      kind: 'sliding',
      doubleLeaf: true,
      label: 'Shore Cafe Doors',
      x: frontPt.x,
      y: 0.04,
      z: frontPt.z,
      yaw: f.yaw,
      width: sp.cafeFrontDoorWidth - 0.04,
      height: sp.cafeFrontDoorHeight - 0.04,
      thickness: 0.09,
      style: 'glass',
      color: 0x3b4d4f,
      trimColor: 0x3b4d4f,
    },
    {
      tag: `cafe:${index}:patio`,
      kind: 'hinged',
      label: 'Beach Deck Door',
      x: rearPt.x,
      y: 0.04,
      z: rearPt.z,
      yaw: f.yaw + M.PI,
      width: sp.cafeRearDoorWidth - 0.04,
      height: sp.cafeRearDoorHeight - 0.04,
      thickness: 0.09,
      hingeSide: -1,
      swingDir: -1,
      style: 'glass',
      color: 0x6b523d,
      trimColor: 0x3b4d4f,
    },
  ];

  return {
    block,
    kind: 'cafe',
    index,
    x: f.x,
    z: f.z,
    yaw: f.yaw,
    width: w,
    depth: d,
    height: h,
    shell,
    solids: [...shell, ...fixtures],
    doors,
    ramps: [],
  };
}

function planBrickShop(block: Block, index: number): StandaloneInterior | null {
  const building = block.streetBuilding;
  if (!building || building.model !== 'brick-shop') return null;
  const sp = STANDALONE_SPEC;
  const { x, z, width, depth, height } = building;
  const scale = width / sp.brickShopScale;
  const edge = width * 0.5;
  const back = -depth * 0.5;
  const front = depth * 0.5;
  const door = sp.brickDoor * scale;
  const lintel = sp.brickHeader * scale;
  const gap = sp.brickReveal * scale;
  const pier = sp.brickJamb * scale;
  const stepH = sp.brickStep * scale;
  const wallT = 0.34;
  const secondY = sp.floorHeight;

  const box = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number): BuildingSolid => ({
    minX: x + x0,
    maxX: x + x1,
    minZ: z + z0,
    maxZ: z + z1,
    minY: y0,
    maxY: y1,
  });

  const stairWidth = 1.35;
  const stairLen = 4.8;
  const stairMinX = -edge + wallT;
  const stairMaxX = stairMinX + stairWidth;

  const shell: BuildingSolid[] = [
    box(-edge, edge, back, door, 0, 0.08),
    box(-edge, edge, back, back + wallT, 0, height),
    box(-edge, -edge + wallT, back + wallT, door, 0, height),
    box(edge - wallT, edge, back + wallT, door, 0, height),
    box(-edge, edge, back, front, height - sp.slabThickness, height),
    box(-edge, edge, door, front, lintel, height),
    box(-gap, gap, door, sp.brickSill * scale, 0, stepH),
    box(-edge, -pier, door, sp.brickPane * scale, 0, lintel),
    box(-pier, -gap, door, sp.brickPier * scale, 0, lintel),
    box(gap, pier, door, sp.brickPier * scale, 0, lintel),
    box(pier, edge, door, sp.brickPane * scale, 0, lintel),
    box(stairMaxX + 0.1, edge - wallT, back + wallT, door, secondY - sp.slabThickness, secondY),
    box(stairMinX, stairMaxX + 0.1, back + wallT, back + wallT + 1.5, secondY - sp.slabThickness, secondY),
  ];

  const fixtures: BuildingSolid[] = [
    box(1.5, edge - wallT - 0.3, -1.6, 1.4, 0.08, 1.1),
  ];

  const ramp = makeSlopedRamp(
    x + stairMinX + stairWidth * 0.5,
    z + back + wallT + 1.5 + stairLen * 0.5,
    M.PI,
    stairWidth,
    stairLen,
    0.08,
    secondY - 0.08,
  );

  const doors: DoorInput[] = [{
    tag: 'street:brick-shop',
    kind: 'hinged',
    label: 'Harbor Brick Shop Door',
    x,
    y: stepH,
    z: z + door - 0.05,
    yaw: 0,
    width: gap * 2 - 0.06,
    height: lintel - stepH - 0.06,
    thickness: 0.1,
    hingeSide: -1,
    swingDir: -1,
    style: 'wood',
    color: 0x5d3d2c,
    trimColor: 0x2c2420,
  }];

  return {
    block,
    kind: 'brick-shop',
    index,
    x,
    z,
    yaw: 0,
    width,
    depth,
    height,
    shell,
    solids: [...shell, ...fixtures],
    doors,
    ramps: [ramp],
  };
}

function planAbandonedBuilding(block: Block, index: number): StandaloneInterior | null {
  const building = block.streetBuilding;
  if (!building || building.model !== 'abandoned-building') return null;
  const sp = STANDALONE_SPEC;
  const { x, z, width, depth, height, yaw } = building;
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const wallT = sp.abandonedWall;
  const frontT = sp.abandonedFront;
  const secondY = sp.abandonedFloorY;
  const box = (u0: number, u1: number, v0: number, v1: number, y0: number, y1: number) =>
    localToSolid(x, z, yaw, u0, u1, v0, v1, y0, y1);

  const doorLo = sp.abandonedDoorU - sp.abandonedDoorWidth * 0.5;
  const doorHi = sp.abandonedDoorU + sp.abandonedDoorWidth * 0.5;
  const stairW = 1.6;
  const stairL = 5.4;
  const stairU = -hw + wallT + stairW * 0.5;

  const shell: BuildingSolid[] = [
    box(-hw, hw, -hd, -hd + wallT, 0, height),
    box(-hw, -hw + wallT, -hd + wallT, hd - frontT, 0, height),
    box(hw - wallT, hw, -hd + wallT, hd - frontT, 0, height),
    box(-hw, doorLo, hd - frontT, hd, 0, height),
    box(doorHi, hw, hd - frontT, hd, 0, height),
    box(doorLo, doorHi, hd - frontT, hd, sp.abandonedDoorHeight, height),
    box(-hw, hw, -hd, hd, height - sp.slabThickness, height),
    box(-hw + wallT + stairW + 0.15, hw - wallT, -hd + wallT, hd - frontT, secondY - sp.slabThickness, secondY),
    box(-hw + wallT, -hw + wallT + stairW + 0.15, -hd + wallT, -hd + wallT + 2.4, secondY - sp.slabThickness, secondY),
  ];

  const fixtures: BuildingSolid[] = [
    box(-0.3, 0.3, -1.8, -1.2, 0, secondY - sp.slabThickness),
    box(2.5, 3.1, 1.2, 1.8, 0, secondY - sp.slabThickness),
  ];

  const rampCenter = localPoint(x, z, yaw, stairU, -hd + wallT + 2.4 + stairL * 0.5);
  const ramp = makeSlopedRamp(rampCenter.x, rampCenter.z, yaw + M.PI, stairW, stairL, 0.04, secondY - 0.04);

  const doorPt = localPoint(x, z, yaw, sp.abandonedDoorU, hd - frontT + sp.abandonedDoorSet);
  const doors: DoorInput[] = [{
    tag: 'street:abandoned',
    kind: 'hinged',
    label: 'Abandoned Building Door',
    x: doorPt.x,
    y: 0.04,
    z: doorPt.z,
    yaw,
    width: sp.abandonedDoorWidth - 0.08,
    height: sp.abandonedDoorHeight - 0.06,
    thickness: 0.1,
    hingeSide: -1,
    swingDir: -1,
    style: 'wood',
    color: 0x737b7e,
    trimColor: 0x3f4547,
  }];

  return {
    block,
    kind: 'abandoned',
    index,
    x,
    z,
    yaw,
    width,
    depth,
    height,
    shell,
    solids: [...shell, ...fixtures],
    doors,
    ramps: [ramp],
  };
}

export function planStandaloneInteriors(world: FrontageMap): ReadonlyMap<Block, StandaloneInterior> {
  const result = new Map<Block, StandaloneInterior>();
  let whIdx = 0;
  let cafeIdx = 0;
  for (const block of world.blocks) {
    if (block.streetBuilding?.model === 'brick-shop') {
      const plan = planBrickShop(block, 0);
      if (plan) result.set(block, plan);
    } else if (block.streetBuilding?.model === 'abandoned-building') {
      const plan = planAbandonedBuilding(block, 0);
      if (plan) result.set(block, plan);
    } else if (block.kind === 'warehouse') {
      result.set(block, planWarehouse(block, world, whIdx++));
    } else if (block.kind === 'cafe') {
      result.set(block, planShoreCafe(block, world, cafeIdx++));
    }
  }
  return result;
}
