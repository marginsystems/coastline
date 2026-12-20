import { hullReach } from './vehicle-contact.ts';
import { M } from '../dmath.ts';
import { clamp, wrapAngle } from '../math.ts';
import { sampleRoutePose, type RoutePolyline } from './citizens.ts';
import {
  CITIZEN_TRAFFIC,
  isSignalRedAhead,
  type TrafficAgentView,
  type TrafficBlockResult,
  type TrafficObstacle,
  type VehicleSpatialGrid,
} from './citizen-traffic.ts';
import type { Crossing } from './town.ts';

export const CITIZEN_OBS_SIZE = 24;

export const CITIZEN_SENSOR = {
  probeRange: 28,
  adjacentLaneOffset: 3.1,
  adjacentRearMargin: 9.5,
  adjacentAheadMargin: 18.0,
  adjacentSideMargin: 1.55,
  corridorSampleSteps: [4, 9, 15, 22, 28] as readonly number[],
  corridorHalfWidth: 1.95,
  pedCorridorHalfWidth: 1.55,
  pedLookaheadMetres: 15.0,
  pedStopDistance: 2.8,
  emergencyGapMetres: 1.85,
  speedNorm: 16.0,
  lateralNorm: 4.5,
  curvatureScale: 12.0,
  blockedNorm: 10.0,
  remainingNorm: 30.0,
  gridCellMetres: CITIZEN_TRAFFIC.gridCellMetres,
} as const;

export interface PedestrianAgentView {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly vx: number;
  readonly vz: number;
  readonly inVehicle: boolean;
  readonly indoor: boolean;
  readonly walking: boolean;
}

export type PedestrianSpatialGrid = ReadonlyMap<number, readonly PedestrianAgentView[]>;

function cellKey(cx: number, cz: number): number {
  return ((cx + 2048) << 12) | ((cz + 2048) & 0xfff);
}

export function buildPedestrianSpatialGrid(
  active: ReadonlyMap<number, PedestrianAgentView>,
): Map<number, PedestrianAgentView[]> {
  const grid = new Map<number, PedestrianAgentView[]>();
  for (const agent of active.values()) {
    if (agent.inVehicle || agent.indoor) continue;
    const cx = Math.floor(agent.x / CITIZEN_SENSOR.gridCellMetres);
    const cz = Math.floor(agent.z / CITIZEN_SENSOR.gridCellMetres);
    const key = cellKey(cx, cz);
    let bucket = grid.get(key);
    if (!bucket) {
      bucket = [];
      grid.set(key, bucket);
    }
    bucket.push(agent);
  }
  return grid;
}

export interface CitizenObserveAgent extends TrafficAgentView {
  readonly routeS: number;
  readonly routeDirection: 1 | -1;
  readonly bypassOffset: number;
  readonly energy: number;
  readonly stress: number;
  readonly aggression: number;
}

export interface CitizenVehicleObservation {
  readonly features: Float32Array;
  readonly centerGap: number;
  readonly leadSpeed: number;
  readonly leadStopped: boolean;
  readonly leadWrecked: boolean;
  readonly leadAligned: number;
  readonly leadSignedSide: number;
  readonly byPlayerOrDynamic: boolean;
  readonly pedHazardGap: number;
  readonly leftLaneClear: boolean;
  readonly rightLaneClear: boolean;
  readonly redLightStop: boolean;
  readonly emergencyStop: boolean;
}

interface CurvedSample {
  readonly s: number;
  readonly x: number;
  readonly z: number;
  readonly fx: number;
  readonly fz: number;
  readonly rx: number;
  readonly rz: number;
}

function sampleCorridor(
  route: RoutePolyline | undefined,
  agent: CitizenObserveAgent,
): CurvedSample[] {
  const out: CurvedSample[] = [];
  const fx = M.sin(agent.yaw);
  const fz = M.cos(agent.yaw);
  const rx = -fz;
  const rz = fx;
  for (const d of CITIZEN_SENSOR.corridorSampleSteps) {
    if (route) {
      const pose = sampleRoutePose(route, agent.routeS + d * agent.routeDirection, agent.routeDirection);
      const prx = -M.cos(pose.yaw);
      const prz = M.sin(pose.yaw);
      out.push({
        s: d,
        x: pose.x + prx * agent.bypassOffset,
        z: pose.z + prz * agent.bypassOffset,
        fx: pose.tx,
        fz: pose.tz,
        rx: prx,
        rz: prz,
      });
    } else {
      out.push({
        s: d,
        x: agent.x + fx * d,
        z: agent.z + fz * d,
        fx,
        fz,
        rx,
        rz,
      });
    }
  }
  return out;
}

