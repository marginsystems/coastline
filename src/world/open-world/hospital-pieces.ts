import { WARD } from '../../../sim/world/hospital.ts';
import type { FittingBucket, FittingPut } from './interior-put.ts';
import { turned } from './interior-put.ts';

export const HOSPITAL_TINT = {
  linen: 0xdcd3c1, cream: 0xe0d6c2, white: 0xe9e6dd, oak: 0xa87a4c, oakDark: 0x7d5936, sage: 0x6f9080, sageDark: 0x42635a, sea: 0x1f5a63, coral: 0xc4593a, sand: 0xdcc59d,
  steel: 0xa9b2b6, iron: 0x33393d, stone: 0xcfc6b4, floor: 0xb3a68e, inlay: 0x4f7a70, mist: 0x8fb5ab, mistDark: 0x78a197, paper: 0xf7f4ea, leaf: 0x4c7f4f, leafDark: 0x356141, fluid: 0xdce9e4, red: 0xc4463a, blue: 0x3d6f9a, amber: 0xffdfae, daylight: 0xfff4e2,
} as const;

export type HospitalTint = keyof typeof HOSPITAL_TINT;
export type Part = readonly [bucket: FittingBucket, u: number, y: number, v: number, width: number, height: number, depth: number, tint: HospitalTint, yaw?: number, pitch?: number];

export interface Row {
  readonly part: Part;
  readonly times: number;
  readonly step: readonly [u: number, y: number, v: number];
}

export interface Piece {
  readonly parts: readonly Part[];
  readonly rows?: readonly Row[];
}

const QUARTER = Math.PI / 2;
const M = WARD.mattress;

