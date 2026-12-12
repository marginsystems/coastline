import { M } from '../dmath.ts';
import { clamp, smoothstep } from '../math.ts';

export const GROCERY_STORE = {
  name: 'Saltgrass Market',
  tagline: 'FRESH FOODS  ·  OPEN 7 AM – 11 PM',
  footprint: { minX: 22, maxX: 83, minZ: 20, maxZ: 54 },
  height: 7.8,
  wall: 0.3,
  floorY: 0.06,
  parapet: { halfWidth: 14, height: 11.2 },
  glass: { halfWidth: 11, height: 3.4 },
  door: { x: 52.5, halfWidth: 1.9, height: 2.6, sensor: 4.6, openSeconds: 0.8 },
  apron: { minZ: 54, maxZ: 59, kerbWidth: 0.2, kerbHeight: 0.15, crossingHalf: 3.5 },
  shelving: { sections: 8, joint: 0.006, fromX: 33, step: 3.6, count: 13, minZ: 23, maxZ: 40, width: 1.3, height: 1.9 },
  coolers: { fromX: 24, toX: 81, depth: 1.1, height: 2.2 },
  produce: { xs: [25.2, 28.6], zs: [26, 30.5, 35, 39.5], width: 1.7, height: 0.9, depth: 2.9 },
  checkouts: { xs: [31, 34.6, 38.2, 41.8, 45.4], z: 46.2, width: 0.85, height: 0.95, depth: 4.2 },
  lights: { fromX: 26, toX: 80, stepX: 4.5, fromZ: 24, toZ: 51, stepZ: 6.5, y: 7.4, size: [0.6, 3] },
  freezer: { x: 30, width: 2.4, depth: 0.95, height: 1.35 },
  pallets: [
    { kind: 'water', x: 34.1, height: 1.2 },
    { kind: 'water', x: 35.5, height: 1.2 },
    { kind: 'water', x: 36.9, height: 0.85 },
    { kind: 'firewood', x: 38.6, height: 1.05 },
  ],
  pallet: { width: 1.2, depth: 1.0, deck: 0.14 },
  propSetback: 0.15,
  cartBay: { fromX: 66, toX: 77, depth: 2.1, rail: 0.9, rows: 2, spacing: 0.36 },
  bollards: { z: 58.5, xs: [47.2, 49.2, 55.8, 57.8], radius: 0.13, height: 1.0 },
} as const;

export type FixtureKind =
  | 'wall' | 'glass' | 'shelf' | 'cooler' | 'produce' | 'checkout' | 'freezer' | 'water' | 'firewood'
  | 'cart-bay' | 'bollard' | 'kerb' | 'corral' | 'cart' | 'pole' | 'pylon';

