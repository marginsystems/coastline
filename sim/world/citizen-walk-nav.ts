import { M } from '../dmath.ts';
import { clamp } from '../math.ts';
import type { ParkingStall } from './citizen-parking.ts';
import { nearestRoad, roadSample } from './roads.ts';
import { VEHICLES } from './vehicle-contact.ts';
import { pushOutOfBlocks, shoreAt, type World } from './world.ts';

export const WALK_NAV = {
  pedRadius: 0.42,
  carMargin: 0.24,
  movingSpeedMin: 1.2,
  movingLookaheadSeconds: 1.35,
  movingYieldCorridorMargin: 0.55,
  curbSideOffset: 1.48,
  sidewalkEdgeMargin: 1.75,
  roadSearchRadius: 26,
  shoreBuffer: 4.0,
} as const;

export interface WalkerVehicleObstacle {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly vx: number;
  readonly vz: number;
  readonly halfWidth: number;
  readonly halfLength: number;
}

export interface WalkerCircleObstacle {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export interface WalkerMoveResult {
  readonly x: number;
  readonly z: number;
  readonly moved: boolean;
  readonly yielded: boolean;
}

export function curbSidewalkPoint(stall: ParkingStall): { readonly x: number; readonly z: number } {
  if (stall.kind !== 'curb') return { x: stall.x, z: stall.z };
  const ox = stall.x - stall.roadX;
  const oz = stall.z - stall.roadZ;
  const len = M.hypot(ox, oz);
  if (len < 0.1) return { x: stall.x, z: stall.z };
  const ux = ox / len;
  const uz = oz / len;
  return {
    x: stall.x + ux * WALK_NAV.curbSideOffset,
    z: stall.z + uz * WALK_NAV.curbSideOffset,
  };
}

export function drivewayDoorSidePoint(
  drive: { readonly x: number; readonly z: number; readonly yaw: number },
  doorX: number,
  doorZ: number,
): { readonly x: number; readonly z: number } {
  const lx = M.cos(drive.yaw);
  const lz = -M.sin(drive.yaw);
  const toDoor = (doorX - drive.x) * lx + (doorZ - drive.z) * lz;
  const sign = toDoor >= 0 ? 1 : -1;
  return {
    x: drive.x + lx * sign * 1.45,
    z: drive.z + lz * sign * 1.45,
  };
}

export function nearestSidewalkPoint(
  world: World,
  x: number,
  z: number,
): { readonly x: number; readonly z: number; readonly tx: number; readonly tz: number } {
  const hit = nearestRoad(world.index, x, z, WALK_NAV.roadSearchRadius);
  if (!hit) return { x, z, tx: 1, tz: 0 };
  const sample = roadSample(hit.road, hit.index);
  const sideLat = (x - sample.x) * sample.nx + (z - sample.z) * sample.nz;
  const preferredSign = sideLat >= 0 ? 1 : -1;
  const offset = hit.road.halfWidth + WALK_NAV.sidewalkEdgeMargin;
  const shoreLimit = shoreAt(world.map, sample.x) - WALK_NAV.shoreBuffer;

  for (const sign of [preferredSign, -preferredSign]) {
    let sx = sample.x + sample.nx * offset * sign;
    let sz = sample.z + sample.nz * offset * sign;
    if (sz > shoreLimit) continue;
    const push = pushOutOfBlocks(world, sx, sz, 0.55, 0, 1.8);
    if (push) {
      sx += push.x + push.nx * 0.05;
      sz += push.z + push.nz * 0.05;
    }
    if (!pushOutOfBlocks(world, sx, sz, 0.45, 0, 1.8)) {
      return { x: sx, z: sz, tx: sample.tx, tz: sample.tz };
    }
  }
  const fallbackX = sample.x + sample.nx * offset * preferredSign;
  const fallbackZ = Math.min(shoreLimit, sample.z + sample.nz * offset * preferredSign);
  return { x: fallbackX, z: fallbackZ, tx: sample.tx, tz: sample.tz };
}

function circleVsObbPush(
  px: number,
  pz: number,
  radius: number,
  box: WalkerVehicleObstacle,
): { readonly nx: number; readonly nz: number; readonly pen: number; readonly localX: number; readonly localZ: number } | null {
  const dx = px - box.x;
  const dz = pz - box.z;
  const maxSpan = box.halfLength + box.halfWidth + radius + 0.5;
  if (Math.abs(dx) > maxSpan || Math.abs(dz) > maxSpan) return null;
  const s = M.sin(box.yaw);
  const c = M.cos(box.yaw);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const ex = box.halfWidth;
  const ez = box.halfLength;
  const clampedX = clamp(lx, -ex, ex);
  const clampedZ = clamp(lz, -ez, ez);
  const diffX = lx - clampedX;
  const diffZ = lz - clampedZ;
  const distSq = diffX * diffX + diffZ * diffZ;
  if (distSq >= radius * radius) return null;

  let localNx: number;
  let localNz: number;
  let pen: number;
  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    localNx = diffX / dist;
    localNz = diffZ / dist;
    pen = radius - dist;
  } else {
    const penX = ex - Math.abs(lx);
    const penZ = ez - Math.abs(lz);
    if (penX <= penZ) {
      localNx = lx >= 0 ? 1 : -1;
      localNz = 0;
      pen = penX + radius;
    } else {
      localNx = 0;
      localNz = lz >= 0 ? 1 : -1;
      pen = penZ + radius;
    }
  }