export const HOSPITAL_PIECES = {
  bed: {
    parts: [
      ['fabric', 0, M - 0.063, 0, WARD.bedWidth, 0.126, WARD.bedDepth, 'linen'],
      ['fabric', -0.79, M + 0.021, 0, 0.44, 0.042, 0.75, 'white'],
      ['fabric', 0.95, M + 0.025, 0, 0.36, 0.05, 0.99, 'coral'],
      ['joinery', 0, 0.29, 0, 2.2, 0.06, 0.86, 'steel'],
      ['joinery', 0, 0.13, 0, 1.76, 0.05, 0.56, 'steel'],
      ['joinery', -0.52, 0.21, 0, 0.12, 0.14, 0.34, 'iron'],
      ['joinery', 0.52, 0.21, 0, 0.12, 0.14, 0.34, 'iron'],
      ['joinery', -1.165, 0.6, 0, 0.05, 0.6, 0.94, 'cream'],
      ['joinery', -1.196, 0.62, 0, 0.018, 0.4, 0.74, 'oak'],
      ['joinery', 1.165, 0.5, 0, 0.05, 0.4, 0.94, 'cream'],
      ['joinery', 1.196, 0.5, 0, 0.018, 0.24, 0.74, 'oak'],
      ['round', -1.165, 0.92, 0, 0.042, 0.94, 0.042, 'steel', 0, QUARTER],
      ['round', 1.165, 0.72, 0, 0.042, 0.94, 0.042, 'steel', 0, QUARTER],
      ['round', -0.42, 0.7, -0.52, 0.032, 1.1, 0.032, 'steel', QUARTER, QUARTER],
      ['round', -0.42, 0.59, -0.52, 0.024, 1.1, 0.024, 'steel', QUARTER, QUARTER],
      ['round', -0.42, 0.33, 0.47, 0.032, 1.1, 0.032, 'steel', QUARTER, QUARTER],
      ['joinery', 1.214, 0.5, 0.18, 0.012, 0.28, 0.21, 'iron'],
      ['joinery', 1.222, 0.49, 0.18, 0.008, 0.24, 0.18, 'paper'],
    ],
    rows: [
      { part: ['round', -0.96, 0.52, -0.52, 0.026, 0.38, 0.026, 'steel'], times: 4, step: [0.36, 0, 0] },
      { part: ['round', -0.82, 0.06, -0.33, 0.12, 0.045, 0.12, 'iron', 0, QUARTER], times: 2, step: [1.64, 0, 0] },
      { part: ['round', -0.82, 0.06, 0.33, 0.12, 0.045, 0.12, 'iron', 0, QUARTER], times: 2, step: [1.64, 0, 0] },
    ],
  },
  dripStand: {
    parts: [
      ['round', 0, 1.05, 0, 0.03, 2, 0.03, 'steel'],
      ['round', 0, 2.04, 0, 0.02, 0.42, 0.02, 'steel', QUARTER, QUARTER],
      ['joinery', 0.17, 1.85, 0, 0.17, 0.3, 0.06, 'fluid'],
      ['joinery', 0.17, 1.8, 0.032, 0.13, 0.13, 0.008, 'blue'],
      ['round', 0.17, 1.66, 0, 0.03, 0.09, 0.03, 'fluid'],
      ['round', 0.17, 1.38, 0, 0.009, 0.5, 0.009, 'fluid'],
      ['joinery', 0, 1.2, 0.05, 0.14, 0.22, 0.09, 'cream'],
      ['lamps', 0, 1.25, 0.098, 0.09, 0.05, 0.006, 'mist'],
      ['joinery', 0, 0.07, 0, 0.54, 0.03, 0.045, 'steel', 0.3],
      ['joinery', 0, 0.07, 0, 0.54, 0.03, 0.045, 'steel', 1.35],
      ['joinery', 0, 0.07, 0, 0.54, 0.03, 0.045, 'steel', 2.4],
    ],
  },
  monitorStand: {
    parts: [
      ['joinery', 0, 0.05, 0, 0.68, 0.1, 0.48, 'iron'],
      ['joinery', 0, 0.48, 0, 0.74, 0.76, 0.56, 'oak'],
      ['joinery', 0, 0.88, 0, 0.8, 0.036, 0.62, 'stone'],
      ['joinery', 0, 0.92, 0, 0.26, 0.05, 0.2, 'iron'],
      ['joinery', 0, 1.16, 0, 0.62, 0.44, 0.15, 'cream'],
      ['joinery', 0.31, 0.91, 0.17, 0.11, 0.05, 0.16, 'white'],
    ],
    rows: [
      { part: ['joinery', 0, 0.23, 0.284, 0.69, 0.235, 0.018, 'cream'], times: 3, step: [0, 0.25, 0] },
      { part: ['metal', 0, 0.3, 0.3, 0.22, 0.016, 0.02, 'steel'], times: 3, step: [0, 0.25, 0] },
    ],
  },
  reception: {
    parts: [
      ['joinery', 0, 0.045, 0, 3.32, 0.09, 0.6, 'iron'],
      ['joinery', 0, 0.52, 0, 3.4, 0.86, 0.64, 'sageDark'],
      ['joinery', 0, 0.995, 0, 3.5, 0.06, 0.76, 'stone'],
      ['lamps', 0, 0.95, 0.345, 3.3, 0.018, 0.02, 'amber'],
      ['joinery', 1.05, 1.036, 0.2, 0.32, 0.012, 0.24, 'paper'],
      ['joinery', 1.12, 1.05, 0.2, 0.3, 0.012, 0.22, 'coral', 0.3],
      ['joinery', -0.35, 1.05, -0.18, 0.2, 0.05, 0.19, 'iron'],
      ['round', -0.35, 1.09, -0.18, 0.045, 0.2, 0.045, 'iron', QUARTER, QUARTER],
      ['round', -1.42, 1.1, 0.12, 0.12, 0.16, 0.12, 'coral'],
      ['ball', -1.42, 1.3, 0.12, 0.3, 0.27, 0.28, 'leaf'],
      ['ball', -1.32, 1.36, 0.1, 0.19, 0.2, 0.19, 'leafDark'],
      ['ball', -1.5, 1.4, 0.16, 0.09, 0.09, 0.09, 'white'],
      ['ball', -1.38, 1.45, 0.16, 0.08, 0.08, 0.08, 'sand'],
      ['round', 0.42, 1.1, 0.24, 0.06, 0.15, 0.06, 'white'],
      ['round', 0.42, 1.19, 0.24, 0.02, 0.04, 0.02, 'sea'],
    ],
    rows: [
      { part: ['joinery', -1.632, 0.52, 0.328, 0.092, 0.82, 0.026, 'oak'], times: 25, step: [0.136, 0, 0] },
      { part: ['joinery', -0.9, 1.05, -0.12, 0.2, 0.02, 0.16, 'iron'], times: 2, step: [1.62, 0, 0] },
      { part: ['joinery', -0.9, 1.14, -0.09, 0.04, 0.18, 0.03, 'iron'], times: 2, step: [1.62, 0, 0] },
      { part: ['joinery', -0.9, 1.33, -0.1, 0.56, 0.34, 0.03, 'iron', 0, 0.08], times: 2, step: [1.62, 0, 0] },
      { part: ['lamps', -0.9, 1.33, -0.118, 0.52, 0.3, 0.006, 'mist', 0, 0.08], times: 2, step: [1.62, 0, 0] },
      { part: ['joinery', -0.9, 1.032, -0.29, 0.42, 0.016, 0.13, 'iron'], times: 2, step: [1.62, 0, 0] },
    ],
  },
  seats: {
    parts: [
      ['joinery', 0, 0.3, 0, 3.2, 0.06, 0.08, 'iron'],
      ['round', -1.3, 0.15, 0, 0.05, 0.3, 0.05, 'steel'],
      ['round', 1.3, 0.15, 0, 0.05, 0.3, 0.05, 'steel'],
      ['joinery', -1.3, 0.02, 0, 0.06, 0.035, 0.56, 'iron'],
      ['joinery', 1.3, 0.02, 0, 0.06, 0.035, 0.56, 'iron'],
    ],
    rows: [
      { part: ['fabric', -1.245, 0.41, 0.03, 0.72, 0.13, 0.58, 'sea'], times: 2, step: [1.66, 0, 0] },
      { part: ['fabric', -0.415, 0.41, 0.03, 0.72, 0.13, 0.58, 'coral'], times: 2, step: [1.66, 0, 0] },
      { part: ['fabric', -1.245, 0.73, -0.25, 0.72, 0.52, 0.1, 'sea', 0, -0.1], times: 2, step: [1.66, 0, 0] },
      { part: ['fabric', -0.415, 0.73, -0.25, 0.72, 0.52, 0.1, 'coral', 0, -0.1], times: 2, step: [1.66, 0, 0] },
      { part: ['joinery', -1.66, 0.6, 0.02, 0.06, 0.035, 0.5, 'oak'], times: 5, step: [0.83, 0, 0] },
      { part: ['joinery', -1.66, 0.46, -0.02, 0.03, 0.28, 0.05, 'steel'], times: 5, step: [0.83, 0, 0] },
    ],
  },
  slatWall: {
    parts: [['joinery', 0, 1.6, 0.01, 4.6, 3.1, 0.02, 'sageDark'], ['joinery', 0, 2.2, 0.075, 3.1, 0.78, 0.03, 'cream']],
    rows: [{ part: ['joinery', -2.22, 1.6, 0.036, 0.1, 3.1, 0.04, 'oak'], times: 28, step: [0.1644, 0, 0] }],
  },
  curtain: {
    parts: [['round', 0, 3.02, 0, 0.034, 5.9, 0.034, 'steel', QUARTER, QUARTER]],
    rows: [
      { part: ['fabric', -2.8, 1.6, 0, 0.21, 2.76, 0.05, 'mist', 0.55], times: 17, step: [0.34, 0, 0] },
      { part: ['fabric', -2.63, 1.6, 0, 0.21, 2.76, 0.05, 'mistDark', -0.55], times: 17, step: [0.34, 0, 0] },
    ],
  },
  bedheadRail: {
    parts: [
      ['joinery', 0, 1.22, 0.035, 5.8, 0.17, 0.07, 'cream'],
      ['joinery', 0, 1.32, 0.035, 5.8, 0.03, 0.08, 'oak'],
      ['lamps', 0, 1.128, 0.04, 5.6, 0.014, 0.04, 'amber'],
    ],
    rows: [
      { part: ['round', -2.2, 1.22, 0.08, 0.075, 0.03, 0.075, 'blue', 0, QUARTER], times: 4, step: [1.45, 0, 0] },
      { part: ['round', -2.06, 1.22, 0.08, 0.075, 0.03, 0.075, 'red', 0, QUARTER], times: 4, step: [1.45, 0, 0] },
      { part: ['joinery', -1.85, 1.22, 0.074, 0.13, 0.1, 0.012, 'white'], times: 4, step: [1.45, 0, 0] },
    ],
  },
  washStation: {
    parts: [
      ['joinery', 0, 0.83, 0.13, 0.52, 0.15, 0.26, 'white'],
      ['matte', 0, 0.9, 0.14, 0.42, 0.014, 0.17, 'steel'],
      ['round', 0, 1.02, 0.05, 0.03, 0.18, 0.03, 'steel'],
      ['round', 0, 1.1, 0.1, 0.024, 0.13, 0.024, 'steel', 0, QUARTER],
      ['joinery', 0, 1.62, 0.02, 0.56, 0.74, 0.03, 'oak'],
      ['joinery', 0, 1.62, 0.038, 0.5, 0.68, 0.008, 'fluid'],
      ['joinery', 0.44, 1.36, 0.06, 0.12, 0.24, 0.1, 'white'],
      ['joinery', 0.68, 1.38, 0.07, 0.26, 0.3, 0.12, 'white'],
      ['joinery', 0.68, 1.22, 0.07, 0.18, 0.05, 0.06, 'paper'],
    ],
  },
  supplies: {
    parts: [
      ['joinery', 0, 1.78, 0.1, 1.5, 0.86, 0.2, 'cream'],
      ['joinery', 0, 1.78, 0.203, 1.4, 0.76, 0.01, 'iron'],
      ['glass', 0, 1.78, 0.225, 1.44, 0.8, 0.01, 'white'],
    ],
    rows: [
      { part: ['joinery', 0, 1.42, 0.17, 1.4, 0.022, 0.1, 'white'], times: 3, step: [0, 0.255, 0] },
      { part: ['goods', -0.35, 1.53, 0.18, 0.62, 0.19, 0.08, 'fluid'], times: 3, step: [0, 0.255, 0] },
      { part: ['goods', 0.36, 1.52, 0.18, 0.6, 0.17, 0.08, 'mist'], times: 3, step: [0, 0.255, 0] },
      { part: ['metal', -0.04, 1.78, 0.24, 0.016, 0.24, 0.02, 'steel'], times: 2, step: [0.08, 0, 0] },
    ],
  },
  leaflets: {
    parts: [['joinery', 0, 1.36, 0.03, 0.74, 0.84, 0.04, 'oak']],
    rows: [
      { part: ['goods', 0, 1.12, 0.075, 0.64, 0.2, 0.05, 'mist'], times: 3, step: [0, 0.25, 0] },
      { part: ['joinery', 0, 1.05, 0.11, 0.68, 0.08, 0.016, 'oakDark'], times: 3, step: [0, 0.25, 0] },
    ],
  },
  bin: {
    parts: [['round', 0, 0.24, 0, 0.27, 0.46, 0.27, 'steel'], ['round', 0, 0.48, 0, 0.28, 0.03, 0.28, 'iron']],
  },
  pottedTree: {
    parts: [
      ['round', 0, 0.2, 0, 0.42, 0.4, 0.42, 'cream'],
      ['round', 0, 0.4, 0, 0.36, 0.02, 0.36, 'iron'],
      ['round', 0, 0.72, 0, 0.04, 0.7, 0.04, 'oakDark'],
      ['ball', 0, 1.24, 0, 0.62, 0.66, 0.6, 'leaf'],
      ['ball', 0.16, 1.5, 0.08, 0.42, 0.44, 0.42, 'leafDark'],
      ['ball', -0.17, 1.44, -0.05, 0.4, 0.4, 0.38, 'leaf'],
      ['ball', 0.02, 1.7, -0.02, 0.32, 0.34, 0.32, 'leaf'],
    ],
  },
} as const satisfies Record<string, Piece>;

