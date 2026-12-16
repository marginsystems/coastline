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

export function openingFrontPoint(lot: OpeningLot, u: number, depth: number): { x: number; z: number } {
  return { x: lot.x + lot.depth / 2 + depth, z: lot.z - u };
}