  return {
    nx: localNx * c + localNz * s,
    nz: -localNx * s + localNz * c,
    pen,
    localX: lx,
    localZ: lz,
  };
}

function isInMovingVehiclePath(
  curX: number,
  curZ: number,
  nextX: number,
  nextZ: number,
  box: WalkerVehicleObstacle,
  pedRadius: number,
): boolean {
  const speed = M.hypot(box.vx, box.vz);
  if (speed < WALK_NAV.movingSpeedMin) return false;
  const ux = box.vx / speed;
  const uz = box.vz / speed;
  const rx = -uz;
  const rz = ux;
  const stopReach = box.halfLength + speed * WALK_NAV.movingLookaheadSeconds + 1.5;
  const halfCorridor = box.halfWidth + pedRadius + WALK_NAV.movingYieldCorridorMargin;

  const curDx = curX - box.x;
  const curDz = curZ - box.z;
  const curAlong = curDx * ux + curDz * uz;
  const curSide = Math.abs(curDx * rx + curDz * rz);
  if (curAlong >= -box.halfLength && curAlong <= box.halfLength && curSide <= box.halfWidth + pedRadius) {
    return false;
  }

  const nextDx = nextX - box.x;
  const nextDz = nextZ - box.z;
  const nextAlong = nextDx * ux + nextDz * uz;
  const nextSide = Math.abs(nextDx * rx + nextDz * rz);
  if (nextAlong > box.halfLength * 0.4 && nextAlong < stopReach && nextSide < halfCorridor) {
    return nextSide <= curSide + 0.08;
  }
  return false;
}

export function pushWalkerOutOfVehicles(
  x: number,
  z: number,
  vehicles: readonly WalkerVehicleObstacle[],
  obstacles: readonly WalkerCircleObstacle[],
  pedRadius: number = WALK_NAV.pedRadius,
): { readonly x: number; readonly z: number; readonly pushed: boolean } {
  let px = x;
  let pz = z;
  let pushed = false;
  for (let pass = 0; pass < 2; pass++) {
    let any = false;
    for (const box of vehicles) {
      const hit = circleVsObbPush(px, pz, pedRadius + 0.04, box);
      if (!hit) continue;
      px += hit.nx * (hit.pen + 0.02);
      pz += hit.nz * (hit.pen + 0.02);
      any = true;
      pushed = true;
    }
    for (const ob of obstacles) {
      const minR = ob.radius + pedRadius;
      const dx = px - ob.x;
      const dz = pz - ob.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= minR * minR) continue;
      const d = Math.sqrt(d2);
      const nx = d > 1e-4 ? dx / d : 1;
      const nz = d > 1e-4 ? dz / d : 0;
      px = ob.x + nx * (minR + 0.02);
      pz = ob.z + nz * (minR + 0.02);
      any = true;
      pushed = true;
    }
    if (!any) break;
  }
  return { x: px, z: pz, pushed };
}

