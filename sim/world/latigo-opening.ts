export interface OpeningLot {
  readonly use: 'coffee' | 'repair' | 'cottage';
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly wallHeight: number;
  readonly roofRise: number;
}

export const LATIGO_LOTS = [
  { use: 'coffee', x: -728.4, z: -77, width: 12.9, depth: 9.3, wallHeight: 3.65, roofRise: 0.52 },
  { use: 'repair', x: -777, z: -50, width: 14, depth: 9, wallHeight: 3.78, roofRise: 1.68 },
  { use: 'cottage', x: -819, z: -165, width: 12.1, depth: 7.4, wallHeight: 2.84, roofRise: 2.1 },
] as const satisfies readonly OpeningLot[];

export const LATIGO_FRONTAGE = {
  yaw: Math.PI / 2,
  slabY: 0.076,
  lots: {
    coffee: { apron: 3.05, overhang: 1.8, walls: 0.27, entry: 3.75, accessWidth: 2.1 },
    repair: { apron: 2.85, walls: 0.29, entry: 2.16, accessWidth: 5.4 },
    cottage: { apron: 2.42, walls: 0.22, entry: 2.27, accessWidth: 1.5 },
  },
  planting: [
    [-731.8, -88.1, 0.72], [-735, -69.1, 0.58],
    [-771.5, -38, 0.65], [-784, -61, 0.65],
    [-822.5, -174.4, 0.61], [-821.5, -155.7, 0.73],
  ],
} as const;

type WalkPoint = readonly [u: number, depth: number];

interface OpeningVisitor {
  readonly use: OpeningLot['use'];
  readonly from: WalkPoint;
  readonly to: WalkPoint;
  readonly pace: number;
  readonly dwell: number;
  readonly phase: number;
  readonly seed: number;
}

export const LATIGO_VISITORS = [
  { use: 'coffee', from: [3.86, 0.54], to: [4.95, 2.48], pace: 0.72, dwell: 8, phase: 3, seed: 138 },
  { use: 'coffee', from: [-2.58, 1.38], to: [-2.45, 2.22], pace: 0.55, dwell: 10.4, phase: 8.7, seed: 140 },
  { use: 'repair', from: [-3.1, 2.17], to: [-4.45, 0.8], pace: 0.63, dwell: 8, phase: 6, seed: 219 },
  { use: 'cottage', from: [1.97, 1.02], to: [3.55, 1.64], pace: 0.57, dwell: 11, phase: 13, seed: 234 },
] as const satisfies readonly OpeningVisitor[];

export function openingFrontPoint(lot: OpeningLot, u: number, depth: number): { x: number; z: number } {
  return { x: lot.x + lot.depth / 2 + depth, z: lot.z - u };
}
