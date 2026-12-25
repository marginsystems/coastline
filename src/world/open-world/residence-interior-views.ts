import * as THREE from 'three';
import { smoothstep } from '../../../sim/math.ts';
import { doorAngle, DOOR_SPEC, type DoorDef } from '../../../sim/world/doors.ts';
import { HOUSE_PLANS, type HouseMass } from '../../../sim/world/neighborhoods.ts';
import { RESIDENCE_INTERIOR, RESIDENCE_LAYOUTS, type ResidenceInterior } from '../../../sim/world/residence-interiors.ts';
import type { World } from '../../../sim/world/world.ts';
import { lightsRoom, type InteriorLampAnchor } from './interior-lights.ts';
import { furnishedFixture } from './instance-views.ts';
import { interiorGlass, interiorLamp, interiorSurface } from './interior-materials.ts';
import {
  emitResidenceSteppedStairs,
  furnishApartmentSuites,
  furnishMainFloor,
  furnishResidentialGarage,
  type ResBucket,
  type ResPut,
  type ResRoomBox,
  type ResTurn,
} from './residence-interior-kits.ts';
import { furnitureGeometry, furnitureMaterial } from './furniture-form.ts';
import { streetSided, streetSides } from './street-side.ts';
import { furnishUpstairs, stairBanister, upstairsStyle } from './residence-upstairs.ts';
import { RESIDENCE_LOOKS, residenceWindows } from './residence-models.ts';
import { buildRoomWindowPanes, coversWindow, dressWindow, paneYaw, ROOM_WINDOWS, roomWindows, type RoomPiece, type RoomWall, type WindowPane } from './residence-windows.ts';

const RES_VIEW = {
  roomReach: 48,
  refreshMetres: 14,
  doorReach: 180,
  wallCream: 0xeee8dc,
  ceiling: 0xf2efe8,
  baseboard: 0xd8d0c2,
  casing: 0x5c4635,
  floorOak: 0x9b744d,
  floorWalnut: 0x6f4e34,
  garageConcrete: 0x868a88,
  marble: 0xe3dfd4,
  woodDark: 0x4b3526,
  steel: 0x9aa4ac,
  darkMetal: 0x33383d,
  brass: 0xc8a464,
  sofaTints: [0x506773, 0x7c5a46, 0x5d6e58, 0x78695c, 0x454f5e],
  bedTints: [0xd9e1e8, 0xe8ded0, 0xcfdcd1, 0xe4d2d4],
  rugTints: [0x9f6b51, 0x5c757d, 0x8c7b5c, 0x6d5b72],
  lampWarm: 0xffe4b8,
  lampCool: 0xeaf6ff,
  elevLed: 0x64f0b4,
  duplexOpening: 2.6,
  maxMatte: 8400,
  maxMetal: 2000,
  maxLamps: 720,
  maxFabric: 1200,
  maxJoinery: 2200,
} as const;

interface FrontOpening {
  readonly lo: number;
  readonly hi: number;
  readonly top: number;
}

interface SideWallOpening {
  readonly w: number;
  readonly half: number;
  readonly top: number;
}

interface PlacedHouse {
  readonly cx: number;
  readonly cz: number;
  readonly boxes: readonly ResRoomBox[];
  readonly panes: readonly WindowPane[];
}

interface HouseDoorEntry {
  readonly def: DoorDef;
  readonly bodyColor: number;
  readonly trimColor: number;
  readonly hasWindow: boolean;
  readonly outside: boolean;
}

