import * as THREE from 'three';
import { COMMERCIAL_INTERIOR } from '../../../sim/world/commercial-layout.ts';
import { doorAngle, type DoorDef } from '../../../sim/world/doors.ts';
import {
  OFFICE_FLOOR_SPEC,
  type OfficeBuildingFloors,
  type OfficeFloorPlan,
} from '../../../sim/world/office-floors.ts';
import { faceToWorld } from '../../../sim/world/shopfronts.ts';
import type { World } from '../../../sim/world/world.ts';
import { lightsRoom, type InteriorLampAnchor } from './interior-lights.ts';
import { interiorGlass, interiorLamp, interiorSurface } from './interior-materials.ts';

const OFFICE_VIEW = {
  roomReach: 42,
  refreshMetres: 14,
  doorReach: 115,
  maxWarm: 4200,
  maxCool: 5800,
  maxMetal: 4800,
  maxGlass: 1200,
  maxLamps: 1400,
  wallCool: 0xe2e6ea,
  wallWarm: 0xece6dc,
  ceiling: 0xedf0f2,
  baseboard: 0x3b4148,
  marble: 0xe3dfd4,
  carpetBullpen: 0x4d5966,
  carpetConf: 0x434c58,
  floorWalnut: 0x6b4b32,
  floorBreak: 0xd9dfe0,
  floorServer: 0x343a40,
  woodWalnut: 0x523724,
  woodOak: 0xb68d60,
  leather: 0x36393e,
  cubicleFabric: 0x536b78,
  steel: 0x9aa4ac,
  darkMetal: 0x2d3339,
  brass: 0xc8a464,
  whiteboard: 0xf4f6f8,
  screenGlow: 0x8ad4ff,
  serverLedGreen: 0x56f092,
  serverLedAmber: 0xffb84d,
  lampWarm: 0xffe4b8,
  lampCool: 0xedf6ff,
  plantLeaf: 0x3f6e49,
  artTints: [0xc95a42, 0x2c6e8a, 0xdba948, 0x486e5a],
  rugTints: [0x6e544a, 0x4c606d, 0x776856],
} as const;

type Bucket = 'warm' | 'cool' | 'metal' | 'glass' | 'lamps';

interface OfficeBox {
  readonly bucket: Bucket;
  readonly matrix: THREE.Matrix4;
  readonly color: number;
}

interface PlacedOffice {
  readonly cx: number;
  readonly cz: number;
  readonly boxes: readonly OfficeBox[];
}

export interface OfficeFloorViews {
  readonly group: THREE.Group;
  readonly lamps: readonly InteriorLampAnchor[];
  update(x: number, z: number): void;
  dispose(): void;
}

const pos = new THREE.Vector3();
const quat = new THREE.Quaternion();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const scl = new THREE.Vector3();
const mat4 = new THREE.Matrix4();
const up = new THREE.Vector3(0, 1, 0);
const tmpColor = new THREE.Color();

function makeBatch(name: string, geo: THREE.BufferGeometry, mat: THREE.Material, capacity: number): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, capacity));
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.visible = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, capacity) * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
  return mesh;
}

function uploadBatch(mesh: THREE.InstancedMesh, count: number): void {
  mesh.count = count;
  mesh.visible = count > 0;
  if (count <= 0) return;
  mesh.instanceMatrix.clearUpdateRanges();
  mesh.instanceMatrix.addUpdateRange(0, count * 16);
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) {
    mesh.instanceColor.clearUpdateRanges();
    mesh.instanceColor.addUpdateRange(0, count * 3);
    mesh.instanceColor.needsUpdate = true;
  }
}

function composePart(x: number, y: number, z: number, yaw: number, w: number, h: number, d: number, pitch = 0): THREE.Matrix4 {
  pos.set(x, y, z);
  if (pitch === 0) quat.setFromAxisAngle(up, yaw);
  else quat.setFromEuler(euler.set(pitch, yaw, 0));
  scl.set(w, h, d);
  return mat4.compose(pos, quat, scl);
}

