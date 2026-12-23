import { M } from '../dmath.ts';
import { clamp, lerp } from '../math.ts';
import type { Rng } from '../rng.ts';
import { resolveClearPoint } from './citizen-schedule.ts';
import { nearestRoad, roadPointAt } from './roads.ts';
import type { Crossing } from './town.ts';
import { pushOutOfBlocks, surfaceAt, type World } from './world.ts';

export const CITIZEN_PARKING = {
  curbInset: 1.15,
  laneOffset: 2.35,
  stallSpacing: 12,
  minStallSeparation: 6.2,
  intersectionClearance: 18,
  crossingClearance: 16,
  drivewayClearance: 7.5,
  hydrantClearance: 5.0,
  fixtureClearance: 3.2,
  minRoadHalfWidth: 5.5,
  maxAssignDistance: 180,
  usagePenaltyMetres: 48,
  strollSpeedMs: 1.38,
  strollPauseShare: 0.12,
  strollPauseCount: 2,
  cellMetres: 40,
} as const;

export const STROLL_ACTIVE_SPAN = 1 - CITIZEN_PARKING.strollPauseCount * CITIZEN_PARKING.strollPauseShare;

export interface ParkingStall {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly roadX: number;
  readonly roadZ: number;
  readonly roadYaw: number;
  readonly kind: 'lot' | 'curb';
}

export interface ParkingIndex {
  readonly stalls: readonly ParkingStall[];
  readonly cells: ReadonlyMap<number, readonly ParkingStall[]>;
}

export interface StrollWaypoint {
  readonly x: number;
  readonly z: number;
}

export interface StrollLoop {
  readonly waypoints: readonly StrollWaypoint[];
  readonly segLengths: readonly number[];
  readonly totalLength: number;
}

export interface StrollSample {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly walking: boolean;
  readonly speed: number;
}

function stallCellKey(x: number, z: number): number {
  const cx = Math.floor(x / CITIZEN_PARKING.cellMetres);
  const cz = Math.floor(z / CITIZEN_PARKING.cellMetres);
  return ((cx + 2048) << 12) | ((cz + 2048) & 0xfff);
}

function addToGrid(grid: Map<number, ParkingStall[]>, stall: ParkingStall): void {
  const key = stallCellKey(stall.x, stall.z);
  let list = grid.get(key);
  if (!list) {
    list = [];
    grid.set(key, list);
  }
  list.push(stall);
}

function hasNearbyStall(grid: ReadonlyMap<number, readonly ParkingStall[]>, x: number, z: number, minDist: number): boolean {
  const minSq = minDist * minDist;
  const cx = Math.floor(x / CITIZEN_PARKING.cellMetres);
  const cz = Math.floor(z / CITIZEN_PARKING.cellMetres);
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const key = (((cx + dx) + 2048) << 12) | (((cz + dz) + 2048) & 0xfff);
      const list = grid.get(key);
      if (!list) continue;
      for (const s of list) {
        const ddx = s.x - x;
        const ddz = s.z - z;
        if (ddx * ddx + ddz * ddz < minSq) return true;
      }
    }
  }
  return false;
}

interface AvoidPoint {
  readonly x: number;
  readonly z: number;
  readonly rSq: number;
}

function buildAvoidGrid(world: World, crossings: readonly Crossing[]): Map<number, AvoidPoint[]> {
  const pts: AvoidPoint[] = [];
  const cSq = CITIZEN_PARKING.crossingClearance * CITIZEN_PARKING.crossingClearance;
  const dSq = CITIZEN_PARKING.drivewayClearance * CITIZEN_PARKING.drivewayClearance;
  const hSq = CITIZEN_PARKING.hydrantClearance * CITIZEN_PARKING.hydrantClearance;
  const fSq = CITIZEN_PARKING.fixtureClearance * CITIZEN_PARKING.fixtureClearance;

  for (const c of crossings) pts.push({ x: c.x, z: c.z, rSq: cSq });
  for (const lane of world.loadingLanes) {
    const lr = Math.max(lane.halfWidth, lane.halfLength) + 3.5;
    pts.push({ x: lane.x, z: lane.z, rSq: Math.max(dSq, lr * lr) });
  }
  for (const g of world.garages) {
    pts.push({ x: g.x, z: g.z, rSq: dSq * 1.4 });
  }
  for (const r of world.ramps) {
    const rr = Math.max(r.length, r.width) + 6;
    pts.push({ x: r.x, z: r.z, rSq: rr * rr });
  }
  if (world.grocery) {
    for (const d of world.grocery.drives) {
      pts.push({ x: (d.surface.minX + d.surface.maxX) * 0.5, z: (d.surface.minZ + d.surface.maxZ) * 0.5, rSq: dSq * 1.5 });
    }
  }
  for (const lot of world.cityLots) for (const entry of lot.entries) pts.push({ x: entry.x, z: entry.z, rSq: dSq * 1.5 });
  for (const h of world.scenery.hydrants) pts.push({ x: h.x, z: h.z, rSq: hSq });
  for (const lamp of world.lampPosts) pts.push({ x: lamp.x, z: lamp.z, rSq: fSq });
  for (const lot of world.houseLots) {
    if (lot.drive) pts.push({ x: lot.drive.x, z: lot.drive.z, rSq: dSq });
  }

  const grid = new Map<number, AvoidPoint[]>();
  for (const pt of pts) {
    const key = stallCellKey(pt.x, pt.z);
    let list = grid.get(key);
    if (!list) {
      list = [];
      grid.set(key, list);
    }
    list.push(pt);
  }
  return grid;
}

