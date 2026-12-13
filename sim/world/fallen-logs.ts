import { M } from '../dmath.ts';
import { mulberry32 as seededRandom } from '../rng.ts';
import { onAnyRoad, roadSample } from './roads.ts';
import { blocksNear, type WorldLayout as World } from './world.ts';
import type { LooseProp } from './loose-props.ts';
import type { StreetObstacle } from './street-scenery.ts';
import { circleInsideBounds, circleOutOfMound } from './push-geometry.ts';
import { hillsHeightAt } from './mound-height.ts';

const between = (random: () => number, low: number, high: number) => low + (high - low) * random();

export const FALLEN_LOGS = {
  url: 'models/scenery/fallen-log.glb',
  shadowUrl: 'models/scenery/fallen-log-shadow.png',
  seed: 733,
  minHillHeight: 4,
  perHill: [1, 5],
  verge: { stationMetres: 46, chance: 0.42, offset: [4.5, 24], alongShare: 0.6 },
  ring: [0.68, 1.14],
  rim: [1.035, 1.26],
  scale: [0.65, 1.3],
  length: 3.051,
  height: 0.29,
  sinkShare: 0.18,
  maxPitch: 0.025,
  halfDepth: 0.138,
  clearance: 0.1,
  roadMargin: 2.5,
  blockMargin: 3,
  shadowReach: 5.797,
  shadowOpacity: 0.6,
  normalStep: 0.75,
  bleach: [1.6, 1.5, 1.36],
  obstacleCell: 24,
  obstacleSearchMargin: 12,
} as const;

export interface FallenLog {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly scale: number;
  readonly prop: LooseProp;
}

function insideBlock(world: World, x: number, z: number): boolean {
  const margin = FALLEN_LOGS.blockMargin;
  for (const index of blocksNear(world, x, z, margin)) {
    const block = world.blocks[index];
    if (block && x > block.minX - margin && x < block.maxX + margin && z > block.minZ - margin && z < block.maxZ + margin) return true;
  }
  return false;
}

function layLog(world: World, x: number, z: number, yaw: number, scale: number): FallenLog | null {
  const half = (FALLEN_LOGS.length * scale) / 2;
  const dx = M.cos(yaw) * half, dz = -M.sin(yaw) * half;
  const ends = [[x - dx, z - dz], [x + dx, z + dz]] as const;
  if ([[x, z], ...ends].some(([px, pz]) => onAnyRoad(world.index, px, pz, FALLEN_LOGS.roadMargin) || insideBlock(world, px, pz))) return null;
  const [tail, head] = ends;
  const low = hillsHeightAt(world.mounds, tail[0], tail[1]);
  const high = hillsHeightAt(world.mounds, head[0], head[1]);
  const slope = (high - low) / (half * 2);
  if (Math.abs(slope) > M.sin(FALLEN_LOGS.maxPitch)) return null;
  const pitch = M.atan2(slope, Math.sqrt(1 - slope * slope));
  const y = Math.max((low + high) / 2, hillsHeightAt(world.mounds, x, z)) - FALLEN_LOGS.height * scale * FALLEN_LOGS.sinkShare;
  const halfLength = FALLEN_LOGS.halfDepth * scale;
  const prop: LooseProp = { kind: 'loose', model: 'fallen-log', x, y, z, yaw, halfWidth: half, halfLength, height: FALLEN_LOGS.height * scale };
  return { x, y, z, yaw, pitch, scale, prop };
}

interface IndexedObstacle {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export function planFallenLogs(world: World, occupied: readonly StreetObstacle[]): FallenLog[] {
  const random = seededRandom(world.map.seed + FALLEN_LOGS.seed);
  const logs: FallenLog[] = [];
  const cellSize = FALLEN_LOGS.obstacleCell;
  const obstacleGrid = new Map<number, IndexedObstacle[]>();
  for (const other of occupied) {
    const cx = Math.floor(other.x / cellSize);
    const cz = Math.floor(other.z / cellSize);
    const key = (cx + 2048) * 4096 + (cz + 2048);
    const radius = 'radius' in other ? other.radius : 'halfWidth' in other ? M.hypot(other.halfWidth, other.halfLength) : 1;
    const entry: IndexedObstacle = { x: other.x, z: other.z, radius };
    const bucket = obstacleGrid.get(key);
    if (bucket) bucket.push(entry);
    else obstacleGrid.set(key, [entry]);
  }
  const keep = (log: FallenLog | null): void => {
    if (!log) return;
    const { x, z, prop } = log;
    const pad = prop.halfWidth + FALLEN_LOGS.clearance;
    if (circleInsideBounds(world.map.bounds, x, z, pad, pad)) return;
    if (world.mounds.some((hill) => circleOutOfMound(hill, x, z, pad))) return;
    if (logs.some((other) => M.hypot(x - other.x, z - other.z) < pad + other.prop.halfWidth)) return;
    const reach = pad + FALLEN_LOGS.obstacleSearchMargin;
    const minCx = Math.floor((x - reach) / cellSize);
    const maxCx = Math.floor((x + reach) / cellSize);
    const minCz = Math.floor((z - reach) / cellSize);
    const maxCz = Math.floor((z + reach) / cellSize);
    for (let cx = minCx; cx <= maxCx; cx++) {
      const base = (cx + 2048) * 4096;
      for (let cz = minCz; cz <= maxCz; cz++) {
        const bucket = obstacleGrid.get(base + cz + 2048);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const other = bucket[i];
          if (!other || Math.abs(other.x - x) > reach || Math.abs(other.z - z) > reach) continue;
          if (M.hypot(other.x - x, other.z - z) < pad + other.radius) return;
        }
      }
    }
    logs.push(log);
  };
  for (const mound of world.mounds) {
    if (mound.height < FALLEN_LOGS.minHillHeight) continue;
    const count = Math.round(between(random, ...FALLEN_LOGS.perHill));
    for (let i = 0; i < count; i++) {
      const angle = random() * M.PI * 2;
      const share = random();
      const yaw = random() * M.PI * 2, scale = between(random, ...FALLEN_LOGS.scale);
      const before = logs.length;
      for (const [inner, outer] of [FALLEN_LOGS.ring, FALLEN_LOGS.rim]) {
        const radius = inner + share * (outer - inner);
        keep(layLog(world, mound.x + M.cos(angle) * mound.rx * radius, mound.z + M.sin(angle) * mound.rz * radius, yaw, scale));
        if (logs.length > before) break;
      }
    }
  }
  const { stationMetres, chance, offset, alongShare } = FALLEN_LOGS.verge;
  for (const road of world.roads) {
    if (road.kind !== 'canyon') continue;
    for (let s = stationMetres; s < road.length - stationMetres; s += stationMetres) {
      for (const side of [-1, 1]) {
        if (random() > chance) continue;
        const sample = roadSample(road, Math.round(s / road.spacing));
        const lateral = side * (road.halfWidth + between(random, ...offset));
        const along = (random() - 0.5) * stationMetres * alongShare;
        keep(layLog(world, sample.x + sample.nx * lateral + sample.tx * along, sample.z + sample.nz * lateral + sample.tz * along, random() * M.PI * 2, between(random, ...FALLEN_LOGS.scale)));
      }
    }
  }
  return logs;
}
