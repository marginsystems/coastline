import { beachHouses } from './beach-lots.ts';
import type { LooseProp } from './loose-props.ts';
import { beachHeightAt, sandStartAt, shoreAt, type Block, type WorldLayout } from './world.ts';

export const ACCESS = {
  gapEvery: 8,
  firstGap: 3,
  minimumGap: 8,
  width: 2.6,
  coveOffset: 0.15,
  coveSetback: 11,
  dryShoreBuffer: 8,
  vergeBuffer: 1.1,
  slabLength: 1,
  joint: 0.04,
  slabHeight: 0.085,
  gravelHeight: 0.035,
  gravelExtra: 0.38,
  signWidth: 1.9,
  signHeight: 0.96,
  signCentre: 1.66,
  signAside: 2.28,
  signAhead: 1.9,
  signPost: 0.105,
  signPostInset: 0.55,
  signThickness: 0.07,
  signFaceProud: 0.006,
  panelColour: 0x39646a,
  slabTint: 0xbfb9a9,
  sandTint: 0x918577,
  grassesAt: [0.26, 0.51, 0.77],
  grassSize: [1.3, 0.58, 1.14],
  grassAside: 0.93,
} as const;

export const CAFE_SIGN = {
  signGap: 3.95,
  signHeight: 1.7,
  signSize: [2.46, 1.17, 0.08],
  signFaceProud: 0.006,
  mountSize: [0.12, 1.75, 0.12],
  mountOffset: 0.84,
} as const;

export interface BeachAccess {
  readonly x: number;
  readonly from: number;
  readonly to: number;
  readonly width: number;
}

export function publicBeachAccess(world: WorldLayout, houses: readonly Block[] = beachHouses(world.blocks)): BeachAccess[] {
  return houses.flatMap((house, i) => {
    const next = houses[i + 1];
    if (!next || i % ACCESS.gapEvery !== ACCESS.firstGap || next.minX - house.maxX < ACCESS.minimumGap) return [];
    const x = (house.maxX + next.minX) / 2;
    const edge = ACCESS.width / 2;
    const from = Math.max(sandStartAt(world, x - edge), sandStartAt(world, x + edge)) + ACCESS.vergeBuffer;
    const to = Math.min(shoreAt(world.map, x - edge), shoreAt(world.map, x + edge)) - ACCESS.dryShoreBuffer;
    return to > from ? [{ x, from, to, width: ACCESS.width }] : [];
  });
}

export function coveBeachAccess(world: WorldLayout): BeachAccess[] {
  return (world.map.shoreBays ?? []).flatMap(([centre, reach]) => {
    const x = centre + reach * ACCESS.coveOffset, edge = ACCESS.width / 2;
    const from = Math.max(sandStartAt(world, x - edge), sandStartAt(world, x + edge)) + ACCESS.coveSetback;
    const to = Math.min(shoreAt(world.map, x - edge), shoreAt(world.map, x + edge)) - ACCESS.dryShoreBuffer;
    const overlaps = world.blocks.some((block) => x + edge > block.minX && x - edge < block.maxX && from < block.maxZ && to > block.minZ)
      || world.mounds.some((mound) => Math.abs(mound.x - x) < mound.rx + edge && from < mound.z + mound.rz && to > mound.z - mound.rz);
    return !overlaps && to - from > ACCESS.minimumGap ? [{ x, from, to, width: ACCESS.width }] : [];
  });
}

type Dimensions = readonly [number, number, number];

function panel(world: WorldLayout, x: number, z: number, centre: number, plate: Dimensions, post: Dimensions, offset: number): LooseProp {
  const height = centre + plate[1] / 2;
  const parts = [
    { x: 0, y: centre - height / 2, z: -post[2] / 2, size: plate },
    ...[-offset, offset].map((dx) => ({ x: dx, y: (post[1] - height) / 2, z: plate[2] / 2, size: post })),
  ];
  return { kind: 'loose', model: 'beach-panel', x, y: beachHeightAt(world, x, z), z, yaw: 0, halfWidth: plate[0] / 2, halfLength: (plate[2] + post[2]) / 2, height, parts };
}

export function planBeachAccess(world: WorldLayout) {
  return [...publicBeachAccess(world), ...coveBeachAccess(world)].map((route) => {
    const sx = route.x + ACCESS.signAside, sz = route.from + ACCESS.signAhead;
    const sign = panel(world, sx, sz, ACCESS.signCentre, [ACCESS.signWidth, ACCESS.signHeight, ACCESS.signThickness],
      [ACCESS.signPost, ACCESS.signCentre, ACCESS.signPost], ACCESS.signPostInset);
    return { ...route, sign };
  });
}

export function cafePanel(world: WorldLayout, cafe: Block) {
  const { signSize, signHeight, signGap, mountSize } = CAFE_SIGN;
  const x = (cafe.minX + cafe.maxX) / 2 + (cafe.maxX - cafe.minX) * 0.24;
  return panel(world, x, cafe.minZ - signGap, signHeight, signSize, mountSize, CAFE_SIGN.mountOffset);
}