function buildOfficeBoxes(office: OfficeBuildingFloors, lampAnchors: InteriorLampAnchor[]): OfficeBox[] {
  const boxes: OfficeBox[] = [];
  const { face } = office;
  const sp = OFFICE_FLOOR_SPEC;
  const wallT = 0.06;

  const put = (
    bucket: Bucket,
    u: number,
    y: number,
    v: number,
    w: number,
    h: number,
    d: number,
    color: number,
    pitch = 0,
    lampFloorY?: number,
  ): void => {
    if (w <= 0.015 || h <= 0.015 || d <= 0.015) return;
    const p = faceToWorld(face, u, v);
    boxes.push({
      bucket,
      matrix: composePart(p.x, y, p.z, face.yaw, w, h, d, pitch).clone(),
      color,
    });
    if (bucket === 'lamps' && lampFloorY !== undefined && lightsRoom(w, d)) {
      lampAnchors.push({ x: p.x, y, z: p.z, floorY: lampFloorY, color, intensity: color === OFFICE_VIEW.lampCool ? 0.95 : 1.05 });
    }
  };

  const fMidU = (office.foyerUMin + office.foyerUMax) * 0.5;
  const fMidV = (office.foyerVMin + office.foyerVMax) * 0.5;
  const fW = office.foyerUMax - office.foyerUMin;
  const fD = office.foyerVMax - office.foyerVMin;
  const f1Y = COMMERCIAL_INTERIOR.floorY;
  const f1H = office.ceilY - f1Y;

  put('cool', fMidU, f1Y + 0.015, fMidV, fW, 0.05, fD, OFFICE_VIEW.marble);
  put('cool', fMidU, f1Y + f1H * 0.5, office.foyerVMin + 0.04, fW, f1H - 0.1, wallT, OFFICE_VIEW.wallWarm);
  put('cool', office.foyerUMin + 0.04, f1Y + f1H * 0.5, fMidV, wallT, f1H - 0.1, fD, OFFICE_VIEW.wallWarm);
  put('cool', office.foyerUMax - 0.04, f1Y + f1H * 0.5, fMidV, wallT, f1H - 0.1, fD, OFFICE_VIEW.wallWarm);
  if (office.archU0 > office.foyerUMin + 0.06) {
    put('cool', (office.foyerUMin + office.archU0) * 0.5, f1Y + f1H * 0.5, office.foyerVMax - 0.23, office.archU0 - office.foyerUMin, f1H - 0.1, wallT, OFFICE_VIEW.wallWarm);
  }
  if (office.foyerUMax > office.archU1 + 0.06) {
    put('cool', (office.archU1 + office.foyerUMax) * 0.5, f1Y + f1H * 0.5, office.foyerVMax - 0.23, office.foyerUMax - office.archU1, f1H - 0.1, wallT, OFFICE_VIEW.wallWarm);
  }
  put('cool', fMidU, f1Y + 0.08, office.foyerVMin + 0.08, fW, 0.14, 0.03, OFFICE_VIEW.baseboard);
  put('lamps', fMidU, office.ceilY - 0.18, office.foyerVMax - 0.5, Math.min(1.6, fW * 0.5), 0.06, 0.28, OFFICE_VIEW.lampWarm, 0, f1Y);

  for (const flight of office.flights) {
    const steps = 14;
    const totalRise = flight.topY - flight.baseY;
    const dv = flight.endV - flight.startV;
    const stepRise = totalRise / steps;
    const stepRun = Math.abs(dv) / steps;
    for (let s = 0; s < steps; s++) {
      const frac = (s + 0.5) / steps;
      const sy = flight.baseY + (s + 1) * stepRise - 0.03;
      const sv = flight.startV + dv * frac;
      put('warm', flight.laneU, sy, sv, sp.stairWidth, 0.06, stepRun + 0.04, OFFICE_VIEW.woodOak);
    }
    const len = Math.hypot(Math.abs(dv), totalRise);
    const goBack = dv < 0;
    const pitch = Math.atan2(totalRise, Math.abs(dv)) * (goBack ? 1 : -1);
    const midV = (flight.startV + flight.endV) * 0.5;
    const midY = (flight.baseY + flight.topY) * 0.5;
    for (const side of [-1, 1]) {
      const su = flight.laneU + side * (sp.stairWidth * 0.5 + 0.03);
      put('metal', su, midY - 0.08, midV, 0.06, 0.22, len, OFFICE_VIEW.darkMetal, pitch);
      put('metal', su, midY + 0.92, midV, 0.05, 0.05, len, OFFICE_VIEW.steel, pitch);
      for (const pf of [0.15, 0.5, 0.85]) {
        const pv = flight.startV + dv * pf;
        const py = flight.baseY + totalRise * pf;
        put('metal', su, py + 0.46, pv, 0.035, 0.92, 0.035, OFFICE_VIEW.steel);
      }
    }
  }

  const emitWallSegmentU = (
    uWall: number,
    v0: number,
    v1: number,
    floorY: number,
    clearTop: number,
    doorV: number,
    doorHalf: number,
    doorTop: number,
  ): void => {
    const h = clearTop - floorY;
    const lo = Math.max(v0, doorV - doorHalf);
    const hi = Math.min(v1, doorV + doorHalf);
    if (lo > v0 + 0.04) {
      put('cool', uWall, floorY + h * 0.5, (v0 + lo) * 0.5, sp.wall, h, lo - v0, OFFICE_VIEW.wallCool);
      put('cool', uWall, floorY + 0.07, (v0 + lo) * 0.5, sp.wall + 0.03, 0.13, lo - v0, OFFICE_VIEW.baseboard);
    }
    if (v1 > hi + 0.04) {
      put('cool', uWall, floorY + h * 0.5, (hi + v1) * 0.5, sp.wall, h, v1 - hi, OFFICE_VIEW.wallCool);
      put('cool', uWall, floorY + 0.07, (hi + v1) * 0.5, sp.wall + 0.03, 0.13, v1 - hi, OFFICE_VIEW.baseboard);
    }
    if (hi > lo + 0.04 && clearTop > doorTop + 0.04) {
      put('cool', uWall, (doorTop + clearTop) * 0.5, (lo + hi) * 0.5, sp.wall, clearTop - doorTop, hi - lo, OFFICE_VIEW.wallCool);
    }
    put('metal', uWall, floorY + (doorTop - floorY) * 0.5, lo - 0.03, sp.wall + 0.04, doorTop - floorY, 0.05, OFFICE_VIEW.darkMetal);
    put('metal', uWall, floorY + (doorTop - floorY) * 0.5, hi + 0.03, sp.wall + 0.04, doorTop - floorY, 0.05, OFFICE_VIEW.darkMetal);
    put('metal', uWall, doorTop + 0.03, (lo + hi) * 0.5, sp.wall + 0.04, 0.06, hi - lo + 0.1, OFFICE_VIEW.darkMetal);
  };

  const emitFloor = (floor: OfficeFloorPlan, index: number): void => {
    const { floorY, ceilY, suiteU0, suiteU1, suiteVMin, suiteVMax, stairCenterU } = floor;
    const clearTop = ceilY - sp.slab;
    const wallH = clearTop - floorY;
    const uMid = (suiteU0 + suiteU1) * 0.5;
    const vMid = (suiteVMin + suiteVMax) * 0.5;
    const sW = suiteU1 - suiteU0;
    const sD = suiteVMax - suiteVMin;
    const shaftU0 = stairCenterU - sp.shaftHalfU;
    const shaftU1 = stairCenterU + sp.shaftHalfU;
    const westWallU = Math.max(suiteU0 + 2.8, stairCenterU - sp.corridorHalfU);
    const eastWallU = Math.min(suiteU1 - 2.8, stairCenterU + sp.corridorHalfU);
    const confV = -15.8;
    const westSplit1 = -8.0;
    const westSplit2 = -13.2;
    const eastSplit = -11.4;
    const doorHalf = sp.doorWidth * 0.5;
    const doorTop = floorY + sp.doorHeight;
    const isTop = index === office.floors.length - 1;

    let frontU = suiteU0;
    for (const bay of floor.windowBays) {
      if (bay.u0 > frontU + 0.04) {
        const pw = bay.u0 - frontU;
        const pm = (frontU + bay.u0) * 0.5;
        put('cool', pm, floorY + wallH * 0.5, suiteVMax - 0.04, pw, wallH, wallT, OFFICE_VIEW.wallCool);
        put('cool', pm, floorY + 0.07, suiteVMax - 0.08, pw, 0.13, 0.03, OFFICE_VIEW.baseboard);
      }
      const bw = bay.u1 - bay.u0;
      const bm = (bay.u0 + bay.u1) * 0.5;
      const sillH = bay.sillY - floorY;
      if (sillH > 0.04) {
        put('cool', bm, floorY + sillH * 0.5, suiteVMax - 0.04, bw, sillH, wallT, OFFICE_VIEW.wallCool);
        put('cool', bm, floorY + 0.07, suiteVMax - 0.08, bw, 0.13, 0.03, OFFICE_VIEW.baseboard);
      }
      const headH = clearTop - bay.headY;
      if (headH > 0.04) {
        put('cool', bm, bay.headY + headH * 0.5, suiteVMax - 0.04, bw, headH, wallT, OFFICE_VIEW.wallCool);
      }
      const winH = bay.headY - bay.sillY;
      const winMidY = (bay.sillY + bay.headY) * 0.5;
      put('metal', bm, bay.sillY + 0.02, -0.2, bw + 0.04, 0.05, 0.28, OFFICE_VIEW.darkMetal);
      put('metal', bm, bay.headY - 0.02, -0.18, bw + 0.04, 0.05, 0.22, OFFICE_VIEW.darkMetal);
      put('metal', bay.u0 + 0.025, winMidY, -0.18, 0.05, winH, 0.18, OFFICE_VIEW.darkMetal);
      put('metal', bay.u1 - 0.025, winMidY, -0.18, 0.05, winH, 0.18, OFFICE_VIEW.darkMetal);
      if (bw > 1.7) {
        put('metal', bm, winMidY, -0.15, 0.038, winH, 0.06, OFFICE_VIEW.steel);
      }
      frontU = bay.u1;
    }
    if (suiteU1 > frontU + 0.04) {
      const pw = suiteU1 - frontU;
      const pm = (frontU + suiteU1) * 0.5;
      put('cool', pm, floorY + wallH * 0.5, suiteVMax - 0.04, pw, wallH, wallT, OFFICE_VIEW.wallCool);
      put('cool', pm, floorY + 0.07, suiteVMax - 0.08, pw, 0.13, 0.03, OFFICE_VIEW.baseboard);
    }
    put('cool', uMid, floorY + wallH * 0.5, suiteVMin + 0.04, sW, wallH, wallT, OFFICE_VIEW.wallCool);
    put('cool', suiteU0 + 0.04, floorY + wallH * 0.5, vMid, wallT, wallH, sD, OFFICE_VIEW.wallCool);
    put('cool', suiteU1 - 0.04, floorY + wallH * 0.5, vMid, wallT, wallH, sD, OFFICE_VIEW.wallCool);
    put('cool', uMid, floorY + 0.07, suiteVMin + 0.08, sW, 0.13, 0.03, OFFICE_VIEW.baseboard);
    put('cool', suiteU0 + 0.08, floorY + 0.07, vMid, 0.03, 0.13, sD, OFFICE_VIEW.baseboard);
    put('cool', suiteU1 - 0.08, floorY + 0.07, vMid, 0.03, 0.13, sD, OFFICE_VIEW.baseboard);

    if (isTop) {
      put('cool', uMid, clearTop - 0.03, vMid, sW, 0.06, sD, OFFICE_VIEW.ceiling);
    } else {
      put('cool', (suiteU0 + shaftU0) * 0.5, clearTop - 0.03, vMid, shaftU0 - suiteU0, 0.06, sD, OFFICE_VIEW.ceiling);
      put('cool', (shaftU1 + suiteU1) * 0.5, clearTop - 0.03, vMid, suiteU1 - shaftU1, 0.06, sD, OFFICE_VIEW.ceiling);
      put('cool', stairCenterU, clearTop - 0.03, (suiteVMin + sp.stairVBack) * 0.5, shaftU1 - shaftU0, 0.06, sp.stairVBack - suiteVMin, OFFICE_VIEW.ceiling);
      put('cool', stairCenterU, clearTop - 0.03, (sp.stairVFront + suiteVMax) * 0.5, shaftU1 - shaftU0, 0.06, suiteVMax - sp.stairVFront, OFFICE_VIEW.ceiling);
    }

    put('cool', (westWallU + eastWallU) * 0.5, floorY + 0.02, (sp.stairVFront + suiteVMax) * 0.5, eastWallU - westWallU, 0.04, suiteVMax - sp.stairVFront, OFFICE_VIEW.carpetBullpen);
    put('cool', (westWallU + eastWallU) * 0.5, floorY + 0.02, (confV + sp.stairVBack) * 0.5, eastWallU - westWallU, 0.04, sp.stairVBack - confV, OFFICE_VIEW.marble);
    put('cool', (westWallU + shaftU0) * 0.5, floorY + 0.02, (sp.stairVBack + sp.stairVFront) * 0.5, shaftU0 - westWallU, 0.04, sp.stairVFront - sp.stairVBack, OFFICE_VIEW.marble);
    put('cool', (shaftU1 + eastWallU) * 0.5, floorY + 0.02, (sp.stairVBack + sp.stairVFront) * 0.5, eastWallU - shaftU1, 0.04, sp.stairVFront - sp.stairVBack, OFFICE_VIEW.marble);

    put('cool', (westWallU + eastWallU) * 0.5, floorY + 0.02, (suiteVMin + confV) * 0.5, eastWallU - westWallU, 0.04, confV - suiteVMin, OFFICE_VIEW.carpetConf);
    put('warm', (suiteU0 + westWallU) * 0.5, floorY + 0.02, (westSplit2 + suiteVMax) * 0.5, westWallU - suiteU0, 0.04, suiteVMax - westSplit2, OFFICE_VIEW.floorWalnut);
    put('cool', (suiteU0 + westWallU) * 0.5, floorY + 0.02, (suiteVMin + westSplit2) * 0.5, westWallU - suiteU0, 0.04, westSplit2 - suiteVMin, OFFICE_VIEW.floorBreak);
    put('warm', (eastWallU + suiteU1) * 0.5, floorY + 0.02, (eastSplit + suiteVMax) * 0.5, suiteU1 - eastWallU, 0.04, suiteVMax - eastSplit, OFFICE_VIEW.floorWalnut);
    put('cool', (eastWallU + suiteU1) * 0.5, floorY + 0.02, (suiteVMin + eastSplit) * 0.5, suiteU1 - eastWallU, 0.04, eastSplit - suiteVMin, OFFICE_VIEW.floorServer);

    const goBack = index % 2 === 0;
    const hasNext = index + 1 < office.floors.length;
    const nextGoBack = (index + 1) % 2 === 0;
    const railMidY = floorY + sp.railHeight * 0.5;
    for (const sideU of [shaftU0 - 0.04, shaftU1 + 0.04]) {
      put('glass', sideU, railMidY, (sp.stairVBack + sp.stairVFront) * 0.5, 0.03, sp.railHeight - 0.08, sp.stairVFront - sp.stairVBack, 0x9ac0ca);
      put('metal', sideU, floorY + sp.railHeight, (sp.stairVBack + sp.stairVFront) * 0.5, 0.06, 0.05, sp.stairVFront - sp.stairVBack, OFFICE_VIEW.steel);
    }
    if (!goBack) {
      if (!hasNext || !nextGoBack) {
        put('glass', (stairCenterU + 0.05 + shaftU1) * 0.5, railMidY, sp.stairVFront + 0.04, shaftU1 - stairCenterU - 0.05, sp.railHeight - 0.08, 0.03, 0x9ac0ca);
        put('metal', (stairCenterU + 0.05 + shaftU1) * 0.5, floorY + sp.railHeight, sp.stairVFront + 0.04, shaftU1 - stairCenterU - 0.05, 0.05, 0.06, OFFICE_VIEW.steel);
      }
      put('glass', stairCenterU, railMidY, sp.stairVBack - 0.04, shaftU1 - shaftU0, sp.railHeight - 0.08, 0.03, 0x9ac0ca);
      put('metal', stairCenterU, floorY + sp.railHeight, sp.stairVBack - 0.04, shaftU1 - shaftU0, 0.05, 0.06, OFFICE_VIEW.steel);
    } else {
      if (!hasNext || nextGoBack) {
        put('glass', (shaftU0 + stairCenterU - 0.05) * 0.5, railMidY, sp.stairVBack - 0.04, stairCenterU - 0.05 - shaftU0, sp.railHeight - 0.08, 0.03, 0x9ac0ca);
        put('metal', (shaftU0 + stairCenterU - 0.05) * 0.5, floorY + sp.railHeight, sp.stairVBack - 0.04, stairCenterU - 0.05 - shaftU0, 0.05, 0.06, OFFICE_VIEW.steel);
      }
      put('glass', stairCenterU, railMidY, sp.stairVFront + 0.04, shaftU1 - shaftU0, sp.railHeight - 0.08, 0.03, 0x9ac0ca);
      put('metal', stairCenterU, floorY + sp.railHeight, sp.stairVFront + 0.04, shaftU1 - shaftU0, 0.05, 0.06, OFFICE_VIEW.steel);
    }

    const confDoorLo = stairCenterU - doorHalf;
    const confDoorHi = stairCenterU + doorHalf;
    for (const [segLo, segHi] of [[westWallU, confDoorLo], [confDoorHi, eastWallU]] as const) {
      if (segHi - segLo > 0.1) {
        const sm = (segLo + segHi) * 0.5;
        const sw = segHi - segLo;
        put('metal', sm, floorY + 0.05, confV, sw, 0.1, 0.08, OFFICE_VIEW.darkMetal);
        put('metal', sm, clearTop - 0.05, confV, sw, 0.1, 0.08, OFFICE_VIEW.darkMetal);
      }
    }
    put('glass', stairCenterU, (doorTop + clearTop) * 0.5, confV, sp.doorWidth, clearTop - doorTop, 0.04, 0x9ac0ca);
    put('metal', confDoorLo - 0.03, floorY + (doorTop - floorY) * 0.5, confV, 0.06, doorTop - floorY, 0.09, OFFICE_VIEW.darkMetal);
    put('metal', confDoorHi + 0.03, floorY + (doorTop - floorY) * 0.5, confV, 0.06, doorTop - floorY, 0.09, OFFICE_VIEW.darkMetal);
    put('metal', stairCenterU, doorTop + 0.03, confV, sp.doorWidth + 0.12, 0.06, 0.09, OFFICE_VIEW.darkMetal);

    put('cool', (suiteU0 + westWallU) * 0.5, floorY + wallH * 0.5, westSplit1, westWallU - suiteU0, wallH, sp.wall, OFFICE_VIEW.wallCool);
    put('cool', (suiteU0 + westWallU) * 0.5, floorY + wallH * 0.5, westSplit2, westWallU - suiteU0, wallH, sp.wall, OFFICE_VIEW.wallCool);
    put('cool', (eastWallU + suiteU1) * 0.5, floorY + wallH * 0.5, eastSplit, suiteU1 - eastWallU, wallH, sp.wall, OFFICE_VIEW.wallCool);

    emitWallSegmentU(westWallU, westSplit1, suiteVMax, floorY, clearTop, -5.1, doorHalf, doorTop);
    emitWallSegmentU(westWallU, westSplit2, westSplit1, floorY, clearTop, -10.6, doorHalf, doorTop);
    emitWallSegmentU(westWallU, suiteVMin, westSplit2, floorY, clearTop, -14.5, doorHalf, doorTop);
    emitWallSegmentU(eastWallU, eastSplit, suiteVMax, floorY, clearTop, -6.4, doorHalf, doorTop);
    emitWallSegmentU(eastWallU, suiteVMin, eastSplit, floorY, clearTop, -14.1, doorHalf, doorTop);

    const confMidU = (westWallU + eastWallU) * 0.5;
    const confMidV = (suiteVMin + confV) * 0.5;
    put('warm', confMidU, floorY + 0.74, confMidV, 3.8, 0.07, 1.3, OFFICE_VIEW.woodWalnut);
    put('metal', confMidU - 1.2, floorY + 0.36, confMidV, 0.18, 0.72, 0.72, OFFICE_VIEW.darkMetal);
    put('metal', confMidU + 1.2, floorY + 0.36, confMidV, 0.18, 0.72, 0.72, OFFICE_VIEW.darkMetal);
    for (const side of [-1, 1]) {
      for (const cu of [-1.25, -0.42, 0.42, 1.25]) {
        put('warm', confMidU + cu, floorY + 0.44, confMidV + side * 0.92, 0.48, 0.1, 0.46, OFFICE_VIEW.leather);
        put('warm', confMidU + cu, floorY + 0.76, confMidV + side * 1.12, 0.46, 0.54, 0.08, OFFICE_VIEW.leather);
        put('metal', confMidU + cu, floorY + 0.22, confMidV + side * 0.92, 0.08, 0.42, 0.08, OFFICE_VIEW.steel);
      }
    }
    put('metal', confMidU, floorY + 1.62, suiteVMin + 0.12, 2.35, 1.25, 0.07, OFFICE_VIEW.darkMetal);
    put('lamps', confMidU, floorY + 1.62, suiteVMin + 0.16, 2.2, 1.1, 0.03, OFFICE_VIEW.screenGlow);
    put('cool', westWallU + 0.14, floorY + 1.52, confMidV, 0.05, 1.05, 2.0, OFFICE_VIEW.whiteboard);

    const addExecDesk = (du: number, dv: number, flipSide: 1 | -1, artIdx: number): void => {
      put('warm', du, floorY + 0.04, dv - 0.1, 2.6, 0.025, 2.1, OFFICE_VIEW.rugTints[(artIdx + index) % OFFICE_VIEW.rugTints.length] ?? OFFICE_VIEW.rugTints[0]);
      put('warm', du, floorY + 0.74, dv, 1.7, 0.06, 0.85, OFFICE_VIEW.woodWalnut);
      put('warm', du - 0.72, floorY + 0.37, dv, 0.24, 0.72, 0.8, OFFICE_VIEW.woodWalnut);
      put('warm', du + 0.72, floorY + 0.37, dv, 0.24, 0.72, 0.8, OFFICE_VIEW.woodWalnut);
      put('metal', du, floorY + 0.96, dv + flipSide * 0.14, 0.56, 0.34, 0.05, OFFICE_VIEW.darkMetal);
      put('lamps', du, floorY + 0.96, dv + flipSide * 0.11, 0.5, 0.28, 0.03, OFFICE_VIEW.screenGlow);
      const chairV = dv - flipSide * 0.72;
      put('warm', du, floorY + 0.46, chairV, 0.54, 0.12, 0.52, OFFICE_VIEW.leather);
      put('warm', du, floorY + 0.82, dv - flipSide * 0.95, 0.52, 0.62, 0.1, OFFICE_VIEW.leather);
      put('metal', du, floorY + 0.22, chairV, 0.09, 0.42, 0.09, OFFICE_VIEW.steel);
      put('metal', du, floorY + 0.04, chairV, 0.44, 0.05, 0.44, OFFICE_VIEW.darkMetal);
      put('warm', du + flipSide * 1.15, floorY + 0.34, dv + 1.05, 0.34, 0.46, 0.34, 0x8e6b4f);
      put('warm', du + flipSide * 1.15, floorY + 0.82, dv + 1.05, 0.54, 0.58, 0.54, OFFICE_VIEW.plantLeaf);
      const artColor = OFFICE_VIEW.artTints[(artIdx + office.blockIndex + index) % OFFICE_VIEW.artTints.length] ?? OFFICE_VIEW.artTints[0];
      put('metal', flipSide > 0 ? suiteU0 + 0.12 : suiteU1 - 0.12, floorY + 1.68, dv, 0.05, 0.88, 1.24, OFFICE_VIEW.darkMetal);
      put('warm', flipSide > 0 ? suiteU0 + 0.15 : suiteU1 - 0.15, floorY + 1.68, dv, 0.03, 0.74, 1.1, artColor);
    };

    addExecDesk(suiteU0 + 1.55, -3.95, 1, 0);
    addExecDesk(suiteU0 + 1.5, -10.45, 1, 1);
    addExecDesk(suiteU1 - 1.55, -5.1, -1, 2);

    const exec1MidU = (eastWallU + suiteU1) * 0.5;
    put('warm', exec1MidU, floorY + 0.42, -9.6, 2.1, 0.78, 0.84, OFFICE_VIEW.leather);
    put('glass', exec1MidU, floorY + 0.38, -8.3, 1.15, 0.05, 0.62, 0x9ac0ca);
    put('metal', exec1MidU, floorY + 0.19, -8.3, 1.0, 0.36, 0.5, OFFICE_VIEW.darkMetal);

    const bU = suiteU0 + 0.65;
    const bMidV = (suiteVMin + westSplit2) * 0.5;
    const bSpan = westSplit2 - suiteVMin - 1.0;
    put('warm', bU, floorY + 0.46, bMidV, 0.74, 0.9, bSpan, OFFICE_VIEW.woodWalnut);
    put('cool', bU, floorY + 0.94, bMidV, 0.8, 0.06, bSpan + 0.08, OFFICE_VIEW.marble);
    put('warm', bU - 0.18, floorY + 2.02, bMidV, 0.4, 0.74, bSpan * 0.82, OFFICE_VIEW.woodOak);
    put('metal', suiteU0 + 0.68, floorY + 0.96, westSplit2 - 0.68, 0.78, 1.9, 0.78, OFFICE_VIEW.steel);
    put('metal', bU + 0.04, floorY + 1.16, bMidV + 0.6, 0.44, 0.38, 0.44, OFFICE_VIEW.darkMetal);
    put('metal', (suiteU0 + westWallU) * 0.5 + 0.7, floorY + 0.94, suiteVMin + 0.52, 1.08, 1.86, 0.78, 0x3b5875);
    put('lamps', (suiteU0 + westWallU) * 0.5 + 0.7, floorY + 1.12, suiteVMin + 0.92, 0.74, 0.9, 0.03, OFFICE_VIEW.lampWarm);
    put('warm', (suiteU0 + westWallU) * 0.5 + 0.7, floorY + 0.74, bMidV + 0.35, 1.0, 0.06, 1.0, OFFICE_VIEW.woodOak);
    put('metal', (suiteU0 + westWallU) * 0.5 + 0.7, floorY + 0.37, bMidV + 0.35, 0.12, 0.72, 0.12, OFFICE_VIEW.darkMetal);

    const srvU = suiteU1 - 0.85;
    const srvCount = 4;
    const srvSpan = eastSplit - suiteVMin - 2.0;
    for (let r = 0; r < srvCount; r++) {
      const rv = suiteVMin + 1.2 + (r / Math.max(1, srvCount - 1)) * srvSpan;
      put('metal', srvU, floorY + 1.08, rv, 0.88, 2.12, 0.82, OFFICE_VIEW.darkMetal);
      for (const ly of [0.55, 0.98, 1.42, 1.82]) {
        const ledCol = (r + Math.round(ly * 10)) % 3 === 0 ? OFFICE_VIEW.serverLedAmber : OFFICE_VIEW.serverLedGreen;
        put('lamps', srvU - 0.45, floorY + ly, rv, 0.03, 0.06, 0.58, ledCol);
      }
    }
    put('metal', eastWallU + 1.4, floorY + 0.74, suiteVMin + 1.2, 1.25, 0.06, 0.68, OFFICE_VIEW.darkMetal);
    put('metal', eastWallU + 1.4 - 0.54, floorY + 0.36, suiteVMin + 1.2, 0.08, 0.72, 0.6, OFFICE_VIEW.steel);
    put('metal', eastWallU + 1.4 + 0.54, floorY + 0.36, suiteVMin + 1.2, 0.08, 0.72, 0.6, OFFICE_VIEW.steel);
    put('lamps', eastWallU + 1.4, floorY + 0.98, suiteVMin + 1.08, 0.52, 0.3, 0.03, OFFICE_VIEW.screenGlow);

    for (const cu of [stairCenterU - 1.85, stairCenterU + 1.85]) {
      for (const cv of [-3.8, -6.2]) {
        put('cool', cu, floorY + 0.66, cv + 0.46, 1.6, 1.26, 0.07, OFFICE_VIEW.cubicleFabric);
        put('warm', cu, floorY + 0.74, cv, 1.5, 0.05, 0.76, OFFICE_VIEW.woodOak);
        put('metal', cu - 0.62, floorY + 0.37, cv, 0.12, 0.72, 0.68, OFFICE_VIEW.darkMetal);
        put('metal', cu + 0.62, floorY + 0.37, cv, 0.12, 0.72, 0.68, OFFICE_VIEW.darkMetal);
        put('metal', cu, floorY + 0.96, cv + 0.18, 0.52, 0.32, 0.05, OFFICE_VIEW.darkMetal);
        put('lamps', cu, floorY + 0.96, cv + 0.15, 0.46, 0.26, 0.03, OFFICE_VIEW.screenGlow);
        put('warm', cu, floorY + 0.45, cv - 0.55, 0.46, 0.1, 0.44, OFFICE_VIEW.leather);
        put('warm', cu, floorY + 0.74, cv - 0.74, 0.44, 0.48, 0.08, OFFICE_VIEW.leather);
        put('metal', cu, floorY + 0.21, cv - 0.55, 0.08, 0.4, 0.08, OFFICE_VIEW.steel);
        put('metal', cu, floorY + 0.04, cv - 0.55, 0.38, 0.045, 0.38, OFFICE_VIEW.darkMetal);
      }
    }

    const lampY = clearTop - 0.12;
    put('lamps', stairCenterU, lampY, -5.0, 2.2, 0.06, 0.34, OFFICE_VIEW.lampCool, 0, floorY);
    put('lamps', confMidU, lampY, confMidV, 2.4, 0.06, 0.34, OFFICE_VIEW.lampWarm, 0, floorY);
    put('lamps', (suiteU0 + westWallU) * 0.5, lampY, -5.1, 1.4, 0.06, 0.32, OFFICE_VIEW.lampWarm, 0, floorY);
    put('lamps', (suiteU0 + westWallU) * 0.5, lampY, -10.6, 1.4, 0.06, 0.32, OFFICE_VIEW.lampWarm, 0, floorY);
    put('lamps', (suiteU0 + westWallU) * 0.5, lampY, -16.4, 1.4, 0.06, 0.32, OFFICE_VIEW.lampCool, 0, floorY);
    put('lamps', (eastWallU + suiteU1) * 0.5, lampY, -6.5, 1.6, 0.06, 0.32, OFFICE_VIEW.lampWarm, 0, floorY);
    put('lamps', (eastWallU + suiteU1) * 0.5, lampY, -15.6, 1.5, 0.06, 0.3, OFFICE_VIEW.lampCool, 0, floorY);
  };

  office.floors.forEach((floor, idx) => emitFloor(floor, idx));
  return boxes;
}