interface RoadSampleCell {
  readonly roadId: string;
  readonly x: number;
  readonly z: number;
}

function buildRoadNodeGrid(world: World): Map<number, RoadSampleCell[]> {
  const grid = new Map<number, RoadSampleCell[]>();
  for (const road of world.roads) {
    const step = Math.max(1, Math.floor(8 / Math.max(0.5, road.spacing)));
    for (let i = 0; i < road.samples.length; i += step) {
      const sp = road.samples[i];
      if (!sp) continue;
      const key = stallCellKey(sp.x, sp.z);
      let list = grid.get(key);
      if (!list) {
        list = [];
        grid.set(key, list);
      }
      list.push({ roadId: road.id, x: sp.x, z: sp.z });
    }
  }
  return grid;
}

function isNearOtherRoad(
  roadGrid: ReadonlyMap<number, readonly RoadSampleCell[]>,
  roadId: string,
  x: number,
  z: number,
  minDist: number,
): boolean {
  const minSq = minDist * minDist;
  const cx = Math.floor(x / CITIZEN_PARKING.cellMetres);
  const cz = Math.floor(z / CITIZEN_PARKING.cellMetres);
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const key = (((cx + dx) + 2048) << 12) | (((cz + dz) + 2048) & 0xfff);
      const list = roadGrid.get(key);
      if (!list) continue;
      for (const sp of list) {
        if (sp.roadId === roadId) continue;
        const ddx = sp.x - x;
        const ddz = sp.z - z;
        if (ddx * ddx + ddz * ddz < minSq) return true;
      }
    }
  }
  return false;
}

export function buildParkingIndex(world: World, crossings: readonly Crossing[]): ParkingIndex {
  const stalls: ParkingStall[] = [];
  const cells = new Map<number, ParkingStall[]>();

  if (world.grocery) {
    for (const st of world.grocery.stalls) {
      if (st.use !== 'open') continue;
      let occupied = false;
      for (const p of world.grocery.parked) {
        const dx = p.x - st.x;
        const dz = p.z - st.z;
        if (dx * dx + dz * dz < 2.6 * 2.6) {
          occupied = true;
          break;
        }
      }
      if (occupied) continue;
      const roadX = st.x - M.sin(st.yaw) * 4.2;
      const roadZ = st.z - M.cos(st.yaw) * 4.2;
      const stall: ParkingStall = {
        id: stalls.length,
        x: st.x,
        z: st.z,
        yaw: st.yaw,
        roadX,
        roadZ,
        roadYaw: st.yaw + M.PI,
        kind: 'lot',
      };
      stalls.push(stall);
      addToGrid(cells, stall);
    }
  }

  const avoidGrid = buildAvoidGrid(world, crossings);
  const roadGrid = buildRoadNodeGrid(world);

  const blockedByAvoid = (x: number, z: number): boolean => {
    const cx = Math.floor(x / CITIZEN_PARKING.cellMetres);
    const cz = Math.floor(z / CITIZEN_PARKING.cellMetres);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const key = (((cx + dx) + 2048) << 12) | (((cz + dz) + 2048) & 0xfff);
        const list = avoidGrid.get(key);
        if (!list) continue;
        for (const pt of list) {
          const ddx = pt.x - x;
          const ddz = pt.z - z;
          if (ddx * ddx + ddz * ddz < pt.rSq) return true;
        }
      }
    }
    return false;
  };

  for (const road of world.roads) {
    if (road.residential) continue;
    if (road.kind !== 'street' && road.kind !== 'highway') continue;
    if (road.halfWidth < CITIZEN_PARKING.minRoadHalfWidth) continue;
    const curbOffset = road.halfWidth - CITIZEN_PARKING.curbInset;
    const startS = road.closed ? 0 : CITIZEN_PARKING.intersectionClearance;
    const endS = road.closed ? road.length - CITIZEN_PARKING.stallSpacing : road.length - CITIZEN_PARKING.intersectionClearance;

    for (let s = startS; s <= endS; s += CITIZEN_PARKING.stallSpacing) {
      const sample = roadPointAt(road, s);
      if (isNearOtherRoad(roadGrid, road.id, sample.x, sample.z, CITIZEN_PARKING.intersectionClearance)) continue;
      const rx = -sample.tz;
      const rz = sample.tx;

      for (const side of [1, -1] as const) {
        const px = sample.x + rx * curbOffset * side;
        const pz = sample.z + rz * curbOffset * side;
        if (blockedByAvoid(px, pz)) continue;
        if (hasNearbyStall(cells, px, pz, CITIZEN_PARKING.minStallSeparation)) continue;
        if (surfaceAt(world, px, pz) !== 'road') continue;
        if (pushOutOfBlocks(world, px, pz, 1.35, 0, 2.0)) continue;
        const roadHit = nearestRoad(world.index, px, pz, road.halfWidth + 2);
        if (roadHit && roadHit.road.id !== road.id) continue;

        const roadX = sample.x + rx * CITIZEN_PARKING.laneOffset * side;
        const roadZ = sample.z + rz * CITIZEN_PARKING.laneOffset * side;
        const yaw = M.atan2(sample.tx * side, sample.tz * side);
        const stall: ParkingStall = {
          id: stalls.length,
          x: px,
          z: pz,
          yaw,
          roadX,
          roadZ,
          roadYaw: yaw,
          kind: 'curb',
        };
        stalls.push(stall);
        addToGrid(cells, stall);
      }
    }
  }

  return { stalls, cells };
}