function projectToCorridor(
  px: number,
  pz: number,
  agent: CitizenObserveAgent,
  samples: readonly CurvedSample[],
): { readonly along: number; readonly signedSide: number } {
  const fx = M.sin(agent.yaw);
  const fz = M.cos(agent.yaw);
  const rx = -fz;
  const rz = fx;
  const dx0 = px - agent.x;
  const dz0 = pz - agent.z;
  let bestAlong = dx0 * fx + dz0 * fz;
  let bestSide = dx0 * rx + dz0 * rz;
  let bestDistSq = dx0 * dx0 + dz0 * dz0;

  let prevX = agent.x;
  let prevZ = agent.z;
  let prevS = 0;
  for (let i = 0; i < samples.length; i++) {
    const cur = samples[i];
    if (!cur) continue;
    const sx = cur.x - prevX;
    const sz = cur.z - prevZ;
    const segLenSq = sx * sx + sz * sz;
    if (segLenSq > 1e-4) {
      const t = clamp(((px - prevX) * sx + (pz - prevZ) * sz) / segLenSq, 0, 1);
      const cx = prevX + sx * t;
      const cz = prevZ + sz * t;
      const ddx = px - cx;
      const ddz = pz - cz;
      const d2 = ddx * ddx + ddz * ddz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        const segLen = Math.sqrt(segLenSq);
        bestAlong = prevS + t * segLen;
        const nrx = -sz / segLen;
        const nrz = sx / segLen;
        bestSide = (ddx * nrx + ddz * nrz < 0 ? -1 : 1) * Math.sqrt(d2);
      }
    }
    prevX = cur.x;
    prevZ = cur.z;
    prevS = cur.s;
  }
  return { along: bestAlong, signedSide: bestSide };
}

function sectorIndexFor(signedSide: number, along: number): number {
  if (along < -2) return signedSide < 0 ? 0 : 6;
  if (signedSide < -2.2) return 0;
  if (signedSide < -1.15) return 1;
  if (signedSide < -0.45) return 2;
  if (signedSide <= 0.45) return 3;
  if (signedSide <= 1.15) return 4;
  if (signedSide <= 2.2) return 5;
  return 6;
}