export interface Fixture {
  readonly kind: FixtureKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

export interface Rect {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface CeilingLight {
  readonly x: number;
  readonly z: number;
}

export interface StoreLayout {
  readonly footprint: Rect;
  readonly floor: Rect;
  readonly apron: Rect;
  readonly frontZ: number;
  readonly door: { readonly x: number; readonly z: number; readonly halfWidth: number; readonly height: number };
  readonly glass: Rect;
  readonly fixtures: readonly Fixture[];
  readonly lights: readonly CeilingLight[];
}

const S = GROCERY_STORE;

export function boxFixture(kind: FixtureKind, minX: number, maxX: number, minZ: number, maxZ: number, y: number, height: number): Fixture {
  return { kind, x: (minX + maxX) / 2, y, z: (minZ + maxZ) / 2, yaw: 0, width: maxX - minX, depth: maxZ - minZ, height };
}

function walls(): Fixture[] {
  const { minX, maxX, minZ, maxZ } = S.footprint;
  const w = S.wall, h = S.height, front = maxZ - w;
  const glassFrom = S.door.x - S.glass.halfWidth, glassTo = S.door.x + S.glass.halfWidth;
  const doorFrom = S.door.x - S.door.halfWidth, doorTo = S.door.x + S.door.halfWidth;
  return [
    boxFixture('wall', minX, maxX, minZ, minZ + w, 0, h),
    boxFixture('wall', minX, minX + w, minZ + w, front, 0, h),
    boxFixture('wall', maxX - w, maxX, minZ + w, front, 0, h),
    boxFixture('wall', minX, glassFrom, front, maxZ, 0, h),
    boxFixture('wall', glassTo, maxX, front, maxZ, 0, h),
    boxFixture('wall', glassFrom, glassTo, front, maxZ, S.glass.height, h - S.glass.height),
    boxFixture('glass', glassFrom, doorFrom, front, maxZ, 0, S.glass.height),
    boxFixture('glass', doorTo, glassTo, front, maxZ, 0, S.glass.height),
    boxFixture('wall', doorFrom, doorTo, front, maxZ, S.door.height, S.glass.height - S.door.height),
  ];
}

function interior(): Fixture[] {
  const y = S.floorY, { minX, maxX, minZ } = S.footprint;
  const fixtures: Fixture[] = [];
  const sh = S.shelving;
  for (let i = 0; i < sh.count; i++) {
    const x = sh.fromX + i * sh.step;
    const depth = (sh.maxZ - sh.minZ) / sh.sections;
    for (let section = 0; section < sh.sections; section++) {
      const start = sh.minZ + depth * section;
      fixtures.push(boxFixture('shelf', x - sh.width / 2, x + sh.width / 2, start + sh.joint, start + depth - sh.joint, y, sh.height));
    }
  }
  const back = minZ + S.wall;
  fixtures.push(boxFixture('cooler', Math.max(S.coolers.fromX, minX + S.wall), Math.min(S.coolers.toX, maxX - S.wall), back, back + S.coolers.depth, y, S.coolers.height));
  const p = S.produce;
  for (const x of p.xs) for (const z of p.zs) fixtures.push(boxFixture('produce', x - p.width / 2, x + p.width / 2, z - p.depth / 2, z + p.depth / 2, y, p.height));
  const c = S.checkouts;
  for (const x of c.xs) fixtures.push(boxFixture('checkout', x - c.width / 2, x + c.width / 2, c.z - c.depth / 2, c.z + c.depth / 2, y, c.height));
  return fixtures;
}

function entrance(): Fixture[] {
  const front = S.footprint.maxZ, y = S.floorY;
  const fixtures: Fixture[] = [];
  const f = S.freezer;
  const at = (depth: number): readonly [number, number] => [front + S.propSetback, front + S.propSetback + depth];
  const [fz0, fz1] = at(f.depth);
  fixtures.push(boxFixture('freezer', f.x - f.width / 2, f.x + f.width / 2, fz0, fz1, y, f.height));
  const pallet = S.pallet;
  const [pz0, pz1] = at(pallet.depth);
  for (const { kind, x, height } of S.pallets) fixtures.push(boxFixture(kind, x - pallet.width / 2, x + pallet.width / 2, pz0, pz1, y, height));
  const bay = S.cartBay;
  fixtures.push(boxFixture('cart-bay', bay.fromX, bay.toX, front + S.propSetback, front + S.propSetback + bay.depth, y, bay.rail));
  const b = S.bollards;
  for (const x of b.xs) fixtures.push(boxFixture('bollard', x - b.radius, x + b.radius, b.z - b.radius, b.z + b.radius, y, b.height));
  const a = S.apron, { minX, maxX } = S.footprint;
  const kerbFrom = a.maxZ - a.kerbWidth;
  fixtures.push(boxFixture('kerb', minX, S.door.x - a.crossingHalf, kerbFrom, a.maxZ, 0, a.kerbHeight));
  fixtures.push(boxFixture('kerb', S.door.x + a.crossingHalf, maxX, kerbFrom, a.maxZ, 0, a.kerbHeight));
  return fixtures;
}

export function planStore(): StoreLayout {
  const { minX, maxX, minZ, maxZ } = S.footprint;
  const lights: CeilingLight[] = [];
  const l = S.lights;
  for (let x = l.fromX; x <= l.toX + 1e-6; x += l.stepX) for (let z = l.fromZ; z <= l.toZ + 1e-6; z += l.stepZ) lights.push({ x, z });
  return {
    footprint: S.footprint,
    floor: { minX: minX + S.wall, maxX: maxX - S.wall, minZ: minZ + S.wall, maxZ: maxZ - S.wall },
    apron: { minX, maxX, minZ: S.apron.minZ, maxZ: S.apron.maxZ - S.apron.kerbWidth },
    frontZ: maxZ,
    door: { x: S.door.x, z: maxZ - S.wall / 2, halfWidth: S.door.halfWidth, height: S.door.height },
    glass: { minX: S.door.x - S.glass.halfWidth, maxX: S.door.x + S.glass.halfWidth, minZ: maxZ - S.wall, maxZ },
    fixtures: [...walls(), ...interior(), ...entrance()],
    lights,
  };
}

export const doorWanted = (store: StoreLayout, x: number, z: number): boolean =>
  M.hypot(x - store.door.x, z - store.door.z) < S.door.sensor;

export const stepDoor = (open: number, wanted: boolean, dt: number): number =>
  clamp(open + (wanted ? 1 : -1) * dt / S.door.openSeconds, 0, 1);

export const doorSlide = (open: number): number => smoothstep(0, 1, open) * S.door.halfWidth;