export function assignParkingStall(
  index: ParkingIndex,
  targetX: number,
  targetZ: number,
  usage: Map<number, number>,
  fallbackX: number,
  fallbackZ: number,
  fallbackYaw: number,
  maxDist: number = CITIZEN_PARKING.maxAssignDistance,
): ParkingStall {
  const cx = Math.floor(targetX / CITIZEN_PARKING.cellMetres);
  const cz = Math.floor(targetZ / CITIZEN_PARKING.cellMetres);
  const span = Math.max(2, Math.ceil(maxDist / CITIZEN_PARKING.cellMetres));
  let bestFree: ParkingStall | null = null;
  let bestFreeDist = Number.POSITIVE_INFINITY;
  let bestUsed: ParkingStall | null = null;
  let bestUsedScore = Number.POSITIVE_INFINITY;

  for (let dx = -span; dx <= span; dx++) {
    for (let dz = -span; dz <= span; dz++) {
      const key = (((cx + dx) + 2048) << 12) | (((cz + dz) + 2048) & 0xfff);
      const list = index.cells.get(key);
      if (!list) continue;
      for (const st of list) {
        const d = M.hypot(st.x - targetX, st.z - targetZ);
        if (d > maxDist) continue;
        const used = usage.get(st.id) ?? 0;
        if (used === 0) {
          if (d < bestFreeDist) {
            bestFreeDist = d;
            bestFree = st;
          }
        } else {
          const score = d + used * CITIZEN_PARKING.usagePenaltyMetres;
          if (score < bestUsedScore) {
            bestUsedScore = score;
            bestUsed = st;
          }
        }
      }
    }
  }

  if (!bestFree) {
    for (const st of index.stalls) {
      const d = M.hypot(st.x - targetX, st.z - targetZ);
      const used = usage.get(st.id) ?? 0;
      if (used === 0) {
        if (d < bestFreeDist) {
          bestFreeDist = d;
          bestFree = st;
        }
      } else {
        const score = d + used * CITIZEN_PARKING.usagePenaltyMetres;
        if (score < bestUsedScore) {
          bestUsedScore = score;
          bestUsed = st;
        }
      }
    }
  }

  const chosen = bestFree ?? bestUsed;
  if (chosen) {
    usage.set(chosen.id, (usage.get(chosen.id) ?? 0) + 1);
    return chosen;
  }
  return {
    id: -1,
    x: fallbackX,
    z: fallbackZ,
    yaw: fallbackYaw,
    roadX: fallbackX,
    roadZ: fallbackZ,
    roadYaw: fallbackYaw,
    kind: 'curb',
  };
}