export function observeCitizenVehicle(
  agent: CitizenObserveAgent,
  route: RoutePolyline | undefined,
  obstacles: readonly TrafficObstacle[],
  activeVehicles: ReadonlyMap<number, TrafficAgentView>,
  vehicleGrid: VehicleSpatialGrid | undefined,
  pedGrid: PedestrianSpatialGrid | undefined,
  crossings: readonly Crossing[],
  elapsedSeconds: number,
  outFeatures?: Float32Array,
): CitizenVehicleObservation {
  const features = outFeatures && outFeatures.length >= CITIZEN_OBS_SIZE
    ? outFeatures
    : new Float32Array(CITIZEN_OBS_SIZE);

  const fx = M.sin(agent.yaw);
  const fz = M.cos(agent.yaw);
  const rx = -fz;
  const rz = fx;
  const samples = sampleCorridor(route, agent);

  let latErr = 0;
  let headingErr = 0;
  let kNear = 0;
  let kMid = 0;
  let kFar = 0;
  let remaining: number = CITIZEN_SENSOR.remainingNorm;

  if (route) {
    const p0 = sampleRoutePose(route, agent.routeS, agent.routeDirection);
    const prx = -M.cos(p0.yaw);
    const prz = M.sin(p0.yaw);
    const refX = p0.x + prx * agent.bypassOffset;
    const refZ = p0.z + prz * agent.bypassOffset;
    latErr = (agent.x - refX) * prx + (agent.z - refZ) * prz;
    headingErr = wrapAngle(agent.yaw - p0.yaw);
    const p1 = sampleRoutePose(route, agent.routeS + 7 * agent.routeDirection, agent.routeDirection);
    const p2 = sampleRoutePose(route, agent.routeS + 16 * agent.routeDirection, agent.routeDirection);
    const p3 = sampleRoutePose(route, agent.routeS + 26 * agent.routeDirection, agent.routeDirection);
    kNear = wrapAngle(p1.yaw - p0.yaw) / 7;
    kMid = wrapAngle(p2.yaw - p0.yaw) / 16;
    kFar = wrapAngle(p3.yaw - p1.yaw) / 19;
    remaining = agent.routeDirection === 1 ? route.totalMetres - agent.routeS : agent.routeS;
  }

  const sectorClear = [1, 1, 1, 1, 1, 1, 1];
  let centerGap: number = CITIZEN_SENSOR.probeRange;
  let leadSpeed: number = CITIZEN_SENSOR.speedNorm;
  let leadStopped = false;
  let leadWrecked = false;
  let leadAligned = 1;
  let leadSignedSide = 0;
  let byPlayerOrDynamic = false;
  let leftLaneClear = true;
  let rightLaneClear = true;
  let pedHazardGap: number = CITIZEN_SENSOR.pedLookaheadMetres;

  const updateSector = (signedSide: number, along: number, gap: number): void => {
    const idx = sectorIndexFor(signedSide, along);
    const norm = clamp(gap / CITIZEN_SENSOR.probeRange, 0, 1);
    const cur = sectorClear[idx] ?? 1;
    if (norm < cur) sectorClear[idx] = norm;
  };

  const checkAdjacentBlock = (signedSide: number, along: number, extraRadius: number): void => {
    if (along < -CITIZEN_SENSOR.adjacentRearMargin || along > CITIZEN_SENSOR.adjacentAheadMargin) return;
    const leftDist = Math.abs(signedSide + CITIZEN_SENSOR.adjacentLaneOffset);
    if (leftDist < CITIZEN_SENSOR.adjacentSideMargin + extraRadius) leftLaneClear = false;
    const rightDist = Math.abs(signedSide - CITIZEN_SENSOR.adjacentLaneOffset);
    if (rightDist < CITIZEN_SENSOR.adjacentSideMargin + extraRadius) rightLaneClear = false;
  };

  for (const ob of obstacles) {
    const dx = ob.x - agent.x;
    const dz = ob.z - agent.z;
    if (dx * dx + dz * dz > (CITIZEN_SENSOR.probeRange + 8) * (CITIZEN_SENSOR.probeRange + 8)) continue;
    const proj = projectToCorridor(ob.x, ob.z, agent, samples);
    const side = Math.abs(proj.signedSide);
    const hull = ob.yaw !== undefined && ob.halfLength !== undefined
      ? { yaw: ob.yaw, halfLength: ob.halfLength, halfWidth: ob.halfWidth ?? ob.radius } : null;
    const width = hull ? hullReach(hull, rx, rz) : ob.radius;
    const length = hull ? hullReach(hull, fx, fz) : ob.radius;
    checkAdjacentBlock(proj.signedSide, proj.along, width);
    if (proj.along < 0.8 || proj.along > CITIZEN_SENSOR.probeRange + length) continue;
    const gap = Math.max(0, proj.along - length - 3.4);
    updateSector(proj.signedSide, proj.along, gap);
    if (side < CITIZEN_TRAFFIC.vehicleHalfWidth + width) {
      if (gap < centerGap) {
        centerGap = gap;
        leadSpeed = Math.abs(ob.speed ?? 0);
        leadStopped = leadSpeed < 0.45;
        leadWrecked = false;
        leadAligned = M.cos((ob.yaw ?? agent.yaw) - agent.yaw);
        leadSignedSide = proj.signedSide;
        byPlayerOrDynamic = true;
      }
    }
  }

  const inspectVehicle = (other: TrafficAgentView): void => {
    if (other.id === agent.id || !other.inVehicle) return;
    const dx = other.x - agent.x;
    const dz = other.z - agent.z;
    if (dx * dx + dz * dz > (CITIZEN_SENSOR.probeRange + 10) * (CITIZEN_SENSOR.probeRange + 10)) return;
    const proj = projectToCorridor(other.x, other.z, agent, samples);
    checkAdjacentBlock(proj.signedSide, proj.along, CITIZEN_TRAFFIC.vehicleHalfWidth);
    if (proj.along < 0.8 || proj.along > CITIZEN_SENSOR.probeRange + 6) return;
    const side = Math.abs(proj.signedSide);
    const aligned = fx * M.sin(other.yaw) + fz * M.cos(other.yaw);
    const gap = Math.max(0, proj.along - 5.0);
    updateSector(proj.signedSide, proj.along, gap);
    const sideLimit = aligned < CITIZEN_TRAFFIC.oncomingDotThreshold
      ? CITIZEN_TRAFFIC.oncomingSideLimit
      : CITIZEN_SENSOR.corridorHalfWidth;
    if (side >= sideLimit) return;
    if (gap < centerGap) {
      centerGap = gap;
      leadSpeed = other.speed;
      leadStopped = other.wrecked || other.speed < 0.35;
      leadWrecked = other.wrecked;
      leadAligned = aligned;
      leadSignedSide = proj.signedSide;
      byPlayerOrDynamic = false;
    }
  };

  if (vehicleGrid) {
    const cx = Math.floor(agent.x / CITIZEN_SENSOR.gridCellMetres);
    const cz = Math.floor(agent.z / CITIZEN_SENSOR.gridCellMetres);
    const span = Math.max(1, Math.ceil((CITIZEN_SENSOR.probeRange + 6) / CITIZEN_SENSOR.gridCellMetres));
    for (let dx = -span; dx <= span; dx++) {
      for (let dz = -span; dz <= span; dz++) {
        const bucket = vehicleGrid.get(cellKey(cx + dx, cz + dz));
        if (!bucket) continue;
        for (const other of bucket) inspectVehicle(other);
      }
    }
  } else {
    for (const other of activeVehicles.values()) inspectVehicle(other);
  }

  if (pedGrid) {
    const cx = Math.floor(agent.x / CITIZEN_SENSOR.gridCellMetres);
    const cz = Math.floor(agent.z / CITIZEN_SENSOR.gridCellMetres);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const bucket = pedGrid.get(cellKey(cx + dx, cz + dz));
        if (!bucket) continue;
        for (const ped of bucket) {
          if (ped.id === agent.id || ped.inVehicle || ped.indoor) continue;
          const pdx = ped.x - agent.x;
          const pdz = ped.z - agent.z;
          if (pdx * pdx + pdz * pdz > CITIZEN_SENSOR.pedLookaheadMetres * CITIZEN_SENSOR.pedLookaheadMetres) continue;
          const proj = projectToCorridor(ped.x, ped.z, agent, samples);
          checkAdjacentBlock(proj.signedSide, proj.along, 0.55);
          if (proj.along < 1.2 || proj.along > CITIZEN_SENSOR.pedLookaheadMetres) continue;
          const futureSide = proj.signedSide + (ped.vx * rx + ped.vz * rz) * 0.65;
          const minSide = Math.min(Math.abs(proj.signedSide), Math.abs(futureSide));
          if (minSide < CITIZEN_SENSOR.pedCorridorHalfWidth) {
            const pGap = Math.max(0, proj.along - CITIZEN_SENSOR.pedStopDistance);
            if (pGap < pedHazardGap) pedHazardGap = pGap;
            updateSector(proj.signedSide, proj.along, pGap);
          }
        }
      }
    }
  }

  const redLightStop = isSignalRedAhead(agent, crossings, elapsedSeconds);
  const closingSpeed = Math.max(0, agent.speed - (leadAligned > 0.35 ? leadSpeed : 0));
  const ttcUrgency = centerGap < CITIZEN_SENSOR.probeRange
    ? clamp(closingSpeed / Math.max(1.0, centerGap * 1.6), 0, 1)
    : 0;
  const pedUrgency = pedHazardGap < CITIZEN_SENSOR.pedLookaheadMetres
    ? clamp(1 - pedHazardGap / CITIZEN_SENSOR.pedLookaheadMetres, 0, 1)
    : 0;
  const emergencyStop =
    (centerGap < CITIZEN_SENSOR.emergencyGapMetres && (leadStopped || leadAligned < 0.3 || byPlayerOrDynamic))
    || pedHazardGap < 1.6;

  features[0] = clamp(agent.speed / CITIZEN_SENSOR.speedNorm, -1, 1);
  features[1] = clamp(latErr / CITIZEN_SENSOR.lateralNorm, -1, 1);
  features[2] = clamp(headingErr / (M.PI * 0.5), -1, 1);
  features[3] = clamp(kNear * CITIZEN_SENSOR.curvatureScale, -1, 1);
  features[4] = clamp(kMid * CITIZEN_SENSOR.curvatureScale, -1, 1);
  features[5] = clamp(kFar * CITIZEN_SENSOR.curvatureScale, -1, 1);
  for (let i = 0; i < 7; i++) features[6 + i] = sectorClear[i] ?? 1;
  features[13] = ttcUrgency;
  features[14] = clamp(leadSpeed / CITIZEN_SENSOR.speedNorm, 0, 1);
  features[15] = pedUrgency;
  features[16] = redLightStop ? 1 : 0;
  features[17] = leftLaneClear ? 1 : 0;
  features[18] = rightLaneClear ? 1 : 0;
  features[19] = clamp(agent.blockedSeconds / CITIZEN_SENSOR.blockedNorm, 0, 1);
  features[20] = clamp(remaining / CITIZEN_SENSOR.remainingNorm, 0, 1);
  features[21] = clamp(agent.energy / 100, 0, 1);
  features[22] = clamp(agent.stress / 100, 0, 1);
  features[23] = clamp(agent.aggression / 100, 0, 1);

  return {
    features,
    centerGap,
    leadSpeed,
    leadStopped,
    leadWrecked,
    leadAligned,
    leadSignedSide,
    byPlayerOrDynamic,
    pedHazardGap,
    leftLaneClear,
    rightLaneClear,
    redLightStop,
    emergencyStop,
  };
}