export function resolveWalkerVehicleAvoidance(
  x: number,
  z: number,
  nextX: number,
  nextZ: number,
  walkSpeed: number,
  dt: number,
  vehicles: readonly WalkerVehicleObstacle[],
  obstacles: readonly WalkerCircleObstacle[],
  pedRadius: number = WALK_NAV.pedRadius,
): WalkerMoveResult {
  const stepX = nextX - x;
  const stepZ = nextZ - z;
  const stepLen = M.hypot(stepX, stepZ);
  if (stepLen < 1e-5) {
    const out = pushWalkerOutOfVehicles(x, z, vehicles, obstacles, pedRadius);
    return { x: out.x, z: out.z, moved: out.pushed, yielded: false };
  }

  for (const box of vehicles) {
    if (isInMovingVehiclePath(x, z, nextX, nextZ, box, pedRadius)) {
      const safe = pushWalkerOutOfVehicles(x, z, vehicles, obstacles, pedRadius);
      return { x: safe.x, z: safe.z, moved: false, yielded: true };
    }
  }

  let candX = nextX;
  let candZ = nextZ;
  const avoidRadius = pedRadius + WALK_NAV.carMargin;

  for (const box of vehicles) {
    const hit = circleVsObbPush(candX, candZ, avoidRadius, box);
    if (!hit) continue;
    const curDx = candX - x;
    const curDz = candZ - z;
    const into = curDx * hit.nx + curDz * hit.nz;
    const t1x = -hit.nz;
    const t1z = hit.nx;
    const tSign = curDx * t1x + curDz * t1z >= 0 ? 1 : -1;
    const tx = t1x * tSign;
    const tz = t1z * tSign;
    if (into < 0) {
      candX -= hit.nx * into;
      candZ -= hit.nz * into;
      const slide = Math.min(-into, walkSpeed * dt);
      candX += tx * slide;
      candZ += tz * slide;
    }
    candX += hit.nx * hit.pen * 0.65;
    candZ += hit.nz * hit.pen * 0.65;
  }

  for (const ob of obstacles) {
    const minR = ob.radius + avoidRadius;
    const dx = candX - ob.x;
    const dz = candZ - ob.z;
    const d2 = dx * dx + dz * dz;
    if (d2 >= minR * minR) continue;
    const d = Math.sqrt(d2);
    const nx = d > 1e-4 ? dx / d : 1;
    const nz = d > 1e-4 ? dz / d : 0;
    const curDx = candX - x;
    const curDz = candZ - z;
    const into = curDx * nx + curDz * nz;
    const t1x = -nz;
    const t1z = nx;
    const tSign = curDx * t1x + curDz * t1z >= 0 ? 1 : -1;
    const tx = t1x * tSign;
    const tz = t1z * tSign;
    if (into < 0) {
      candX -= nx * into;
      candZ -= nz * into;
      const slide = Math.min(-into, walkSpeed * dt);
      candX += tx * slide;
      candZ += tz * slide;
    }
    candX += nx * (minR - d) * 0.65;
    candZ += nz * (minR - d) * 0.65;
  }

  const final = pushWalkerOutOfVehicles(candX, candZ, vehicles, obstacles, pedRadius);
  const movedDist = M.hypot(final.x - x, final.z - z);
  return { x: final.x, z: final.z, moved: movedDist > 1e-4, yielded: false };
}

export function buildVehicleBoxesFromAgents(
  active: ReadonlyMap<number, { readonly x: number; readonly z: number; readonly yaw: number; readonly vx: number; readonly vz: number; readonly inVehicle: boolean }>,
  out: WalkerVehicleObstacle[],
): void {
  out.length = 0;
  const hw = VEHICLES.sedan.halfWidth;
  const hl = VEHICLES.sedan.halfLength;
  for (const a of active.values()) {
    if (!a.inVehicle) continue;
    out.push({ x: a.x, z: a.z, yaw: a.yaw, vx: a.vx, vz: a.vz, halfWidth: hw, halfLength: hl });
  }
}
