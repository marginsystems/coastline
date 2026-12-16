import { M } from '../dmath.ts';
import {
  COMMERCIAL_INTERIOR,
  rectFromFace,
  rectsOverlap,
  solidFromFace,
  subtractRect,
  type Rect2D,
} from './commercial-layout.ts';
import type { DoorInput } from './doors.ts';
import type { InteriorGlassInput } from './interior-glass.ts';
import { makeSlopedRamp, type SlopedRamp } from './roof-geometry.ts';
import { faceToWorld, type ShopFace } from './shopfronts.ts';
import type { BuildingSolid } from './storefront.ts';
import { TOWER_GEOMETRY } from './tower-tiers.ts';
import type { Block } from './world.ts';

export const OFFICE_FLOOR_SPEC = {
  floorHeight: 3.4,
  slab: 0.22,
  wall: 0.18,
  capMargin: 0.15,
  maxUpperFloors: 3,
  doorWidth: 1.08,
  doorHeight: 2.22,
  foyerVMin: -14.2,
  stairVFront: -8.4,
  stairVBack: -13.4,
  stairLaneOffset: 0.85,
  stairWidth: 1.44,
  shaftHalfU: 1.72,
  corridorHalfU: 3.6,
  suiteHalfU: 9.6,
  suiteVMax: -0.35,
  suiteVMin: -19.8,
  railHeight: 1.0,
  windowSill: 0.85,
  windowHeadDrop: 0.52,
  windowMinWidth: 1.1,
  partitionClear: 0.28,
} as const;

export interface OfficeWindowBay {
  readonly u0: number;
  readonly u1: number;
  readonly sillY: number;
  readonly headY: number;
}

export interface OfficeWindowGrid {
  readonly bays: number;
  readonly bay: number;
  readonly bayCentre: (col: number) => number;
}

export type OfficeRoomKind = 'conf' | 'exec0' | 'exec1' | 'mgr' | 'break' | 'server';

export interface OfficeRoomPlan {
  readonly kind: OfficeRoomKind;
  readonly label: string;
  readonly u0: number;
  readonly u1: number;
  readonly v0: number;
  readonly v1: number;
  readonly doorTag: string;
  readonly doorU: number;
  readonly doorV: number;
  readonly doorYaw: number;
  readonly doorStyle: 'glass' | 'wood' | 'metal';
}

export interface OfficeStairFlight {
  readonly fromFloor: number;
  readonly toFloor: number;
  readonly laneU: number;
  readonly startV: number;
  readonly endV: number;
  readonly baseY: number;
  readonly topY: number;
  readonly ramp: SlopedRamp;
}

export interface OfficeFloorPlan {
  readonly floorNumber: number;
  readonly floorY: number;
  readonly ceilY: number;
  readonly suiteU0: number;
  readonly suiteU1: number;
  readonly suiteVMin: number;
  readonly suiteVMax: number;
  readonly stairCenterU: number;
  readonly rooms: readonly OfficeRoomPlan[];
  readonly windowBays: readonly OfficeWindowBay[];
}

export interface OfficeBuildingFloors {
  readonly block: Block;
  readonly blockIndex: number;
  readonly face: Pick<ShopFace, 'x' | 'z' | 'yaw'>;
  readonly lobbyUMin: number;
  readonly lobbyUMax: number;
  readonly foyerUMin: number;
  readonly foyerUMax: number;
  readonly foyerVMin: number;
  readonly foyerVMax: number;
  readonly archU0: number;
  readonly archU1: number;
  readonly stairCenterU: number;
  readonly ceilY: number;
  readonly topCarvedY: number;
  readonly floors: readonly OfficeFloorPlan[];
  readonly flights: readonly OfficeStairFlight[];
}

export interface OfficeFloorBuildResult {
  readonly building: OfficeBuildingFloors;
  readonly foyerRect: Rect2D;
  readonly groundSolids: readonly BuildingSolid[];
  readonly upperShellSolids: readonly BuildingSolid[];
  readonly upperInteriorSolids: readonly BuildingSolid[];
  readonly doors: readonly DoorInput[];
  readonly glassPanes: readonly InteriorGlassInput[];
  readonly ramps: readonly SlopedRamp[];
  readonly lobbyElevU: number;
}

