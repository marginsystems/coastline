import { LATIGO_FRONTAGE, openingFrontPoint, type OpeningLot } from './latigo-opening.ts';
import type { LooseModel, LooseProp } from './loose-props.ts';
import type { Block } from './world.ts';

export type CoffeeBox = readonly [x: number, y: number, z: number, width: number, height: number, depth: number];

export const STREET_FURNITURE = {
  deliveryBox: { width: 0.62, frontage: 0.36, doorClearance: 0.6, shape: [1, 0.375, 0.802] },
  refuseBinShape: [1, 1.611, 0.938],
  coffeeTables: [[-3.77, 2.01], [-0.32, 1.89]],
  chairOffset: 0.73,
  chairBack: 0.2,
  coffeeBins: [[-5.53, 1.05, 0.12, 0.68], [-4.72, 1.05, -0.13, 0.65]],
  parkedCarWidth: 1.88,
  parkedCarHeight: 1.539,
} as const;

export const COFFEE_PARKING = {
  pad: [-8.65, 0.023, -1.55, 4.2, 0.046, 4.9] as const satisfies CoffeeBox,
  car: { x: -8.61, y: 0.046, z: -1.51, yaw: 0, length: 4.43 },
  stops: [[-9.18, 0.121, -3.875, 0.42, 0.15, 0.23], [-8.05, 0.121, -3.875, 0.42, 0.15, 0.23]] as const satisfies readonly CoffeeBox[],
  access: { apron: 0.9, entry: -8.65, accessWidth: 3.4, startY: 0.046 },
} as const;

export type FixtureModel = 'parked-sedan' | 'wheel-stop';

export type StreetFixture = LooseProp & { readonly model: FixtureModel };

export function parkingHeight(lot: OpeningLot, x: number, z: number): number {
  if (lot.use !== 'coffee') return 0;
  const front = openingFrontPoint(lot, 0, 0);
  if (Math.abs(z - front.z) <= lot.width / 2 && x >= front.x && x <= front.x + LATIGO_FRONTAGE.lots.coffee.apron) return LATIGO_FRONTAGE.slabY;
  const [u, y, v, width, height, depth] = COFFEE_PARKING.pad;
  const hub = openingFrontPoint(lot, u, v);
  return Math.abs(x - hub.x) <= depth / 2 && Math.abs(z - hub.z) <= width / 2 ? y + height / 2 : 0;
}

export function parkingPadCovers(lot: OpeningLot, x: number, z: number, margin: number): boolean {
  if (lot.use !== 'coffee') return false;
  const [u, , v, width, , depth] = COFFEE_PARKING.pad, hub = openingFrontPoint(lot, u, v);
  return Math.abs(x - hub.x) <= depth / 2 + margin && Math.abs(z - hub.z) <= width / 2 + margin;
}

export function coffeeTablePieces(x: number, z: number): CoffeeBox[] {
  return [[x, 0.82, z, 0.79, 0.084, 0.67], [x, 0.443, z, 0.105, 0.734, 0.105], [x, 0.128, z, 0.52, 0.096, 0.46]];
}

export function coffeeChairPieces(x: number, z: number, side: number): CoffeeBox[] {
  const seat = x + side * STREET_FURNITURE.chairOffset;
  const pieces: CoffeeBox[] = [[seat, 0.51, z, 0.47, 0.083, 0.46], [seat + side * STREET_FURNITURE.chairBack, 0.79, z, 0.09, 0.51, 0.45]];
  for (const a of [-1, 1]) for (const b of [-1, 1]) pieces.push([seat + a * 0.16, 0.30, z + b * 0.16, 0.067, 0.44, 0.067]);
  return pieces;
}

function boundsOf(pieces: readonly CoffeeBox[]): { x: number; z: number; halfX: number; halfZ: number; height: number } {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, y, z, width, height, depth] of pieces) {
    minX = Math.min(minX, x - width / 2); maxX = Math.max(maxX, x + width / 2);
    minY = Math.min(minY, y - height / 2); maxY = Math.max(maxY, y + height / 2);
    minZ = Math.min(minZ, z - depth / 2); maxZ = Math.max(maxZ, z + depth / 2);
  }
  return { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, halfX: (maxX - minX) / 2, halfZ: (maxZ - minZ) / 2, height: maxY - minY };
}

