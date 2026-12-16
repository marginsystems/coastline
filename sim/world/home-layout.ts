import { M } from '../dmath.ts';
import type { DoorInput } from './doors.ts';
import { nearestRoad, roadSample, type RoadIndex } from './roads.ts';
import type { BuildingSolid } from './storefront.ts';
import type { Block } from './world.ts';

export const HOME = {
  ceiling: 3.12,
  wall: 0.26,
  doorWidth: 1.16,
  doorHeight: 2.23,
  windowBounds: [2.9, 4.1],
  sill: 0.55,
  head: 2.48,
  openingOffset: 0.22,
  partitionAt: 0.17,
  passageWidth: 2,
  roadReach: 140,
  pictureWidthDivisor: 3,
} as const;

export interface RoomOpening {
  readonly key: 'entry' | 'picture-window';
  readonly x: number;
  readonly width: number;
  readonly bottom: number;
  readonly top: number;
}

export interface RoomWall {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly bottom: number;
  readonly top: number;
}

export interface HomeLayout {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly width: number;
  readonly depth: number;
  readonly entry: RoomOpening;
  readonly window: RoomOpening;
  readonly shell: readonly RoomWall[];
  readonly partitions: readonly RoomWall[];
  readonly livingX: number;
  readonly kitchenX: number;
}

export function layoutHome(block: Block, index: RoadIndex, form: number): HomeLayout {
  const x = (block.minX + block.maxX) / 2, z = (block.minZ + block.maxZ) / 2;
  const hit = nearestRoad(index, x, z, HOME.roadReach);
  const centre = hit ? roadSample(hit.road, hit.index) : { x, z: block.minZ };
  const dx = centre.x - x, dz = centre.z - z;
  const side = Math.abs(dx) > Math.abs(dz);
  const yaw = side ? Math.sign(dx) * Math.PI / 2 : dz < 0 ? Math.PI : 0;
  const width = side ? block.maxZ - block.minZ : block.maxX - block.minX;
  const depth = side ? block.maxX - block.minX : block.maxZ - block.minZ;
  const left = -width / 2, right = width / 2, rear = -depth / 2, front = depth / 2;
  const entrySide = form % 2 === 0 ? -1 : 1;
  const entry: RoomOpening = { key: 'entry', x: width * HOME.openingOffset * entrySide, width: HOME.doorWidth, bottom: 0, top: HOME.doorHeight };
  const pictureWidth = Math.min(width / HOME.pictureWidthDivisor, HOME.windowBounds[form >= 2 ? 1 : 0]);
  const window: RoomOpening = { key: 'picture-window', x: -entry.x, width: pictureWidth, bottom: HOME.sill, top: HOME.head };
  const shell: RoomWall[] = [];
  const wall = (x0: number, x1: number, z0: number, z1: number, bottom: number, top: number): RoomWall => (
    { x: (x0 + x1) / 2, z: (z0 + z1) / 2, width: x1 - x0, depth: z1 - z0, bottom, top }
  );
  shell.push(
    wall(left, right, rear, front, HOME.ceiling, block.height),
    wall(left, right, rear, rear + HOME.wall, 0, HOME.ceiling),
    wall(left, left + HOME.wall, rear + HOME.wall, front - HOME.wall, 0, HOME.ceiling),
    wall(right - HOME.wall, right, rear + HOME.wall, front - HOME.wall, 0, HOME.ceiling),
  );
  const frontRun = (lo: number, hi: number, bottom: number, top: number): void => {
    if (hi > lo && top > bottom) shell.push(wall(lo, hi, front - HOME.wall, front, bottom, top));
  };
  let cursor = left;
  const openings = [entry, window].sort((a, b) => a.x - b.x);
  for (const aperture of openings) {
    const lo = aperture.x - aperture.width / 2, hi = aperture.x + aperture.width / 2;
    frontRun(cursor, lo, 0, HOME.ceiling);
    frontRun(lo, hi, 0, aperture.bottom);
    frontRun(lo, hi, aperture.top, HOME.ceiling);
    cursor = hi;
  }
  frontRun(cursor, right, 0, HOME.ceiling);
  const passage = depth * (form < 2 ? HOME.partitionAt : -HOME.partitionAt);
  const partitions = [
    wall(-HOME.wall / 2, HOME.wall / 2, rear + HOME.wall, passage - HOME.passageWidth / 2, 0, HOME.ceiling),
    wall(-HOME.wall / 2, HOME.wall / 2, passage + HOME.passageWidth / 2, front - HOME.wall, 0, HOME.ceiling),
  ];
  return { x, z, yaw, width, depth, entry, window, shell, partitions, livingX: window.x, kitchenX: entry.x };
}