function emitPartitionAlongU(
  out: BuildingSolid[],
  face: Pick<ShopFace, 'x' | 'z' | 'yaw'>,
  uWall: number,
  v0: number,
  v1: number,
  minY: number,
  maxY: number,
  doorV: number,
  doorHalf: number,
  doorTop: number,
): void {
  const halfT = OFFICE_FLOOR_SPEC.wall * 0.5;
  const lo = Math.max(v0, doorV - doorHalf);
  const hi = Math.min(v1, doorV + doorHalf);
  if (lo > v0 + 0.04) out.push(solidFromFace(face, uWall - halfT, uWall + halfT, v0, lo, minY, maxY));
  if (v1 > hi + 0.04) out.push(solidFromFace(face, uWall - halfT, uWall + halfT, hi, v1, minY, maxY));
  if (hi > lo + 0.04 && maxY > doorTop + 0.04) {
    out.push(solidFromFace(face, uWall - halfT, uWall + halfT, lo, hi, doorTop, maxY));
  }
}

function computeWindowBays(
  suiteU0: number,
  suiteU1: number,
  westWallU: number,
  eastWallU: number,
  floorY: number,
  floorCeilY: number,
  clearTop: number,
  grid?: OfficeWindowGrid,
): OfficeWindowBay[] {
  const sp = OFFICE_FLOOR_SPEC;
  const sillY = floorY + sp.windowSill;
  const headY = Math.min(clearTop - 0.12, floorCeilY - sp.windowHeadDrop);
  if (headY <= sillY + 0.4) return [];

  const spans: readonly (readonly [number, number])[] = [
    [suiteU0 + 0.45, westWallU - sp.partitionClear],
    [westWallU + sp.partitionClear, eastWallU - sp.partitionClear],
    [eastWallU + sp.partitionClear, suiteU1 - 0.45],
  ];

  const bays: OfficeWindowBay[] = [];
  const pushBay = (lo: number, hi: number): void => {
    for (const [sLo, sHi] of spans) {
      const a = Math.max(lo, sLo);
      const b = Math.min(hi, sHi);
      if (b - a >= sp.windowMinWidth) {
        bays.push({ u0: a, u1: b, sillY, headY });
      }
    }
  };

  if (grid && grid.bays > 0) {
    const halfW = Math.min(grid.bay * 0.36, 1.35);
    for (let col = 0; col < grid.bays; col++) {
      const u = grid.bayCentre(col);
      pushBay(u - halfW, u + halfW);
    }
  } else {
    for (const [sLo, sHi] of spans) {
      const w = sHi - sLo;
      if (w < sp.windowMinWidth) continue;
      const count = Math.max(1, Math.floor(w / 3.0));
      const step = w / count;
      for (let k = 0; k < count; k++) {
        const c = sLo + (k + 0.5) * step;
        const hw = Math.min(step * 0.38, 1.25);
        bays.push({ u0: c - hw, u1: c + hw, sillY, headY });
      }
    }
  }

  bays.sort((a, b) => a.u0 - b.u0);
  return bays;
}