export interface CurvedTrafficDecision extends TrafficBlockResult {
  readonly emergencyStop: boolean;
}

export function evaluateCurvedTraffic(
  agent: CitizenObserveAgent,
  obs: CitizenVehicleObservation,
  desiredSpeed: number,
  followGap: number,
  vehicleBrake: number,
): CurvedTrafficDecision {
  const stopDecel = vehicleBrake * 0.68;
  let speedLimit = desiredSpeed;
  let blocked = false;
  let wantBypass = 0;

  if (obs.pedHazardGap < CITIZEN_SENSOR.pedLookaheadMetres) {
    const pedStopV = obs.pedHazardGap <= 0.35 ? 0 : Math.sqrt(2 * stopDecel * obs.pedHazardGap);
    if (pedStopV < speedLimit) speedLimit = pedStopV;
    if (obs.pedHazardGap < 3.2) blocked = true;
  }

  let bypassing = false;
  if (obs.centerGap < followGap + 12) {
    const canBypassLeft = obs.leftLaneClear;
    const canBypassRight = obs.rightLaneClear;
    const chooseSafeBypass = (): number => {
      if (obs.leadSignedSide >= 0) {
        if (canBypassLeft) return -CITIZEN_TRAFFIC.bypassShiftMetres;
        if (canBypassRight) return CITIZEN_TRAFFIC.bypassShiftMetres;
      } else {
        if (canBypassRight) return CITIZEN_TRAFFIC.bypassShiftMetres;
        if (canBypassLeft) return -CITIZEN_TRAFFIC.bypassShiftMetres;
      }
      return 0;
    };

    const wantsWreckBypass =
      !obs.byPlayerOrDynamic && obs.leadWrecked && agent.blockedSeconds >= CITIZEN_TRAFFIC.wreckBypassAfterSeconds;
    const wantsStalledBypass =
      !obs.byPlayerOrDynamic && obs.leadStopped && agent.blockedSeconds >= CITIZEN_TRAFFIC.stalledBypassAfterSeconds;

    if ((wantsWreckBypass || wantsStalledBypass) && !obs.redLightStop) {
      const safeDir = chooseSafeBypass();
      if (safeDir !== 0) {
        wantBypass = safeDir;
        speedLimit = Math.min(speedLimit, desiredSpeed * (wantsWreckBypass ? 0.62 : 0.55));
        bypassing = true;
      }
    }

    if (!bypassing) {
      const brakeV = obs.centerGap <= 0.2 ? 0 : Math.sqrt(2 * stopDecel * obs.centerGap);
      const pace = !obs.byPlayerOrDynamic && obs.leadAligned > 0.45 && obs.leadSpeed > 0.4
        ? Math.min(desiredSpeed, Math.max(0, obs.leadSpeed + (obs.centerGap - Math.max(2, followGap - 4)) * 0.65))
        : brakeV;
      if (pace < speedLimit) speedLimit = pace;
      if (obs.byPlayerOrDynamic && obs.centerGap < followGap + 1.5) blocked = true;
      else if (obs.centerGap < 2.8 && pace < desiredSpeed * 0.45) blocked = true;
    }
  }

  if (obs.redLightStop) {
    speedLimit = 0;
    wantBypass = 0;
  }

  return {
    blocked,
    byPlayerOrDynamic: obs.byPlayerOrDynamic,
    speedLimit,
    wantBypass,
    emergencyStop: obs.emergencyStop,
  };
}