export function buildLeisureStrollLoop(
  world: World,
  park: ParkingStall,
  anchorX: number,
  anchorZ: number,
  rng: Rng,
): StrollLoop {
  const fwdX = M.sin(park.yaw);
  const fwdZ = M.cos(park.yaw);
  const outX = park.x - park.roadX;
  const outZ = park.z - park.roadZ;
  const outLen = M.hypot(outX, outZ);
  const sideX = outLen > 0.1 ? outX / outLen : -fwdZ;
  const sideZ = outLen > 0.1 ? outZ / outLen : fwdX;

  const entryRawX = park.x + sideX * 2.4;
  const entryRawZ = park.z + sideZ * 2.4;
  const startPt = resolveClearPoint(world, entryRawX, entryRawZ, 0.65);

  const toAnchorX = anchorX - startPt.x;
  const toAnchorZ = anchorZ - startPt.z;
  const anchorDist = M.hypot(toAnchorX, toAnchorZ);
  const dirSign = rng.next() < 0.5 ? 1 : -1;
  const strideA = 22 + rng.next() * 24;
  const strideB = 14 + rng.next() * 18;

  const wp1 = anchorDist > 6 && anchorDist < 65
    ? resolveClearPoint(world, anchorX, anchorZ, 0.65)
    : resolveClearPoint(world, startPt.x + fwdX * strideA * dirSign, startPt.z + fwdZ * strideA * dirSign, 0.65);

  const leg1X = wp1.x - startPt.x;
  const leg1Z = wp1.z - startPt.z;
  const leg1Len = Math.max(1, M.hypot(leg1X, leg1Z));
  const ux = leg1X / leg1Len;
  const uz = leg1Z / leg1Len;
  const px = -uz * dirSign;
  const pz = ux * dirSign;

  const wp2 = resolveClearPoint(world, wp1.x + ux * strideB + px * 8, wp1.z + uz * strideB + pz * 8, 0.65);
  const wp3 = resolveClearPoint(world, wp2.x - ux * (strideB * 0.7) + px * 10, wp2.z - uz * (strideB * 0.7) + pz * 10, 0.65);
  const wp4 = resolveClearPoint(world, startPt.x + px * 5 - ux * 6, startPt.z + pz * 5 - uz * 6, 0.65);

  const waypoints: StrollWaypoint[] = [startPt, wp1, wp2, wp3, wp4, startPt];
  const segLengths: number[] = [];
  let totalLength = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    const len = a && b ? Math.max(0.5, M.hypot(b.x - a.x, b.z - a.z)) : 1;
    segLengths.push(len);
    totalLength += len;
  }

  return { waypoints, segLengths, totalLength: Math.max(1, totalLength) };
}

function sampleStrollPath(loop: StrollLoop, fraction: number): { readonly x: number; readonly z: number; readonly yaw: number } {
  const dist = clamp(fraction, 0, 1) * loop.totalLength;
  let acc = 0;
  for (let i = 0; i < loop.segLengths.length; i++) {
    const len = loop.segLengths[i] ?? 1;
    const a = loop.waypoints[i];
    const b = loop.waypoints[i + 1];
    if (!a || !b) break;
    if (acc + len >= dist || i === loop.segLengths.length - 1) {
      const local = clamp((dist - acc) / Math.max(0.01, len), 0, 1);
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const yaw = M.hypot(dx, dz) > 0.05 ? M.atan2(dx, dz) : 0;
      return { x: lerp(a.x, b.x, local), z: lerp(a.z, b.z, local), yaw };
    }
    acc += len;
  }
  const first = loop.waypoints[0] ?? { x: 0, z: 0 };
  return { x: first.x, z: first.z, yaw: 0 };
}

export function sampleStrollLoop(loop: StrollLoop, progress: number): StrollSample {
  const f = clamp(progress, 0, 1);
  const pauseHalf = CITIZEN_PARKING.strollPauseShare * 0.5;
  const pauses: readonly [number, number] = [0.32, 0.68];
  const activeSpan = Math.max(0.2, STROLL_ACTIVE_SPAN);
  let walkProgress = f;
  for (const center of pauses) {
    const start = center - pauseHalf;
    const end = center + pauseHalf;
    if (f >= start && f <= end) {
      const normalized = clamp((walkProgress - (f - start)) / activeSpan, 0, 1);
      const sample = sampleStrollPath(loop, normalized);
      return { x: sample.x, z: sample.z, yaw: sample.yaw, walking: false, speed: 0 };
    }
    if (f > end) {
      walkProgress -= CITIZEN_PARKING.strollPauseShare;
    }
  }
  const normalized = clamp(walkProgress / activeSpan, 0, 1);
  const sample = sampleStrollPath(loop, normalized);
  return { x: sample.x, z: sample.z, yaw: sample.yaw, walking: true, speed: CITIZEN_PARKING.strollSpeedMs };
}