export function planOfficeBuildingFloors(
  block: Block,
  blockIndex: number,
  face: Pick<ShopFace, 'x' | 'z' | 'yaw'> & { readonly span: number; readonly depth: number },
  lobbyUMin: number,
  lobbyUMax: number,
  lobbyDepth: number,
  ceilY: number,
  occupiedGround: readonly Rect2D[],
  isConstructionSite: boolean,
  frontGrid?: OfficeWindowGrid,
): OfficeFloorBuildResult | null {
  if (isConstructionSite) return null;
  const sp = OFFICE_FLOOR_SPEC;
  const maxCarveY = Math.min(block.height, TOWER_GEOMETRY.podium) - sp.capMargin;
  const floorCount = Math.min(sp.maxUpperFloors, Math.floor((maxCarveY - ceilY + 1e-4) / sp.floorHeight));
  if (floorCount < 1) return null;

  const span = face.span;
  const blockDepth = face.depth;
  if (span < 16 || blockDepth < 22) return null;

  const stairCenterU = (lobbyUMin + lobbyUMax) * 0.5;
  const foyerUMin = Math.max(-span * 0.5 + 6.5, stairCenterU - 2.6);
  const foyerUMax = Math.min(span * 0.5 - 6.5, stairCenterU + 2.6);
  if (foyerUMax - foyerUMin < 4.0) return null;

  const foyerVMax = -lobbyDepth;
  const foyerVMin = sp.foyerVMin;
  if (-foyerVMin > blockDepth - 6.4) return null;

  const foyerRect = rectFromFace(face, foyerUMin, foyerUMax, foyerVMin, foyerVMax);
  if (occupiedGround.some((occ) => rectsOverlap(foyerRect, occ, 0.16))) return null;

  const lobbyElevU = lobbyUMin + 0.92;
  const archU0 = Math.max(lobbyUMin + 1.78, foyerUMin + 0.08);
  const archU1 = Math.min(lobbyUMax - 0.1, foyerUMax - 0.08);
  if (archU1 - archU0 < 1.25) return null;

  const suiteHalf = Math.min(sp.suiteHalfU, span * 0.5 - 0.9);
  const suiteU0 = Math.max(-span * 0.5 + 0.6, stairCenterU - suiteHalf);
  const suiteU1 = Math.min(span * 0.5 - 0.6, stairCenterU + suiteHalf);
  const suiteVMax = sp.suiteVMax;
  const suiteVMin = Math.max(-blockDepth + 0.8, sp.suiteVMin);
  if (suiteU1 - suiteU0 < 12.5 || suiteVMax - suiteVMin < 14.5) return null;

  const westWallU = Math.max(suiteU0 + 2.8, stairCenterU - sp.corridorHalfU);
  const eastWallU = Math.min(suiteU1 - 2.8, stairCenterU + sp.corridorHalfU);
  const shaftU0 = stairCenterU - sp.shaftHalfU;
  const shaftU1 = stairCenterU + sp.shaftHalfU;

  const groundSolids: BuildingSolid[] = [];
  if (archU0 > foyerUMin + 0.05) {
    groundSolids.push(solidFromFace(face, foyerUMin, archU0, foyerVMax - 0.22, foyerVMax, 0, ceilY));
  }
  if (foyerUMax > archU1 + 0.05) {
    groundSolids.push(solidFromFace(face, archU1, foyerUMax, foyerVMax - 0.22, foyerVMax, 0, ceilY));
  }

  const upperShellSolids: BuildingSolid[] = [];
  const upperInteriorSolids: BuildingSolid[] = [];
  const doors: DoorInput[] = [];
  const glassPanes: InteriorGlassInput[] = [];
  const ramps: SlopedRamp[] = [];
  const floors: OfficeFloorPlan[] = [];
  const flights: OfficeStairFlight[] = [];

  const blockRect: Rect2D = { minX: block.minX, maxX: block.maxX, minZ: block.minZ, maxZ: block.maxZ };
  const suiteRect = rectFromFace(face, suiteU0, suiteU1, suiteVMin, suiteVMax);
  const fullFrontSuiteRect = rectFromFace(face, suiteU0, suiteU1, suiteVMin, 0);
  const shaftRect = rectFromFace(face, shaftU0, shaftU1, sp.stairVBack, sp.stairVFront);
  const surroundRects = subtractRect([blockRect], fullFrontSuiteRect);
  const slabWithHoleRects = subtractRect([suiteRect], shaftRect);

  const stairLen = sp.stairVFront - sp.stairVBack;
  const stairMidV = (sp.stairVFront + sp.stairVBack) * 0.5;
  const floor1Y = COMMERCIAL_INTERIOR.floorY;

  for (let i = 0; i < floorCount; i++) {
    const floorNumber = i + 2;
    const floorY = ceilY + i * sp.floorHeight;
    const floorCeilY = floorY + sp.floorHeight;
    const clearTop = floorCeilY - sp.slab;

    for (const r of surroundRects) {
      upperShellSolids.push({ ...r, minY: floorY, maxY: floorCeilY });
    }
    const windowBays = computeWindowBays(suiteU0, suiteU1, westWallU, eastWallU, floorY, floorCeilY, clearTop, frontGrid);
    let frontCursor = suiteU0;
    for (const bay of windowBays) {
      if (bay.u0 > frontCursor + 0.04) {
        upperShellSolids.push(solidFromFace(face, frontCursor, bay.u0, suiteVMax, 0, floorY, floorCeilY));
      }
      if (bay.sillY > floorY + 0.04) {
        upperShellSolids.push(solidFromFace(face, bay.u0, bay.u1, suiteVMax, 0, floorY, bay.sillY));
      }
      if (floorCeilY > bay.headY + 0.04) {
        upperShellSolids.push(solidFromFace(face, bay.u0, bay.u1, suiteVMax, 0, bay.headY, floorCeilY));
      }
      const winCenter = faceToWorld(face, (bay.u0 + bay.u1) * 0.5, -0.14);
      glassPanes.push({
        x: winCenter.x,
        y: bay.sillY,
        z: winCenter.z,
        yaw: face.yaw,
        width: bay.u1 - bay.u0,
        height: bay.headY - bay.sillY,
        thickness: 0.08,
        blockIndex,
        floorNumber,
        kind: 'office-window',
      });
      frontCursor = bay.u1;
    }
    if (suiteU1 > frontCursor + 0.04) {
      upperShellSolids.push(solidFromFace(face, frontCursor, suiteU1, suiteVMax, 0, floorY, floorCeilY));
    }
    for (const r of slabWithHoleRects) {
      upperInteriorSolids.push({ ...r, minY: floorY - sp.slab, maxY: floorY });
    }

    const fromY = i === 0 ? floor1Y : floorY - sp.floorHeight;
    const goBack = i % 2 === 0;
    const laneU = stairCenterU + (goBack ? sp.stairLaneOffset : -sp.stairLaneOffset);
    const startV = goBack ? sp.stairVFront : sp.stairVBack;
    const endV = goBack ? sp.stairVBack : sp.stairVFront;
    const rampYaw = goBack ? face.yaw + M.PI : face.yaw;
    const mid = faceToWorld(face, laneU, stairMidV);
    const ramp = makeSlopedRamp(mid.x, mid.z, rampYaw, sp.stairWidth, stairLen, fromY, floorY - fromY);
    ramps.push(ramp);
    flights.push({
      fromFloor: floorNumber - 1,
      toFloor: floorNumber,
      laneU,
      startV,
      endV,
      baseY: fromY,
      topY: floorY,
      ramp,
    });

    const railT = 0.08;
    upperInteriorSolids.push(
      solidFromFace(face, shaftU0 - railT, shaftU0, sp.stairVBack, sp.stairVFront, floorY, floorY + sp.railHeight),
      solidFromFace(face, shaftU1, shaftU1 + railT, sp.stairVBack, sp.stairVFront, floorY, floorY + sp.railHeight),
    );
    const hasNext = i + 1 < floorCount;
    const nextGoBack = (i + 1) % 2 === 0;
    if (!goBack) {
      if (!hasNext || !nextGoBack) {
        upperInteriorSolids.push(solidFromFace(face, stairCenterU + 0.05, shaftU1, sp.stairVFront, sp.stairVFront + railT, floorY, floorY + sp.railHeight));
      }
      upperInteriorSolids.push(solidFromFace(face, shaftU0, shaftU1, sp.stairVBack - railT, sp.stairVBack, floorY, floorY + sp.railHeight));
    } else {
      if (!hasNext || nextGoBack) {
        upperInteriorSolids.push(solidFromFace(face, shaftU0, stairCenterU - 0.05, sp.stairVBack - railT, sp.stairVBack, floorY, floorY + sp.railHeight));
      }
      upperInteriorSolids.push(solidFromFace(face, shaftU0, shaftU1, sp.stairVFront, sp.stairVFront + railT, floorY, floorY + sp.railHeight));
    }

    const halfT = sp.wall * 0.5;
    const doorHalf = sp.doorWidth * 0.5;
    const doorTop = floorY + sp.doorHeight;

    const confV = -15.8;
    const confDoorU = stairCenterU;
    const confDoorLo = Math.max(westWallU, confDoorU - doorHalf);
    const confDoorHi = Math.min(eastWallU, confDoorU + doorHalf);
    if (confDoorHi > confDoorLo + 0.04 && clearTop > doorTop + 0.04) {
      upperInteriorSolids.push(solidFromFace(face, confDoorLo, confDoorHi, confV - halfT, confV + halfT, doorTop, clearTop));
    }
    for (const [segLo, segHi] of [[westWallU + 0.08, confDoorLo - 0.04], [confDoorHi + 0.04, eastWallU - 0.08]] as const) {
      if (segHi - segLo > 0.2) {
        const pt = faceToWorld(face, (segLo + segHi) * 0.5, confV);
        glassPanes.push({
          x: pt.x,
          y: floorY,
          z: pt.z,
          yaw: face.yaw,
          width: segHi - segLo,
          height: clearTop - floorY,
          thickness: 0.08,
          blockIndex,
          floorNumber,
        });
      }
    }

    const westSplit1 = -8.0;
    const westSplit2 = -13.2;
    upperInteriorSolids.push(
      solidFromFace(face, suiteU0, westWallU, westSplit1 - halfT, westSplit1 + halfT, floorY, clearTop),
      solidFromFace(face, suiteU0, westWallU, westSplit2 - halfT, westSplit2 + halfT, floorY, clearTop),
    );
    const exec0DoorV = -5.1;
    const mgrDoorV = -10.6;
    const breakDoorV = -14.5;
    emitPartitionAlongU(upperInteriorSolids, face, westWallU, westSplit1, suiteVMax, floorY, clearTop, exec0DoorV, doorHalf, doorTop);
    emitPartitionAlongU(upperInteriorSolids, face, westWallU, westSplit2, westSplit1, floorY, clearTop, mgrDoorV, doorHalf, doorTop);
    emitPartitionAlongU(upperInteriorSolids, face, westWallU, suiteVMin, westSplit2, floorY, clearTop, breakDoorV, doorHalf, doorTop);

    const eastSplit = -11.4;
    upperInteriorSolids.push(solidFromFace(face, eastWallU, suiteU1, eastSplit - halfT, eastSplit + halfT, floorY, clearTop));
    const exec1DoorV = -6.4;
    const serverDoorV = -14.1;
    emitPartitionAlongU(upperInteriorSolids, face, eastWallU, eastSplit, suiteVMax, floorY, clearTop, exec1DoorV, doorHalf, doorTop);
    emitPartitionAlongU(upperInteriorSolids, face, eastWallU, suiteVMin, eastSplit, floorY, clearTop, serverDoorV, doorHalf, doorTop);

    const confMidU = (westWallU + eastWallU) * 0.5;
    const confMidV = (suiteVMin + confV) * 0.5;
    upperInteriorSolids.push(
      solidFromFace(face, confMidU - 1.9, confMidU + 1.9, confMidV - 0.65, confMidV + 0.65, floorY, floorY + 0.78),
      solidFromFace(face, suiteU0 + 0.7, suiteU0 + 2.4, -4.4, -3.5, floorY, floorY + 0.78),
      solidFromFace(face, suiteU0 + 0.7, suiteU0 + 2.3, -10.9, -10.0, floorY, floorY + 0.78),
      solidFromFace(face, suiteU0 + 0.25, suiteU0 + 1.05, suiteVMin + 0.4, westSplit2 - 0.5, floorY, floorY + 0.94),
      solidFromFace(face, suiteU1 - 2.4, suiteU1 - 0.7, -5.6, -4.6, floorY, floorY + 0.78),
      solidFromFace(face, suiteU1 - 1.35, suiteU1 - 0.35, suiteVMin + 0.8, eastSplit - 0.9, floorY, floorY + 2.15),
    );

    const roomDefs: readonly {
      readonly kind: OfficeRoomKind;
      readonly label: string;
      readonly u0: number;
      readonly u1: number;
      readonly v0: number;
      readonly v1: number;
      readonly doorU: number;
      readonly doorV: number;
      readonly doorYaw: number;
      readonly doorStyle: 'glass' | 'wood' | 'metal';
    }[] = [
      { kind: 'conf', label: `${floorNumber}F Conference Room`, u0: westWallU, u1: eastWallU, v0: suiteVMin, v1: confV, doorU: confDoorU, doorV: confV, doorYaw: face.yaw, doorStyle: 'glass' },
      { kind: 'exec0', label: `${floorNumber}F Executive Office W`, u0: suiteU0, u1: westWallU, v0: westSplit1, v1: suiteVMax, doorU: westWallU, doorV: exec0DoorV, doorYaw: face.yaw + M.PI * 0.5, doorStyle: 'wood' },
      { kind: 'mgr', label: `${floorNumber}F Director Office`, u0: suiteU0, u1: westWallU, v0: westSplit2, v1: westSplit1, doorU: westWallU, doorV: mgrDoorV, doorYaw: face.yaw + M.PI * 0.5, doorStyle: 'wood' },
      { kind: 'break', label: `${floorNumber}F Break Room`, u0: suiteU0, u1: westWallU, v0: suiteVMin, v1: westSplit2, doorU: westWallU, doorV: breakDoorV, doorYaw: face.yaw + M.PI * 0.5, doorStyle: 'wood' },
      { kind: 'exec1', label: `${floorNumber}F Executive Suite E`, u0: eastWallU, u1: suiteU1, v0: eastSplit, v1: suiteVMax, doorU: eastWallU, doorV: exec1DoorV, doorYaw: face.yaw - M.PI * 0.5, doorStyle: 'wood' },
      { kind: 'server', label: `${floorNumber}F Server Room`, u0: eastWallU, u1: suiteU1, v0: suiteVMin, v1: eastSplit, doorU: eastWallU, doorV: serverDoorV, doorYaw: face.yaw - M.PI * 0.5, doorStyle: 'metal' },
    ];

    const floorRooms: OfficeRoomPlan[] = [];
    for (const r of roomDefs) {
      const doorTag = `office-door:${blockIndex}:${floorNumber}:${r.kind}`;
      const dp = faceToWorld(face, r.doorU, r.doorV);
      doors.push({
        tag: doorTag,
        kind: 'hinged',
        label: r.label,
        x: dp.x,
        y: floorY,
        z: dp.z,
        yaw: r.doorYaw,
        width: sp.doorWidth,
        height: sp.doorHeight,
        thickness: 0.07,
        hingeSide: -1,
        swingDir: -1,
        openSeconds: 0.36,
        interactRadius: 2.5,
        visual: 'external',
        style: r.doorStyle,
      });
      floorRooms.push({
        kind: r.kind,
        label: r.label,
        u0: r.u0,
        u1: r.u1,
        v0: r.v0,
        v1: r.v1,
        doorTag,
        doorU: r.doorU,
        doorV: r.doorV,
        doorYaw: r.doorYaw,
        doorStyle: r.doorStyle,
      });
    }

    floors.push({
      floorNumber,
      floorY,
      ceilY: floorCeilY,
      suiteU0,
      suiteU1,
      suiteVMin,
      suiteVMax,
      stairCenterU,
      rooms: floorRooms,
      windowBays,
    });
  }

  const topCarvedY = ceilY + floorCount * sp.floorHeight;
  upperShellSolids.push({ minX: block.minX, maxX: block.maxX, minZ: block.minZ, maxZ: block.maxZ, minY: topCarvedY - sp.slab, maxY: topCarvedY });
  if (block.height > topCarvedY + 1e-4) {
    upperShellSolids.push({ minX: block.minX, maxX: block.maxX, minZ: block.minZ, maxZ: block.maxZ, minY: topCarvedY, maxY: block.height });
  }

  return {
    building: {
      block,
      blockIndex,
      face: { x: face.x, z: face.z, yaw: face.yaw },
      lobbyUMin,
      lobbyUMax,
      foyerUMin,
      foyerUMax,
      foyerVMin,
      foyerVMax,
      archU0,
      archU1,
      stairCenterU,
      ceilY,
      topCarvedY,
      floors,
      flights,
    },
    foyerRect,
    groundSolids,
    upperShellSolids,
    upperInteriorSolids,
    doors,
    glassPanes,
    ramps,
    lobbyElevU,
  };
}
