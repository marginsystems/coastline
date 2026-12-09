import { LATIGO_LOTS, type OpeningLot } from './latigo-opening.ts';
import type { Point, RoadLayout } from './roads.ts';

export interface GarageSpec {
  readonly id: string;
  readonly name: string;
  readonly road: string;
  readonly at: number;
  readonly side: 1 | -1;
}

export interface RampSpec {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly length: number;
  readonly width: number;
  readonly height: number;
}

export interface MoundSpec {
  readonly x: number;
  readonly z: number;
  readonly rx: number;
  readonly rz: number;
  readonly height: number;
}

export interface PatrolSpec {
  readonly road: string;
  readonly at: number;
}

export interface DistrictSpec {
  readonly kind: 'downtown' | 'harbor' | 'beach-houses';
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface StreetBuilding {
  readonly model: 'abandoned-building' | 'brick-shop';
  readonly x: number; readonly z: number;
  readonly width: number; readonly depth: number; readonly height: number;
  readonly yaw: number;
}

export interface WorldMap {
  readonly id: string;
  readonly name: string;
  readonly loop: string;
  readonly roads: readonly RoadLayout[];
  readonly shoreZ: number;
  readonly shoreWave: readonly [number, number];
  readonly shoreBays?: ReadonlyArray<readonly [centreX: number, halfSpan: number, recession: number]>;
  readonly bounds: { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number };
  readonly garages: readonly GarageSpec[];
  readonly ramps: readonly RampSpec[];
  readonly mounds: readonly MoundSpec[];
  readonly patrols: readonly PatrolSpec[];
  readonly districts: readonly DistrictSpec[];
  readonly avenues: readonly number[];
  readonly streets: readonly number[];
  readonly parks: readonly Point[];
  readonly streetBuildings?: readonly StreetBuilding[];
  readonly openingLots?: readonly OpeningLot[];
  readonly shoreCafes?: ReadonlyArray<{
    readonly x: number; readonly z: number; readonly width: number; readonly depth: number; readonly height: number; readonly tone: number;
  }>;
  readonly seed: number;
}

export const MALIBU_OVERPASS = {
  road: 'harbor', at: 620, halfLength: 4.6, clearance: 5.25, beyondCurb: 11,
  supports: [[5.1, 1.32, 7.5], [9.2, 3.6, 9.2]],
} as const;

const AVENUES = [-400, -200, 0, 200, 400] as const;
const STREETS = [320, 120, -80, -280, -480] as const;
const PCH_Z = 520;
const NORTH_Z = -640;

const COAST_LOOP: readonly Point[] = [
  [-1250, 552], [-1000, 545], [-700, 527], [-400, PCH_Z], [-200, PCH_Z], [0, PCH_Z], [200, PCH_Z], [400, PCH_Z], [700, 530], [1000, 556], [1200, 536],
  [1330, 450], [1380, 300], [1380, 0], [1380, -300], [1340, -480], [1220, -600],
  [1000, NORTH_Z], [400, NORTH_Z], [200, NORTH_Z], [0, NORTH_Z], [-200, NORTH_Z], [-400, NORTH_Z], [-800, NORTH_Z],
  [-1100, -600], [-1250, -480], [-1320, -300], [-1340, 0], [-1340, 300], [-1330, 440],
];

const avenue = (x: number, name: string): RoadLayout => ({
  id: `avenue-${x}`,
  name,
  kind: 'street',
  closed: false,
  halfWidth: 6,
  points: [[x, PCH_Z], ...STREETS.map((z): Point => [x, z]), [x, NORTH_Z]],
});

const street = (z: number, name: string): RoadLayout => ({
  id: `street-${z}`,
  name,
  kind: 'street',
  closed: false,
  halfWidth: 6,
  points: AVENUES.map((x): Point => [x, z]),
});

export const MALIBU: WorldMap = {
  id: 'malibu',
  name: 'Malibu',
  loop: 'coast-loop',
  roads: [
    { id: 'coast-loop', name: 'Pacific Coast Highway', kind: 'highway', closed: true, halfWidth: 7.4, points: COAST_LOOP },
    avenue(-400, 'Cross Creek Ave'),
    avenue(-200, 'Webb Way'),
    avenue(0, 'Main Street'),
    avenue(200, 'Civic Center Way'),
    avenue(400, 'Rambla Ave'),
    street(320, 'Surfrider St'),
    street(120, 'Colony Rd'),
    street(-80, 'Sunset Blvd'),
    street(-280, 'Topanga St'),
    street(-480, 'Canyon Crest Dr'),
    {
      id: 'canyon',
      name: 'Latigo Canyon Road',
      kind: 'canyon',
      closed: false,
      halfWidth: 5,
      points: [[-400, -80], [-480, -150], [-570, -60], [-650, -170], [-740, -40], [-820, -150], [-900, -10], [-980, -140], [-1060, 40], [-1150, -80], [-1240, 30], [-1340, 0]],
    },
    {
      id: 'harbor',
      name: 'Harbor Boulevard',
      kind: 'street',
      closed: false,
      halfWidth: 6.5,
      points: [[400, 120], [650, 120], [850, 80], [1100, 20], [1380, 0]],
    },
    {
      id: 'pier',
      name: 'Malibu Pier',
      kind: 'pier',
      closed: false,
      halfWidth: 4.5,
      points: [[700, 530], [700, 600], [700, 700], [700, 790]],
    },
  ],
  shoreZ: 640,
  shoreWave: [12, 160],
  shoreBays: [[-380, 84, 41], [149, 173, 88], [475, 103, 67], [957, 171, 39]],
  bounds: { minX: -1480, maxX: 1500, minZ: -760, maxZ: 900 },
  garages: [
    { id: 'downtown', name: 'Main Street Garage', road: 'avenue-0', at: 300, side: 1 },
    { id: 'beach', name: 'Surfrider Garage', road: 'street-320', at: 120, side: -1 },
    { id: 'canyon', name: 'Canyon Garage', road: 'canyon', at: 470, side: 1 },
    { id: 'harbor', name: 'Harbor Garage', road: 'harbor', at: 420, side: -1 },
  ],
  ramps: [
    { id: 'beach-ramp', x: -120, z: 585, yaw: Math.PI / 2, length: 16, width: 9, height: 3.4 },
    { id: 'beach-kicker', x: 360, z: 595, yaw: -Math.PI / 2, length: 11, width: 7, height: 2.2 },
    { id: 'park-ramp', x: 100, z: 40, yaw: Math.PI, length: 14, width: 8, height: 2.8 },
  ],
  mounds: [
    { x: -560, z: -330, rx: 120, rz: 140, height: 46 },
    { x: -820, z: -380, rx: 160, rz: 150, height: 70 },
    { x: -1100, z: -320, rx: 130, rz: 170, height: 58 },
    { x: -700, z: 140, rx: 110, rz: 70, height: 34 },
    { x: -960, z: 170, rx: 120, rz: 80, height: 42 },
    { x: -1220, z: 230, rx: 80, rz: 110, height: 36 },
    { x: -495, z: -515, rx: 72, rz: 82, height: 42 },
    { x: -690, z: -505, rx: 105, rz: 92, height: 64 },
    { x: -970, z: -515, rx: 112, rz: 88, height: 74 },
    { x: -1205, z: -380, rx: 68, rz: 76, height: 48 },
    { x: -480, z: -235, rx: 56, rz: 54, height: 28 },
    { x: -650, z: -265, rx: 68, rz: 60, height: 36 },
    { x: -985, z: -255, rx: 75, rz: 70, height: 44 },
    { x: -1210, z: -210, rx: 75, rz: 82, height: 42 },
    { x: -535, z: 120, rx: 95, rz: 105, height: 38 },
    { x: -545, z: 345, rx: 110, rz: 108, height: 34 },
    { x: -790, z: 335, rx: 130, rz: 112, height: 44 },
    { x: -1060, z: 365, rx: 125, rz: 108, height: 48 },
    { x: -835, z: 105, rx: 70, rz: 62, height: 32 },
    { x: -1155, z: 105, rx: 52, rz: 55, height: 26 },
    { x: 62, z: 7, rx: 16, rz: 9, height: 1.42 },
    { x: 139, z: 39, rx: 20, rz: 12, height: 1.84 },
    { x: -341, z: 202, rx: 19, rz: 13, height: 1.72 },
    { x: -269, z: 245, rx: 14, rz: 10, height: 1.19 },
    { x: -364, z: 555, rx: 21, rz: 9, height: 0.94 },
    { x: 128, z: 546, rx: 23, rz: 9, height: 1.06 },
    { x: 210, z: 558, rx: 14, rz: 9, height: 1.22 },
    { x: 463, z: 554, rx: 18, rz: 9, height: 0.87 },
  ],
  patrols: [
    { road: 'coast-loop', at: 900 },
    { road: 'coast-loop', at: 4200 },
    { road: 'avenue-0', at: 500 },
    { road: 'avenue--200', at: 200 },
    { road: 'street--80', at: 300 },
    { road: 'street-320', at: 600 },
    { road: 'harbor', at: 300 },
    { road: 'canyon', at: 700 },
  ],
  districts: [
    { kind: 'downtown', minX: -400, maxX: 400, minZ: NORTH_Z, maxZ: PCH_Z },
    { kind: 'harbor', minX: 420, maxX: 1340, minZ: -600, maxZ: 500 },
    { kind: 'beach-houses', minX: -1220, maxX: -440, minZ: 0, maxZ: 0 },
  ],
  avenues: AVENUES,
  streets: STREETS,
  parks: [[100, 20], [-300, 220]],
  openingLots: LATIGO_LOTS,
  streetBuildings: [
    { model: 'abandoned-building', x: 616, z: 151, width: 15, depth: 14.98, height: 9.77, yaw: Math.PI },
    { model: 'brick-shop', x: 463, z: 101, width: 10.4, depth: 8.77, height: 8.64, yaw: 0 },
  ],
  shoreCafes: [
    { x: 673, z: 558, width: 16, depth: 9.4, height: 3.9, tone: 0.25 },
    { x: 763, z: 568, width: 20, depth: 11.6, height: 4.35, tone: 0.78 },
  ],
  seed: 4242,
};