export interface ResidenceInteriorViews {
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
  return furnishedFixture(mesh);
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

function buildHouseBoxes(entry: ResidenceInterior, lampAnchors: InteriorLampAnchor[]): Pick<PlacedHouse, 'boxes' | 'panes'> {
  const { lot } = entry;
  const plan = HOUSE_PLANS[lot.style];
  const layout = RESIDENCE_LAYOUTS[lot.style];
  const flip = lot.mirrored ? -1 : 1;
  const s = lot.scale;
  const cos = Math.cos(lot.yaw);
  const sin = Math.sin(lot.yaw);
  const wt = RESIDENCE_INTERIOR.wall;
  const floorY = RESIDENCE_INTERIOR.floorY;
  const boxes: ResRoomBox[] = [], walls: RoomWall[] = [], furniture: RoomPiece[] = [], partitions: RoomPiece[] = [], hung: Parameters<ResPut>[] = [];

  const put: ResPut = (bucket: ResBucket, u: number, y: number, w: number, sx: number, sy: number, sz: number, color: number, extra: number | ResTurn = floorY): void => {
    if (sx <= 0.015 || sy <= 0.015 || sz <= 0.015) return;
    const su = u * flip * s;
    const sw = w * s;
    const turn: ResTurn = typeof extra === 'number' ? {} : extra;
    const wx = lot.x + su * cos + sw * sin;
    const wz = lot.z - su * sin + sw * cos;
    boxes.push({
      bucket,
      matrix: composePart(wx, y, wz, lot.yaw + (turn.yaw ?? 0) * flip, sx * s, sy, sz * s, turn.pitch ?? 0).clone(),
      color,
    });
    if (bucket === 'lamps' && lightsRoom(sx, sz)) {
      lampAnchors.push({ x: wx, y, z: wz, floorY: typeof extra === 'number' ? extra : floorY, color, intensity: color === RES_VIEW.lampCool ? 0.9 : 1.0 });
    }
  };

  const recorded = (list: RoomPiece[]): ResPut => (bucket, u, y, w, sx, sy, sz, color, extra) => {
    const yaw = typeof extra === 'object' ? extra.yaw ?? 0 : 0, across = Math.abs(Math.cos(yaw)), along = Math.abs(Math.sin(yaw));
    list.push({ u, y, w, sx: sx * across + sz * along, sy, sz: sx * along + sz * across });
    put(bucket, u, y, w, sx, sy, sz, color, extra);
  };
  const furnish = recorded(furniture), divide = recorded(partitions);
  const hang: ResPut = (...piece) => { hung.push(piece); };

  const massOf = (part: HouseMass['part']): HouseMass | undefined => plan.masses.find((m) => m.part === part);
  const main = massOf('main');
  const garage = massOf('garage');
  const wing = massOf('wing');
  const upper = massOf('upper');
  const pick = Math.floor(lot.tone * 100);
  const floorColor = pick % 2 === 0 ? RES_VIEW.floorOak : RES_VIEW.floorWalnut;
  const sofaColor = RES_VIEW.sofaTints[pick % RES_VIEW.sofaTints.length] ?? RES_VIEW.sofaTints[0];
  const bedColor = RES_VIEW.bedTints[pick % RES_VIEW.bedTints.length] ?? RES_VIEW.bedTints[0];
  const rugColor = RES_VIEW.rugTints[pick % RES_VIEW.rugTints.length] ?? RES_VIEW.rugTints[0];

  const emitSideLiner = (
    uWall: number,
    inwardSign: 1 | -1,
    w0: number,
    w1: number,
    minY: number,
    ceilY: number,
    opening: SideWallOpening | null,
    isGarage = false,
  ): void => {
    const h = ceilY - minY;
    const trimCol = isGarage ? RES_VIEW.darkMetal : RES_VIEW.baseboard;
    if (!opening) {
      const mid = (w0 + w1) * 0.5;
      put('matte', uWall, minY + h * 0.5, mid, 0.06, h - 0.08, w1 - w0, RES_VIEW.wallCream);
      put('matte', uWall + inwardSign * 0.04, minY + 0.07, mid, 0.03, 0.12, w1 - w0, trimCol);
      return;
    }
    const lo = Math.max(w0, opening.w - opening.half);
    const hi = Math.min(w1, opening.w + opening.half);
    if (lo - w0 > 0.06) {
      put('matte', uWall, minY + h * 0.5, (w0 + lo) * 0.5, 0.06, h - 0.08, lo - w0, RES_VIEW.wallCream);
      put('matte', uWall + inwardSign * 0.04, minY + 0.07, (w0 + lo) * 0.5, 0.03, 0.12, lo - w0, trimCol);
    }
    if (w1 - hi > 0.06) {
      put('matte', uWall, minY + h * 0.5, (hi + w1) * 0.5, 0.06, h - 0.08, w1 - hi, RES_VIEW.wallCream);
      put('matte', uWall + inwardSign * 0.04, minY + 0.07, (hi + w1) * 0.5, 0.03, 0.12, w1 - hi, trimCol);
    }
    const headerH = ceilY - opening.top;
    if (hi - lo > 0.06 && headerH > 0.05) {
      put('matte', uWall, opening.top + headerH * 0.5, (lo + hi) * 0.5, 0.06, headerH, hi - lo, RES_VIEW.wallCream);
    }
    const jambH = Math.min(h, Math.max(0.2, opening.top - minY));
    put('matte', uWall + inwardSign * 0.03, minY + jambH * 0.5, lo - 0.04, 0.05, jambH, 0.07, RES_VIEW.casing);
    put('matte', uWall + inwardSign * 0.03, minY + jambH * 0.5, hi + 0.04, 0.05, jambH, 0.07, RES_VIEW.casing);
    if (opening.top < ceilY - 0.04) {
      put('matte', uWall + inwardSign * 0.03, opening.top + 0.04, (lo + hi) * 0.5, 0.05, 0.08, hi - lo + 0.16, RES_VIEW.casing);
    }
  };

  const emitFrontLiner = (
    u0: number,
    u1: number,
    frontW: number,
    minY: number,
    ceilY: number,
    opening: FrontOpening | null,
    isGarage = false,
  ): void => {
    const h = ceilY - minY;
    if (u1 - u0 <= 0.06 || h <= 0.1) return;
    const trimCol = isGarage ? RES_VIEW.darkMetal : RES_VIEW.baseboard;
    if (!opening) {
      const mid = (u0 + u1) * 0.5;
      put('matte', mid, minY + h * 0.5, frontW, u1 - u0, h - 0.06, 0.06, RES_VIEW.wallCream);
      put('matte', mid, minY + 0.07, frontW - 0.04, u1 - u0, 0.12, 0.03, trimCol);
      return;
    }
    const lo = Math.max(u0, opening.lo);
    const hi = Math.min(u1, opening.hi);
    if (lo - u0 > 0.06) {
      put('matte', (u0 + lo) * 0.5, minY + h * 0.5, frontW, lo - u0, h - 0.06, 0.06, RES_VIEW.wallCream);
      put('matte', (u0 + lo) * 0.5, minY + 0.07, frontW - 0.04, lo - u0, 0.12, 0.03, trimCol);
    }
    if (u1 - hi > 0.06) {
      put('matte', (hi + u1) * 0.5, minY + h * 0.5, frontW, u1 - hi, h - 0.06, 0.06, RES_VIEW.wallCream);
      put('matte', (hi + u1) * 0.5, minY + 0.07, frontW - 0.04, u1 - hi, 0.12, 0.03, trimCol);
    }
    const headerH = ceilY - opening.top;
    if (hi - lo > 0.06 && headerH > 0.05) {
      put('matte', (lo + hi) * 0.5, opening.top + headerH * 0.5, frontW, hi - lo, headerH, 0.06, RES_VIEW.wallCream);
    }
    if (!isGarage && hi - lo > 0.06) {
      const jambH = Math.min(h, Math.max(0.2, opening.top - minY));
      put('matte', lo - 0.04, minY + jambH * 0.5, frontW - 0.03, 0.07, jambH, 0.05, RES_VIEW.casing);
      put('matte', hi + 0.04, minY + jambH * 0.5, frontW - 0.03, 0.07, jambH, 0.05, RES_VIEW.casing);
      if (opening.top < ceilY - 0.04) {
        put('matte', (lo + hi) * 0.5, opening.top + 0.04, frontW - 0.03, hi - lo + 0.16, 0.08, 0.05, RES_VIEW.casing);
      }
    }
  };

  const shellMass = (
    m: HouseMass,
    ceilY: number,
    floorCol: number,
    minY: number = floorY,
    skipBack = false,
    skipLeft = false,
    skipRight = false,
    skipCeil = false,
    frontOp: FrontOpening | null = null,
    frontU0?: number,
    skipFloor = false,
    isGarage = false,
    leftOp: SideWallOpening | null = null,
    rightOp: SideWallOpening | null = null,
  ): void => {
    const iw = m.u1 - m.u0 - wt * 2;
    const id = m.front - m.back - wt * 2;
    const uMid = (m.u0 + m.u1) * 0.5;
    const wMid = (m.back + m.front) * 0.5;
    const h = ceilY - minY;
    const trimCol = isGarage ? RES_VIEW.darkMetal : RES_VIEW.baseboard;
    if (!skipFloor) put('matte', uMid, minY, wMid, iw, 0.05, id, floorCol);
    if (!skipCeil) put('matte', uMid, ceilY - 0.06, wMid, iw, 0.06, id, RES_VIEW.ceiling);
    if (!skipBack) {
      put('matte', uMid, minY + h * 0.5, m.back + wt + 0.03, iw, h - 0.08, 0.06, RES_VIEW.wallCream);
      put('matte', uMid, minY + 0.07, m.back + wt + 0.07, iw, 0.12, 0.03, trimCol);
    }
    if (!skipLeft) emitSideLiner(m.u0 + wt + 0.03, 1, m.back + wt, m.front - wt, minY, ceilY, leftOp, isGarage);
    if (!skipRight) emitSideLiner(m.u1 - wt - 0.03, -1, m.back + wt, m.front - wt, minY, ceilY, rightOp, isGarage);
    emitFrontLiner(frontU0 ?? m.u0 + wt, m.u1 - wt, m.front - wt - 0.03, minY, ceilY, frontOp, isGarage);
    const room = { floor: minY, ceiling: ceilY, garage: isGarage }, lined = wt + 0.06;
    const door = (op: SideWallOpening | null) => op && { lo: op.w - op.half, hi: op.w + op.half, top: op.top };
    if (!skipBack) walls.push({ ...room, face: 'back', surface: m.back + lined, from: m.u0 + wt, to: m.u1 - wt, opening: null });
    if (!skipLeft) walls.push({ ...room, face: 'left', surface: m.u0 + lined, from: m.back + wt, to: m.front - wt, opening: door(leftOp) });
    if (!skipRight) walls.push({ ...room, face: 'right', surface: m.u1 - lined, from: m.back + wt, to: m.front - wt, opening: door(rightOp) });
    walls.push({ ...room, face: 'front', surface: m.front - lined, from: frontU0 ?? m.u0 + wt, to: m.u1 - wt, opening: frontOp });
  };

  const frontDoor = layout.door;
  const mainDoorOp: FrontOpening = {
    lo: frontDoor.u - frontDoor.width * 0.5,
    hi: frontDoor.u + frontDoor.width * 0.5,
    top: frontDoor.step + frontDoor.height,
  };
  const garagePassOp: SideWallOpening | null = entry.garagePassW !== null
    ? { w: entry.garagePassW, half: RESIDENCE_INTERIOR.interiorDoorWidth * 0.5, top: floorY + RESIDENCE_INTERIOR.interiorDoorHeight }
    : null;

  if (main) {
    const uMid = (main.u0 + main.u1) * 0.5;
    const wMid = (main.back + main.front) * 0.5;
    if (layout.apartments) {
      shellMass(main, 2.95, RES_VIEW.marble, floorY, false, false, false, false, mainDoorOp);
      const pw0 = main.back + wt;
      const pw1 = main.front - wt - 1.6;
      const doorW = RESIDENCE_INTERIOR.apartmentSuiteDoorW;
      const dHalf = RESIDENCE_INTERIOR.interiorDoorWidth * 0.5;
      const dTop = floorY + RESIDENCE_INTERIOR.interiorDoorHeight;
      for (const wallU of [-1.88, 1.88]) {
        divide('matte', wallU, 1.5, (pw0 + doorW - dHalf) * 0.5, 0.18, 2.8, doorW - dHalf - pw0, RES_VIEW.wallCream);
        divide('matte', wallU, 1.5, (doorW + dHalf + pw1) * 0.5, 0.18, 2.8, pw1 - (doorW + dHalf), RES_VIEW.wallCream);
        put('matte', wallU, (dTop + 2.9) * 0.5, doorW, 0.18, 2.9 - dTop, dHalf * 2, RES_VIEW.wallCream);
        put('matte', wallU, floorY + (dTop - floorY) * 0.5, doorW - dHalf - 0.03, 0.22, dTop - floorY, 0.06, RES_VIEW.casing);
        put('matte', wallU, floorY + (dTop - floorY) * 0.5, doorW + dHalf + 0.03, 0.22, dTop - floorY, 0.06, RES_VIEW.casing);
      }
      furnishApartmentSuites(furnish, sofaColor, bedColor, rugColor, pick);
      for (const side of [-1, 1]) {
        put('lamps', side * 6.8, 2.82, -5.6, 0.55, 0.08, 0.55, RES_VIEW.lampWarm);
      }
      put('lamps', 0, 2.82, -3.5, 0.6, 0.08, 1.4, RES_VIEW.lampWarm);
      put('lamps', 0, 2.82, -8.5, 0.6, 0.08, 1.4, RES_VIEW.lampWarm);
    } else {
      const ceil1 = layout.secondFloorY ?? main.height - RESIDENCE_INTERIOR.slab;
      const hasStair = Boolean(layout.secondFloorY && layout.stair);
      let mainFrontOp: FrontOpening | null = frontDoor.part === 'main' ? mainDoorOp : null;
      let mainFrontU0: number | undefined;
      if (lot.style === 'cottage' && wing) {
        mainFrontU0 = wing.u1 - wt;
        mainFrontOp = mainDoorOp;
      } else if (lot.style === 'spanish' && wing && upper) {
        mainFrontU0 = wing.u1 - wt;
        mainFrontOp = { lo: upper.u0 + wt, hi: upper.u1 - wt, top: 2.5 };
      }
      shellMass(
        main,
        ceil1,
        floorColor,
        floorY,
        false,
        false,
        lot.style === 'duplex',
        hasStair,
        mainFrontOp,
        mainFrontU0,
        false,
        false,
        null,
        lot.style !== 'duplex' ? garagePassOp : null,
      );
      if (lot.style === 'modern' && upper) {
        const rightU0 = upper.u1 - wt;
        const rightU1 = main.u1 - wt;
        put('matte', (rightU0 + rightU1) * 0.5, ceil1 - 0.06, wMid, rightU1 - rightU0, 0.06, main.front - main.back - wt * 2, RES_VIEW.ceiling);
      }
      put('lamps', uMid, ceil1 - 0.14, wMid, 0.55, 0.08, 0.55, RES_VIEW.lampWarm);
      furnishMainFloor(furnish, main, entry, sofaColor, rugColor, pick, hang);

      if (layout.secondFloorY && layout.stair) {
        const y2 = layout.secondFloorY;
        const m2 = lot.style === 'modern' && upper ? upper : main;
        const ceil2 = m2.height - RESIDENCE_INTERIOR.slab;
        shellMass(m2, ceil2, floorColor, y2, false, false, false, false, null, undefined, true);
        const stHalf = RESIDENCE_INTERIOR.stairWidth * 0.5 + 0.08;
        const uMin = m2.u0 + wt;
        const uMax = m2.u1 - wt;
        const wMin = m2.back + wt;
        const wMax = m2.front - wt;
        const stU0 = Math.max(uMin, layout.stair.u - stHalf);
        const stU1 = Math.min(uMax, layout.stair.u + stHalf);
        if (stU0 - uMin > 0.2) {
          put('matte', (uMin + stU0) * 0.5, y2 + 0.02, (wMin + wMax) * 0.5, stU0 - uMin, 0.06, wMax - wMin, floorColor);
        }
        if (uMax - stU1 > 0.2) {
          put('matte', (stU1 + uMax) * 0.5, y2 + 0.02, (wMin + wMax) * 0.5, uMax - stU1, 0.06, wMax - wMin, floorColor);
          put('lamps', (stU1 + uMax) * 0.5, ceil2 - 0.14, (wMin + wMax) * 0.5, 0.5, 0.08, 0.5, RES_VIEW.lampWarm, y2);
        }
        if (layout.stair.back - wMin > 0.2 && stU1 - stU0 > 0.2) {
          put('matte', (stU0 + stU1) * 0.5, y2 + 0.02, (wMin + layout.stair.back) * 0.5, stU1 - stU0, 0.06, layout.stair.back - wMin, floorColor);
        }
        if (wMax - layout.stair.front > 0.2 && stU1 - stU0 > 0.2) {
          put('matte', (stU0 + stU1) * 0.5, y2 + 0.02, (layout.stair.front + wMax) * 0.5, stU1 - stU0, 0.06, wMax - layout.stair.front, floorColor);
        }
        const storeyStyle = upstairsStyle(lot.style);
        stairBanister(furnish, y2, stU0, stU1, layout.stair.back, layout.stair.front);
        if (storeyStyle) furnishUpstairs(furnish, storeyStyle, y2, { bed: bedColor, rug: rugColor, sofa: sofaColor }, pick);
      }
    }
  }

  if (wing) {
    const wingFrontOp = lot.style === 'duplex' ? mainDoorOp : null;
    shellMass(
      wing,
      wing.height - RESIDENCE_INTERIOR.slab,
      floorColor,
      floorY,
      lot.style === 'cottage' || lot.style === 'spanish',
      lot.style === 'duplex',
      false,
      false,
      wingFrontOp,
      undefined,
      false,
      false,
      null,
      lot.style === 'duplex' ? garagePassOp : null,
    );
    const uMid = (wing.u0 + wing.u1) * 0.5;
    const wMid = (wing.back + wing.front) * 0.5;
    put('lamps', uMid, wing.height - RESIDENCE_INTERIOR.slab - 0.14, wMid, 0.45, 0.08, 0.45, RES_VIEW.lampWarm);
  }

  if (main && wing) {
    const joinCeil = Math.min(layout.secondFloorY ?? main.height - RESIDENCE_INTERIOR.slab, wing.height - RESIDENCE_INTERIOR.slab);
    const joinRooms = (u: number, w: number, across: number, along: number): void => {
      put('matte', u, floorY, w, across, 0.05, along, floorColor);
      put('matte', u, joinCeil - 0.06, w, across, 0.06, along, RES_VIEW.ceiling);
    };
    if (lot.style === 'duplex') {
      const span = wing.front - wing.back - wt * 2, mid = (wing.back + wing.front) * 0.5, head = RES_VIEW.duplexOpening;
      put('matte', wing.u0, floorY, mid, wt * 2, 0.05, span, floorColor);
      put('matte', wing.u0, head - 0.03, mid, wt * 2 + 0.1, 0.06, span, RES_VIEW.wallCream);
      for (const [u, top] of [[wing.u0 + 0.04, wing.height - RESIDENCE_INTERIOR.slab], [wing.u0 - wt - 0.04, joinCeil]] as const) {
        put('matte', u, (head + top) * 0.5, mid, 0.06, top - head, span + 0.3, RES_VIEW.wallCream);
      }
      for (const side of [-1, 1]) put('matte', wing.u0, head * 0.5, mid + side * (span * 0.5 - 0.03), wt * 2 + 0.1, head, 0.06, RES_VIEW.wallCream);
    } else for (const room of upper ? [wing, upper] : [wing]) {
      joinRooms((room.u0 + room.u1) * 0.5, room.back, room.u1 - room.u0 - wt * 2, wt * 2);
      emitSideLiner(room.u0 + wt + 0.03, 1, room.back - wt, room.back + wt, floorY, joinCeil, null);
      emitSideLiner(room.u1 - wt - 0.03, -1, room.back - wt, room.back + wt, floorY, joinCeil, null);
    }
  }

  if (upper && lot.style === 'spanish') {
    shellMass(upper, upper.height - RESIDENCE_INTERIOR.slab, RES_VIEW.marble, floorY, true, false, false, false, mainDoorOp);
  }

  if (garage && layout.garage) {
    const gMid = (garage.u0 + garage.u1) * 0.5;
    const wMid = (garage.back + garage.front) * 0.5;
    const gOp: FrontOpening = { lo: gMid - layout.garage.width * 0.5, hi: gMid + layout.garage.width * 0.5, top: layout.garage.height };
    const garageFloorY = 0.05;
    shellMass(garage, garage.height - RESIDENCE_INTERIOR.slab, RES_VIEW.garageConcrete, garageFloorY, false, false, false, false, gOp, undefined, false, true, garagePassOp, null);
    furnishResidentialGarage(furnish, garage, garageFloorY + 0.025, hang);
    put('lamps', gMid, garage.height - RESIDENCE_INTERIOR.slab - 0.14, wMid, 1.5, 0.08, 0.24, RES_VIEW.lampCool, garageFloorY);
  }

  emitResidenceSteppedStairs(entry, boxes);
  const windows = roomWindows(residenceWindows(lot.style), walls, furniture, partitions);
  for (const piece of hung) {
    const [, u, y, w, sx, sy, sz] = piece;
    if (!windows.some((window) => coversWindow(window, { u, y, w, sx, sy, sz }))) put(...piece);
  }
  const panes = windows.map((window): WindowPane => {
    dressWindow(put, window, pick);
    const { wall, along, y, width, height, grid } = window, yaw = paneYaw(wall.face), side = wall.face === 'left' || wall.face === 'right';
    const plane = wall.surface + (wall.face === 'front' || wall.face === 'right' ? -1 : 1) * ROOM_WINDOWS.proud, u = (side ? plane : along) * flip * s, w = (side ? along : plane) * s;
    return { matrix: composePart(lot.x + u * cos + w * sin, y, lot.z - u * sin + w * cos, lot.yaw + yaw * flip, width * s, height, 1).clone(), grid, seed: lot.tone * 97 };
  });
  return { boxes, panes };
}

function buildApartmentElevators(lots: readonly ResidenceInterior[], geo: THREE.BoxGeometry): {
  readonly group: THREE.Group;
  readonly materials: THREE.Material[];
} {
  const group = new THREE.Group();
  group.name = 'Apartment elevator panels';
  const metalMat = interiorSurface(0xffffff, 0.32, 0.72, undefined, undefined, 'metal');
  const ledMat = interiorLamp(RES_VIEW.elevLed, 1.3);
  const metalItems: { matrix: THREE.Matrix4; color: number }[] = [];
  const ledItems: THREE.Matrix4[] = [];

  for (const item of lots) {
    for (const st of [item.lobbyElevPos, item.roofElevPos]) {
      if (!st) continue;
      const sin = Math.sin(st.yaw);
      const cos = Math.cos(st.yaw);
      const local = (u: number, y: number, v: number) => ({
        x: st.x + u * cos + v * sin,
        y: st.y + y,
        z: st.z - u * sin + v * cos,
      });
      const f = local(0, 1.15, -0.02);
      metalItems.push({ matrix: composePart(f.x, f.y, f.z, st.yaw, 1.56, 2.3, 0.14).clone(), color: RES_VIEW.darkMetal });
      for (const side of [-1, 1]) {
        const d = local(side * 0.34, 1.1, 0.04);
        metalItems.push({ matrix: composePart(d.x, d.y, d.z, st.yaw, 0.66, 2.18, 0.06).clone(), color: RES_VIEW.steel });
      }
      const btn = local(0.9, 1.15, 0.05);
      metalItems.push({ matrix: composePart(btn.x, btn.y, btn.z, st.yaw, 0.14, 0.24, 0.06).clone(), color: RES_VIEW.darkMetal });
      const led = local(0.9, 1.15, 0.08);
      ledItems.push(composePart(led.x, led.y, led.z, st.yaw, 0.055, 0.055, 0.03).clone());
    }
  }

  if (metalItems.length > 0) {
    const mesh = new THREE.InstancedMesh(geo, metalMat, metalItems.length);
    metalItems.forEach((item, i) => {
      mesh.setMatrixAt(i, item.matrix);
      mesh.setColorAt(i, tmpColor.setHex(item.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
  }
  if (ledItems.length > 0) {
    const leds = new THREE.InstancedMesh(geo, ledMat, ledItems.length);
    ledItems.forEach((m, i) => leds.setMatrixAt(i, m));
    leds.instanceMatrix.needsUpdate = true;
    group.add(leds);
  }
  return { group, materials: [metalMat, ledMat] };
}

export function buildResidenceInteriorViews(world: World): ResidenceInteriorViews {
  const group = new THREE.Group();
  group.name = 'Neighborhood residence interiors and doors';
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);

  const matteMat = interiorSurface(0xffffff, 0.84, 0.04, undefined, undefined, 'wall');
  const metalMat = interiorSurface(0xffffff, 0.38, 0.62, undefined, undefined, 'metal');
  const lampMat = interiorLamp(0xffffff, 1.05);
  const fabricGeo = furnitureGeometry('fabric'), joineryGeo = furnitureGeometry('joinery');
  const fabricMat = furnitureMaterial('fabric'), joineryMat = furnitureMaterial('joinery');
  const doorBodyMat = streetSided(interiorSurface(0xffffff, 0.66, 0.14, undefined, undefined, 'furniture'));
  const doorTrimMat = streetSided(interiorSurface(0xffffff, 0.44, 0.45, undefined, undefined, 'metal'));
  const doorGlassMat = interiorGlass(0x9ab8be, 0.32);

  const batches: Record<ResBucket, THREE.InstancedMesh> = {
    matte: makeBatch('Residence interior matte', boxGeo, matteMat, RES_VIEW.maxMatte),
    metal: makeBatch('Residence interior metal', boxGeo, metalMat, RES_VIEW.maxMetal),
    lamps: makeBatch('Residence interior lamps', boxGeo, lampMat, RES_VIEW.maxLamps),
    fabric: makeBatch('Residence interior upholstery', fabricGeo, fabricMat, RES_VIEW.maxFabric),
    joinery: makeBatch('Residence interior joinery', joineryGeo, joineryMat, RES_VIEW.maxJoinery),
  };
  for (const batch of Object.values(batches)) group.add(batch);

  const glazing = buildRoomWindowPanes();
  group.add(glazing.mesh);

  const elevs = buildApartmentElevators(world.residenceInteriors.lots, boxGeo);
  group.add(elevs.group);

  const houses: PlacedHouse[] = [];
  const doorEntries: HouseDoorEntry[] = [];
  const lamps: InteriorLampAnchor[] = [];

  for (const item of world.residenceInteriors.lots) {
    houses.push({ cx: item.lot.x, cz: item.lot.z, ...buildHouseBoxes(item, lamps) });
    const look = RESIDENCE_LOOKS[item.lot.style];
    const accent = look.accents[Math.floor(item.lot.tone * look.accents.length)] ?? look.accents[0] ?? 0x5c4636;
    const fId = world.doors.byTag.get(item.frontDoorTag);
    const fDef = fId !== undefined ? world.doors.defs[fId] : undefined;
    if (fDef) doorEntries.push({ def: fDef, bodyColor: accent, trimColor: RES_VIEW.brass, hasWindow: true, outside: true });
    if (item.garageDoorTag) {
      const gId = world.doors.byTag.get(item.garageDoorTag);
      const gDef = gId !== undefined ? world.doors.defs[gId] : undefined;
      if (gDef) doorEntries.push({ def: gDef, bodyColor: item.lot.style === 'colonial' ? 0xf1ede2 : accent, trimColor: RES_VIEW.darkMetal, hasWindow: false, outside: true });
    }
    for (const intTag of item.interiorDoorTags) {
      const iId = world.doors.byTag.get(intTag);
      const iDef = iId !== undefined ? world.doors.defs[iId] : undefined;
      if (iDef) doorEntries.push({ def: iDef, bodyColor: RES_VIEW.woodDark, trimColor: RES_VIEW.brass, hasWindow: false, outside: false });
    }
  }

  const bodySides = streetSides(boxGeo, doorEntries.length * 2), trimSides = streetSides(boxGeo, doorEntries.length * 4);
  const doorBody = makeBatch('Residence door bodies', bodySides.geometry, doorBodyMat, Math.max(1, doorEntries.length * 2));
  const doorTrim = makeBatch('Residence door trim', trimSides.geometry, doorTrimMat, Math.max(1, doorEntries.length * 4));
  const doorGlass = makeBatch('Residence door glass', boxGeo, doorGlassMat, Math.max(1, world.residenceInteriors.lots.length));
  group.add(doorBody, doorTrim, doorGlass);

  let lastRoomX = Infinity;
  let lastRoomZ = Infinity;
  let lastDoorX = Infinity;
  let lastDoorZ = Infinity;
  let lastDoorVersion = -1;
  const nearDoors: HouseDoorEntry[] = [];
  const nearOpens: number[] = [];

  const updateDoors = (x: number, z: number): void => {
    const moved = (x - lastDoorX) ** 2 + (z - lastDoorZ) ** 2 > RES_VIEW.refreshMetres ** 2;
    const versionChanged = world.doors.version !== lastDoorVersion;
    if (!moved && !versionChanged) return;
    if (moved) {
      lastDoorX = x;
      lastDoorZ = z;
      nearDoors.length = 0;
      nearOpens.length = 0;
      const r2 = (RES_VIEW.doorReach + RES_VIEW.refreshMetres) ** 2;
      for (const entry of doorEntries) {
        if ((entry.def.x - x) ** 2 + (entry.def.z - z) ** 2 < r2) {
          nearDoors.push(entry);
          nearOpens.push(-2);
        }
      }
    } else {
      let anyChanged = false;
      for (let i = 0; i < nearDoors.length; i++) {
        const entry = nearDoors[i];
        if (!entry) continue;
        const st = world.doors.states[entry.def.id];
        const key = st?.shattered ? -3 : (st?.open ?? 0) * (st?.swingSign ?? entry.def.swingDir);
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
      const entry = nearDoors[i];
      if (!entry) continue;
      const { def, bodyColor, trimColor, hasWindow, outside } = entry, outward = outside ? def.yaw : null;
      const st = world.doors.states[def.id];
      if (st?.shattered) {
        nearOpens[i] = -3;
        const sin = Math.sin(def.yaw);
        const cos = Math.cos(def.yaw);
        if (trimCount < doorTrim.instanceMatrix.count) {
          doorTrim.setMatrixAt(trimCount, composePart(def.x, def.y + def.height - 0.04, def.z, def.yaw, def.width, 0.08, def.thickness));
          doorTrim.setColorAt(trimCount, tmpColor.setHex(trimColor));
          trimSides.set(trimCount, outward);
          trimCount++;
        }
        for (const side of [-1, 1]) {
          if (trimCount >= doorTrim.instanceMatrix.count) break;
          const su = side * (def.width * 0.5 - 0.035);
          doorTrim.setMatrixAt(trimCount, composePart(def.x + su * cos, def.y + def.height * 0.5, def.z - su * sin, def.yaw, 0.07, def.height, def.thickness));
          doorTrim.setColorAt(trimCount, tmpColor.setHex(trimColor));
          trimSides.set(trimCount, outward);
          trimCount++;
        }
        continue;
      }
      const open = st?.open ?? 0;
      const swingSign = st?.swingSign ?? def.swingDir;
      nearOpens[i] = open * swingSign;
      const eased = smoothstep(0, 1, open);

      if (def.kind === 'rollup') {
        if (eased >= DOOR_SPEC.rollupClearFraction) continue;
        const h = Math.max(0.08, def.height * (1 - eased));
        const cy = def.y + def.height - h * 0.5;
        if (bodyCount < doorBody.instanceMatrix.count) {
          doorBody.setMatrixAt(bodyCount, composePart(def.x, cy, def.z, def.yaw, def.width, h, def.thickness * 0.8));
          doorBody.setColorAt(bodyCount, tmpColor.setHex(bodyColor));
          bodySides.set(bodyCount, outward);
          bodyCount++;
        }
        for (const frac of [0.25, 0.5, 0.75]) {
          if (trimCount >= doorTrim.instanceMatrix.count) break;
          const ry = def.y + def.height - h * frac;
          doorTrim.setMatrixAt(trimCount, composePart(def.x, ry, def.z, def.yaw, def.width + 0.02, 0.03, def.thickness));
          doorTrim.setColorAt(trimCount, tmpColor.setHex(trimColor));
          trimSides.set(trimCount, outward);
          trimCount++;
        }
      } else {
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

        if (bodyCount < doorBody.instanceMatrix.count) {
          doorBody.setMatrixAt(bodyCount, composePart(cx, def.y + def.height * 0.5, cz, leafYaw, def.width, def.height, def.thickness * 0.75));
          doorBody.setColorAt(bodyCount, tmpColor.setHex(bodyColor));
          bodySides.set(bodyCount, outward);
          bodyCount++;
        }
        if (hasWindow && glassCount < doorGlass.instanceMatrix.count) {
          doorGlass.setMatrixAt(glassCount, composePart(cx, def.y + def.height * 0.72, cz, leafYaw, def.width * 0.52, def.height * 0.22, def.thickness * 0.92));
          doorGlass.setColorAt(glassCount, tmpColor.setHex(0xffffff));
          glassCount++;
        }
        if (trimCount < doorTrim.instanceMatrix.count) {
          const hu = -def.hingeSide * (def.width * 0.5 - 0.14);
          doorTrim.setMatrixAt(trimCount, composePart(cx + hu * lCos, def.y + 1.0, cz - hu * lSin, leafYaw, 0.05, 0.16, def.thickness * 1.4));
          doorTrim.setColorAt(trimCount, tmpColor.setHex(trimColor));
          trimSides.set(trimCount, outward);
          trimCount++;
        }
      }
    }

    uploadBatch(doorBody, bodyCount);
    uploadBatch(doorTrim, trimCount);
    bodySides.upload(bodyCount);
    trimSides.upload(trimCount);
    uploadBatch(doorGlass, glassCount);
  };

  return {
    group,
    lamps,
    update(x, z) {
      updateDoors(x, z);
      if ((x - lastRoomX) ** 2 + (z - lastRoomZ) ** 2 < RES_VIEW.refreshMetres ** 2) return;
      lastRoomX = x;
      lastRoomZ = z;
      const counts: Record<ResBucket, number> = { matte: 0, metal: 0, lamps: 0, fabric: 0, joinery: 0 };
      const r2 = RES_VIEW.roomReach ** 2;
      const near: { house: PlacedHouse; d2: number }[] = [];
      for (const house of houses) {
        const d2 = (house.cx - x) ** 2 + (house.cz - z) ** 2;
        if (d2 < r2) near.push({ house, d2 });
      }
      near.sort((a, b) => a.d2 - b.d2);
      for (const { house } of near) {
        for (const box of house.boxes) {
          const mesh = batches[box.bucket];
          const idx = counts[box.bucket];
          if (idx >= mesh.instanceMatrix.count) continue;
          mesh.setMatrixAt(idx, box.matrix);
          mesh.setColorAt(idx, tmpColor.setHex(box.color));
          counts[box.bucket] = idx + 1;
        }
      }
      glazing.show(near.flatMap(({ house }) => house.panes));
      uploadBatch(batches.matte, counts.matte);
      uploadBatch(batches.metal, counts.metal);
      uploadBatch(batches.lamps, counts.lamps);
      uploadBatch(batches.fabric, counts.fabric);
      uploadBatch(batches.joinery, counts.joinery);
    },
    dispose() {
      glazing.dispose();
      boxGeo.dispose();
      matteMat.dispose();
      metalMat.dispose();
      lampMat.dispose();
      for (const part of [fabricGeo, joineryGeo, fabricMat, joineryMat]) part.dispose();
      bodySides.geometry.dispose();
      trimSides.geometry.dispose();
      doorBodyMat.dispose();
      doorTrimMat.dispose();
      doorGlassMat.dispose();
      for (const m of elevs.materials) m.dispose();
    },
  };
}
