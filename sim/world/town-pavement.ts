import { lerp, smoothstep } from '../math.ts';
import { roadIndexAt, roadSample, type Road } from './roads.ts';

export type DefectKind = 'repair' | 'tar' | 'pothole' | 'seam';
export interface PavementDefect {
  readonly kind: DefectKind;
  readonly x: number; readonly z: number; readonly yaw: number;
  readonly width: number; readonly length: number; readonly depth: number;
  readonly roadId: string; readonly s: number; readonly lateral: number;
}
export interface Pavement {
  readonly defects: readonly PavementDefect[];
  readonly cells: ReadonlyMap<number, readonly PavementDefect[]>;
}

export const PAVEMENT = {
  cellMetres: 16,
  maxDepth: 0.042,
  station: 69,
  firstStation: 39,
  junctionBuffer: 13,
  holeWidth: [0.67, 1.14],
  holeLength: [0.62, 1.22],
  repairWidth: [1.2, 2.15],
  repairLength: [1.55, 3.95],
  seamWidth: [0.34, 0.53],
  seamLength: [2.8, 5.1],
  tarWidth: [0.4, 0.68],
  tarLength: [1.9, 3.7],
  shoulderClearance: 0.62,
  focus: [
    ['harbor', 423, -0.45, 'repair'], ['harbor', 440, 0.42, 'pothole'],
    ['harbor', 607, 0.58, 'seam'], ['avenue-0', 330, -0.44, 'pothole'],
    ['street-320', 185, -0.42, 'repair'], ['coast-loop', 2074, 0.54, 'tar'],
  ],
} as const;

const key = (x: number, z: number): number => Math.floor(x / PAVEMENT.cellMetres) * 1024 + Math.floor(z / PAVEMENT.cellMetres);

function hash(index: number): number {
  const n = Math.imul(index ^ (index >>> 13), 1103515245);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function planPavement(roads: readonly Road[], enabled: boolean): Pavement {
  const defects: PavementDefect[] = [];
  const cells = new Map<number, PavementDefect[]>();
  if (!enabled) return { defects, cells };
  const add = (road: Road, distance: number, laneShare: number, kind: DefectKind, seed: number): void => {
    const size: readonly [readonly [number, number], readonly [number, number]] = kind === 'pothole' ? [PAVEMENT.holeWidth, PAVEMENT.holeLength] : kind === 'repair' ? [PAVEMENT.repairWidth, PAVEMENT.repairLength] : kind === 'tar' ? [PAVEMENT.tarWidth, PAVEMENT.tarLength] : [PAVEMENT.seamWidth, PAVEMENT.seamLength];
    const [widths, lengths] = size;
    const width = lerp(...widths, hash(seed * 3 + 5)), length = lerp(...lengths, hash(seed * 7 + 9));
    const sample = roadSample(road, roadIndexAt(road, distance));
    const share = Math.abs(laneShare);
    const lateral = Math.sign(laneShare) * Math.min(road.halfWidth * share, road.halfWidth - PAVEMENT.shoulderClearance - width / 2);
    const depth = kind === 'pothole' ? lerp(0.021, PAVEMENT.maxDepth, hash(seed * 5 + 11)) : 0;
    const yaw = Math.atan2(sample.tx, sample.tz) + (hash(seed + 6) - 0.5) * (kind === 'pothole' ? 0.52 : 0.18);
    const x = sample.x + sample.nx * lateral, z = sample.z + sample.nz * lateral;
    const defect = { kind, x, z, yaw, width, length, depth, roadId: road.id, s: sample.s, lateral };
    defects.push(defect);
    if (kind !== 'pothole') return;
    const reach = Math.hypot(width, length) / 2;
    for (let cx = Math.floor((x - reach) / PAVEMENT.cellMetres); cx <= Math.floor((x + reach) / PAVEMENT.cellMetres); cx++) {
      for (let cz = Math.floor((z - reach) / PAVEMENT.cellMetres); cz <= Math.floor((z + reach) / PAVEMENT.cellMetres); cz++) {
        const cell = key(cx * PAVEMENT.cellMetres, cz * PAVEMENT.cellMetres);
        const nearby = cells.get(cell) ?? [];
        nearby.push(defect);
        cells.set(cell, nearby);
      }
    }
  };
  roads.forEach((road, i) => {
    if (road.kind === 'pier' || road.kind === 'canyon') return;
    for (let slot = 0, s = PAVEMENT.firstStation; s < road.length - PAVEMENT.firstStation; s += PAVEMENT.station, slot++) {
      const seed = (i + 1) * 239 + (slot + 1) * 47;
      const shift = (hash(seed) - 0.5) * PAVEMENT.station * 0.58;
      const at = s + shift;
      if (road.controlAt.some((point) => Math.abs(at - point) < PAVEMENT.junctionBuffer)
        || PAVEMENT.focus.some(([id, focus]) => id === road.id && Math.abs(at - focus) < PAVEMENT.junctionBuffer)) continue;
      const damage = hash(seed * 2 + 3);
      const kind = damage < 0.15 && road.kind === 'street' ? 'pothole' : damage < 0.46 ? 'repair' : damage < 0.78 ? 'tar' : 'seam';
      const laneShare = (hash(seed + 13) < 0.5 ? -1 : 1) * (kind === 'seam' ? 0.87 : lerp(0.23, 0.69, hash(seed + 55)));
      add(road, at, laneShare, kind, seed);
    }
  });
  PAVEMENT.focus.forEach(([id, s, share, kind], index) => {
    const road = roads.find((candidate) => candidate.id === id);
    if (road) add(road, s, share, kind, index + 53);
  });
  return { defects, cells };
}

export function potholeDepth(pavement: Pavement, x: number, z: number): number {
  const nearby = pavement.cells.get(key(x, z));
  if (!nearby) return 0;
  let depth = 0;
  for (const hole of nearby) {
    const dx = x - hole.x, dz = z - hole.z;
    const sine = Math.sin(hole.yaw), cosine = Math.cos(hole.yaw);
    const u = (dx * cosine - dz * sine) / (hole.width / 2);
    const v = (dx * sine + dz * cosine) / (hole.length / 2);
    depth = Math.max(depth, hole.depth * (1 - smoothstep(0.28, 1, Math.hypot(u, v))));
  }
  return depth;
}