const HOME_FURNITURE = {
  sofaOffset: 0.65,
  sofaWidth: 2.45,
  sofaDepth: 1.15,
  sofaHeight: 0.92,
  tableOffsetZ: 1.57,
  tableWidth: 1.26,
  tableDepth: 0.77,
  tableHeight: 0.44,
  counterDepthShare: -0.56,
  counterWidth: 2.73,
  counterDepth: 0.72,
  counterHeight: 1.0,
  windowDepth: 0.1,
} as const;

export function homeSolids(plan: HomeLayout): readonly BuildingSolid[] {
  const c = M.cos(plan.yaw);
  const s = M.sin(plan.yaw);
  const frontZ = plan.depth * 0.5;
  const toSolid = (lx: number, lz: number, w: number, d: number, minY: number, maxY: number): BuildingSolid => {
    const x0 = plan.x + (lx - w * 0.5) * c + (lz - d * 0.5) * s;
    const x1 = plan.x + (lx + w * 0.5) * c + (lz + d * 0.5) * s;
    const z0 = plan.z - (lx - w * 0.5) * s + (lz - d * 0.5) * c;
    const z1 = plan.z - (lx + w * 0.5) * s + (lz + d * 0.5) * c;
    return {
      minX: Math.min(x0, x1),
      maxX: Math.max(x0, x1),
      minZ: Math.min(z0, z1),
      maxZ: Math.max(z0, z1),
      minY,
      maxY,
    };
  };
  const solids: BuildingSolid[] = [];
  for (const wall of plan.shell) {
    solids.push(toSolid(wall.x, wall.z, wall.width, wall.depth, wall.bottom, wall.top));
  }
  for (const part of plan.partitions) {
    solids.push(toSolid(part.x, part.z, part.width, part.depth, part.bottom, part.top));
  }
  solids.push(toSolid(
    plan.window.x,
    frontZ - HOME.wall * 0.5,
    plan.window.width,
    HOME_FURNITURE.windowDepth,
    plan.window.bottom,
    plan.window.top,
  ));
  const sofaZ = frontZ * HOME_FURNITURE.sofaOffset;
  solids.push(
    toSolid(plan.livingX, sofaZ - 0.08, HOME_FURNITURE.sofaWidth, HOME_FURNITURE.sofaDepth, 0, HOME_FURNITURE.sofaHeight),
    toSolid(plan.livingX, sofaZ + HOME_FURNITURE.tableOffsetZ, HOME_FURNITURE.tableWidth, HOME_FURNITURE.tableDepth, 0, HOME_FURNITURE.tableHeight),
    toSolid(plan.kitchenX, frontZ * HOME_FURNITURE.counterDepthShare, HOME_FURNITURE.counterWidth, HOME_FURNITURE.counterDepth, 0, HOME_FURNITURE.counterHeight),
  );
  return solids;
}

export function homeDoor(plan: HomeLayout, index: number): DoorInput {
  const c = M.cos(plan.yaw);
  const s = M.sin(plan.yaw);
  const localZ = plan.depth * 0.5 - HOME.wall * 0.5;
  return {
    tag: `home:${index}`,
    kind: 'hinged',
    label: 'Front Door',
    x: plan.x + plan.entry.x * c + localZ * s,
    y: 0.04,
    z: plan.z - plan.entry.x * s + localZ * c,
    yaw: plan.yaw,
    width: plan.entry.width - 0.04,
    height: plan.entry.top - 0.04,
    thickness: 0.08,
    hingeSide: -1,
    swingDir: -1,
    style: 'wood',
    color: 0x6f4a32,
    trimColor: 0xe8e0cf,
  };
}