export function buildOfficeFloorViews(world: World): OfficeFloorViews {
  const group = new THREE.Group();
  group.name = 'Multi-story office and tower interiors';
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);

  const warmMat = interiorSurface(0xffffff, 0.82, 0.04, undefined, undefined, 'wall');
  const coolMat = interiorSurface(0xffffff, 0.84, 0.04, undefined, undefined, 'cool-wall');
  const metalMat = interiorSurface(0xffffff, 0.36, 0.64, undefined, undefined, 'metal');
  const glassMat = interiorGlass(0x9ac0ca, 0.28);
  const lampMat = interiorLamp(0xffffff, 1.15);
  const doorBodyMat = interiorSurface(0xffffff, 0.62, 0.18, undefined, undefined, 'furniture');
  const doorTrimMat = interiorSurface(0xffffff, 0.36, 0.64, undefined, undefined, 'metal');
  const doorGlassMat = interiorGlass(0x9ac0ca, 0.3);

  const batches: Record<Bucket, THREE.InstancedMesh> = {
    warm: makeBatch('Office interiors warm', boxGeo, warmMat, OFFICE_VIEW.maxWarm),
    cool: makeBatch('Office interiors cool', boxGeo, coolMat, OFFICE_VIEW.maxCool),
    metal: makeBatch('Office interiors metal', boxGeo, metalMat, OFFICE_VIEW.maxMetal),
    glass: makeBatch('Office interiors glass', boxGeo, glassMat, OFFICE_VIEW.maxGlass),
    lamps: makeBatch('Office interiors lamps', boxGeo, lampMat, OFFICE_VIEW.maxLamps),
  };
  group.add(batches.warm, batches.cool, batches.metal, batches.glass, batches.lamps);

  const placed: PlacedOffice[] = [];
  const lamps: InteriorLampAnchor[] = [];
  for (const office of world.commercialInteriors.officeFloors) {
    const center = faceToWorld(office.face, office.stairCenterU, -11.0);
    placed.push({ cx: center.x, cz: center.z, boxes: buildOfficeBoxes(office, lamps) });
  }

  const officeDoors: DoorDef[] = [];
  for (const def of world.doors.defs) {
    if (def.visual === 'external' && def.tag?.startsWith('office-door:')) {
      officeDoors.push(def);
    }
  }

  const doorBody = makeBatch('Office interior door panels', boxGeo, doorBodyMat, Math.max(1, officeDoors.length));
  const doorTrim = makeBatch('Office interior door hardware', boxGeo, doorTrimMat, Math.max(1, officeDoors.length * 5));
  const doorGlass = makeBatch('Office interior glass doors', boxGeo, doorGlassMat, Math.max(1, officeDoors.length));
  const officeGlassPanes = world.interiorGlass.panes.filter((pane) => pane.kind !== 'shop-vitrine');
  const confGlass = makeBatch('Office conference glass panels', boxGeo, doorGlassMat, Math.max(1, officeGlassPanes.length));
  group.add(doorBody, doorTrim, doorGlass, confGlass);

  let lastRoomX = Infinity;
  let lastRoomZ = Infinity;
  let lastDoorX = Infinity;
  let lastDoorZ = Infinity;
  let lastDoorVersion = -1;
  let lastGlassX = Infinity;
  let lastGlassZ = Infinity;
  let lastGlassVersion = -1;
  const nearDoors: DoorDef[] = [];
  const nearOpens: number[] = [];

  const updateGlass = (x: number, z: number): void => {
    const moved = (x - lastGlassX) ** 2 + (z - lastGlassZ) ** 2 > OFFICE_VIEW.refreshMetres ** 2;
    const versionChanged = world.interiorGlass.version !== lastGlassVersion;
    if (!moved && !versionChanged) return;
    lastGlassX = x;
    lastGlassZ = z;
    lastGlassVersion = world.interiorGlass.version;
    const r2 = OFFICE_VIEW.doorReach ** 2;
    let count = 0;
    for (const pane of officeGlassPanes) {
      if (world.interiorGlass.broken[pane.id] === 1) continue;
      if ((pane.x - x) ** 2 + (pane.z - z) ** 2 >= r2) continue;
      if (count >= confGlass.instanceMatrix.count) break;
      const isWin = pane.kind === 'office-window';
      const w = isWin ? Math.max(0.1, pane.width - 0.06) : pane.width;
      const h = isWin ? Math.max(0.1, pane.height - 0.06) : pane.height - 0.12;
      const t = isWin ? 0.028 : 0.04;
      confGlass.setMatrixAt(count, composePart(pane.x, pane.y + pane.height * 0.5, pane.z, pane.yaw, w, h, t));
      confGlass.setColorAt(count, tmpColor.setHex(0xffffff));
      count++;
    }
    uploadBatch(confGlass, count);
  };

  const updateDoors = (x: number, z: number): void => {
    const moved = (x - lastDoorX) ** 2 + (z - lastDoorZ) ** 2 > OFFICE_VIEW.refreshMetres ** 2;
    const versionChanged = world.doors.version !== lastDoorVersion;
    if (!moved && !versionChanged) return;
    if (moved) {
      lastDoorX = x;
      lastDoorZ = z;
      nearDoors.length = 0;
      nearOpens.length = 0;
      const r2 = OFFICE_VIEW.doorReach ** 2;
      for (const def of officeDoors) {
        if ((def.x - x) ** 2 + (def.z - z) ** 2 < r2) {
          nearDoors.push(def);
          nearOpens.push(-2);
        }
      }
    } else {
      let anyChanged = false;
      for (let i = 0; i < nearDoors.length; i++) {
        const def = nearDoors[i];
        if (!def) continue;
        const st = world.doors.states[def.id];
        const key = st?.shattered ? -3 : (st?.open ?? 0) * (st?.swingSign ?? def.swingDir);
        if (key !== nearOpens[i]) {
          anyChanged = true;
          break;
        }
      }
      if (!anyChanged) {
        lastDoorVersion = world.doors.version;
        return;
      }
    }
    lastDoorVersion = world.doors.version;

    let bodyCount = 0;
    let trimCount = 0;
    let glassCount = 0;

    for (let i = 0; i < nearDoors.length; i++) {
      const def = nearDoors[i];
      if (!def) continue;
      const st = world.doors.states[def.id];
      if (st?.shattered) {
        nearOpens[i] = -3;
        continue;
      }
      const open = st?.open ?? 0;
      const swingSign = st?.swingSign ?? def.swingDir;
      nearOpens[i] = open * swingSign;
      const angle = doorAngle(def, open, swingSign);
      const hx = def.hingeSide * def.width * 0.5;
      const dx = -hx;
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      const lx = hx + dx * ca;
      const lz = -dx * sa;
      const sin = Math.sin(def.yaw);
      const cos = Math.cos(def.yaw);
      const cx = def.x + lx * cos + lz * sin;
      const cz = def.z - lx * sin + lz * cos;
      const leafYaw = def.yaw + angle;
      const lSin = Math.sin(leafYaw);
      const lCos = Math.cos(leafYaw);
      const hu = -def.hingeSide * (def.width * 0.5 - 0.12);

      if (def.style === 'glass') {
        if (glassCount < doorGlass.instanceMatrix.count) {
          doorGlass.setMatrixAt(glassCount, composePart(cx, def.y + def.height * 0.5, cz, leafYaw, def.width - 0.1, def.height - 0.14, 0.024));
          doorGlass.setColorAt(glassCount, tmpColor.setHex(0xffffff));
          glassCount++;
        }
        for (const side of [-1, 1]) {
          if (trimCount >= doorTrim.instanceMatrix.count) break;
          const su = side * (def.width * 0.5 - 0.03);
          doorTrim.setMatrixAt(trimCount, composePart(cx + su * lCos, def.y + def.height * 0.5, cz - su * lSin, leafYaw, 0.055, def.height, 0.05));
          doorTrim.setColorAt(trimCount, tmpColor.setHex(OFFICE_VIEW.darkMetal));
          trimCount++;
        }
        if (trimCount < doorTrim.instanceMatrix.count) {
          doorTrim.setMatrixAt(trimCount, composePart(cx + hu * lCos, def.y + 1.05, cz - hu * lSin, leafYaw, 0.035, 0.34, 0.1));
          doorTrim.setColorAt(trimCount, tmpColor.setHex(OFFICE_VIEW.steel));
          trimCount++;
        }
      } else {
        const bodyCol = def.style === 'metal' ? 0x454d54 : OFFICE_VIEW.woodWalnut;
        const handleCol = def.style === 'metal' ? OFFICE_VIEW.steel : OFFICE_VIEW.brass;
        if (bodyCount < doorBody.instanceMatrix.count) {
          doorBody.setMatrixAt(bodyCount, composePart(cx, def.y + def.height * 0.5, cz, leafYaw, def.width, def.height, def.thickness * 0.8));
          doorBody.setColorAt(bodyCount, tmpColor.setHex(bodyCol));
          bodyCount++;
        }
        if (trimCount < doorTrim.instanceMatrix.count) {
          doorTrim.setMatrixAt(trimCount, composePart(cx + hu * lCos, def.y + 1.0, cz - hu * lSin, leafYaw, 0.045, 0.16, 0.11));
          doorTrim.setColorAt(trimCount, tmpColor.setHex(handleCol));
          trimCount++;
        }
      }
    }

    uploadBatch(doorBody, bodyCount);
    uploadBatch(doorTrim, trimCount);
    uploadBatch(doorGlass, glassCount);
  };

  return {
    group,
    lamps,
    update(x, z) {
      updateDoors(x, z);
      updateGlass(x, z);
      if ((x - lastRoomX) ** 2 + (z - lastRoomZ) ** 2 < OFFICE_VIEW.refreshMetres ** 2) return;
      lastRoomX = x;
      lastRoomZ = z;
      const counts: Record<Bucket, number> = { warm: 0, cool: 0, metal: 0, glass: 0, lamps: 0 };
      const r2 = OFFICE_VIEW.roomReach ** 2;
      const near: { item: PlacedOffice; d2: number }[] = [];
      for (const item of placed) {
        const d2 = (item.cx - x) ** 2 + (item.cz - z) ** 2;
        if (d2 < r2) near.push({ item, d2 });
      }
      near.sort((a, b) => a.d2 - b.d2);
      for (const { item } of near) {
        for (const box of item.boxes) {
          const mesh = batches[box.bucket];
          const idx = counts[box.bucket];
          if (idx >= mesh.instanceMatrix.count) continue;
          mesh.setMatrixAt(idx, box.matrix);
          mesh.setColorAt(idx, tmpColor.setHex(box.color));
          counts[box.bucket] = idx + 1;
        }
      }
      uploadBatch(batches.warm, counts.warm);
      uploadBatch(batches.cool, counts.cool);
      uploadBatch(batches.metal, counts.metal);
      uploadBatch(batches.glass, counts.glass);
      uploadBatch(batches.lamps, counts.lamps);
    },
    dispose() {
      boxGeo.dispose();
      warmMat.dispose();
      coolMat.dispose();
      metalMat.dispose();
      glassMat.dispose();
      lampMat.dispose();
      doorBodyMat.dispose();
      doorTrimMat.dispose();
      doorGlassMat.dispose();
    },
  };
}