export interface CoffeeFurniture {
  readonly prop: LooseProp;
  readonly local: { readonly x: number; readonly z: number };
  readonly turn: number;
}

interface Placed { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly halfWidth: number; readonly halfLength: number; readonly height: number }

function lotPiece(lot: OpeningLot, local: { x: number; y: number; z: number; halfX: number; halfZ: number; height: number }): Placed {
  const point = openingFrontPoint(lot, local.x, local.z);
  return { x: point.x, y: local.y, z: point.z, yaw: LATIGO_FRONTAGE.yaw, halfWidth: local.halfX, halfLength: local.halfZ, height: local.height };
}

export function planCoffeeFurniture(lot: OpeningLot): CoffeeFurniture[] {
  const furniture: CoffeeFurniture[] = [];
  const slab = LATIGO_FRONTAGE.slabY;
  const add = (model: LooseModel, pieces: CoffeeBox[], turn = 0): void => {
    const box = boundsOf(pieces);
    furniture.push({ prop: { kind: 'loose', model, ...lotPiece(lot, { x: box.x, y: slab, z: box.z, halfX: box.halfX, halfZ: box.halfZ, height: box.height }) }, local: { x: box.x, z: box.z }, turn });
  };
  for (const [x, z] of STREET_FURNITURE.coffeeTables) {
    add('cafe-table', coffeeTablePieces(x, z));
    for (const side of [-1, 1]) add('cafe-chair', coffeeChairPieces(x, z, side), -side * Math.PI / 2);
  }
  return furniture;
}

export function planCoffeeBins(lot: OpeningLot): LooseProp[] {
  const [shapeX, shapeY, shapeZ] = STREET_FURNITURE.refuseBinShape;
  return STREET_FURNITURE.coffeeBins.map(([x, z, yaw, width]) => {
    const point = openingFrontPoint(lot, x, z);
    return { kind: 'loose', model: 'refuse-bin', x: point.x, y: LATIGO_FRONTAGE.slabY, z: point.z, yaw: LATIGO_FRONTAGE.yaw + yaw,
      halfWidth: width * shapeX / 2, halfLength: width * shapeZ / 2, height: width * shapeY };
  });
}

export function planCoffeeFixtures(lot: OpeningLot): StreetFixture[] {
  const { car, stops } = COFFEE_PARKING;
  const fixtures: StreetFixture[] = [{ kind: 'loose', model: 'parked-sedan', ...lotPiece(lot, {
    x: car.x, y: car.y, z: car.z, halfX: STREET_FURNITURE.parkedCarWidth / 2, halfZ: car.length / 2, height: STREET_FURNITURE.parkedCarHeight,
  }), yaw: LATIGO_FRONTAGE.yaw + car.yaw }];
  for (const [x, y, z, width, height, depth] of stops) {
    fixtures.push({ kind: 'loose', model: 'wheel-stop', ...lotPiece(lot, { x, y: y - height / 2, z, halfX: width / 2, halfZ: depth / 2, height }) });
  }
  return fixtures;
}

export function deliveryBox(block: Block): LooseProp | null {
  const building = block.streetBuilding;
  if (building?.model !== 'brick-shop') return null;
  const { x, z, yaw, width, depth } = building;
  const spec = STREET_FURNITURE.deliveryBox;
  const [shapeX, shapeY, shapeZ] = spec.shape;
  return {
    kind: 'loose', model: 'delivery-box', x: x + width * spec.frontage, y: 0, z: z + depth / 2 + spec.doorClearance, yaw,
    halfWidth: spec.width * shapeX / 2, halfLength: spec.width * shapeZ / 2, height: spec.width * shapeY,
  };
}

export function planStreetFurniture(blocks: readonly Block[]): { loose: LooseProp[]; fixtures: StreetFixture[]; coffee: CoffeeFurniture[] } {
  const loose: LooseProp[] = [], fixtures: StreetFixture[] = [], coffee: CoffeeFurniture[] = [];
  for (const block of blocks) {
    const box = deliveryBox(block);
    if (box) loose.push(box);
    const lot = block.openingLot;
    if (lot?.use !== 'coffee') continue;
    coffee.push(...planCoffeeFurniture(lot));
    loose.push(...planCoffeeBins(lot));
    fixtures.push(...planCoffeeFixtures(lot));
  }
  loose.push(...coffee.map(({ prop }) => prop));
  return { loose, fixtures, coffee };
}