export type HospitalPiece = keyof typeof HOSPITAL_PIECES;

const WALL = { left: -WARD.width / 2 + 0.1, right: WARD.width / 2 - 0.1, lobby: -4.86, ward: -5.14, rear: -WARD.depth + 0.12 } as const;

export const HOSPITAL_PLACES: readonly (readonly [piece: HospitalPiece, u: number, v: number, yaw: number])[] = [
  ['bed', 0, WARD.bedZ, 0],
  ['dripStand', -1.44, WARD.bedZ - 0.66, 0],
  ['monitorStand', -1.97, WARD.bedZ, 0],
  ['reception', WARD.counter, WARD.stationZ, 0],
  ['seats', -4.085, -1.8, Math.PI],
  ['slatWall', 4.3, WALL.lobby, 0],
  ['leaflets', -2.35, WALL.lobby, 0],
  ['curtain', -4.4, -9.35, QUARTER],
  ['curtain', 4.4, -9.35, QUARTER],
  ['bedheadRail', 0, WALL.rear, 0],
  ['washStation', 2.5, WALL.ward, Math.PI],
  ['supplies', -2.75, WALL.ward, Math.PI],
  ['bin', 3.45, WALL.ward - 0.2, 0],
  ['pottedTree', -6.5, -4.45, 0],
  ['pottedTree', 6.55, -0.6, 1.2],
  ['pottedTree', 3.95, WALL.rear + 0.3, 2.1],
];

export function placePiece(put: FittingPut, name: HospitalPiece, floor: number): void {
  const { parts, rows = [] }: Piece = HOSPITAL_PIECES[name];
  const lay = ([bucket, u, y, v, width, height, depth, tint, yaw = 0, pitch = 0]: Part, i = 0, [du, dy, dv]: Row['step'] = [0, 0, 0]): void =>
    put(bucket, u + i * du, floor + y + i * dy, v + i * dv, width, height, depth, HOSPITAL_TINT[tint], { yaw, pitch });
  for (const part of parts) lay(part);
  for (const { part, times, step } of rows) for (let i = 0; i < times; i++) lay(part, i, step);
}

export function furnishHospital(put: FittingPut): void {
  for (const [piece, u, v, yaw] of HOSPITAL_PLACES) placePiece(turned(put, u, v, yaw), piece, WARD.floor);
}
