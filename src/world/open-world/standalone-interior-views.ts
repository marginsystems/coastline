import * as THREE from 'three';
import { byContour, celled } from '../../render/contour.ts';
import { GARAGE_INTERIOR, type GarageInteriorLayout } from '../../../sim/world/garage-interior.ts';
import type { SlopedRamp } from '../../../sim/world/roof-geometry.ts';
import { STANDALONE_SPEC, type StandaloneInterior, type StandaloneKind } from '../../../sim/world/standalone-interiors.ts';
import type { BuildingSolid } from '../../../sim/world/storefront.ts';
import type { World } from '../../../sim/world/world.ts';
import { furnishGarage, furnishWarehouse } from './industrial-furniture.ts';
import { furnishedFixture } from './instance-views.ts';
import { buildRoomBatches, standingOf, type BatchedRoom, type RoomBox } from './interior-batches.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { lightsRoom, type InteriorLampAnchor } from './interior-lights.ts';
import { interiorGlass, interiorLamp, interiorSurface } from './interior-materials.ts';
import type { FittingPut } from './interior-put.ts';
import { furnishAbandoned, furnishBrickShop, furnishCafe } from './standalone-furniture.ts';
import { streetShell } from './street-building-shells.ts';

export interface BoxItem {
  readonly matrix: THREE.Matrix4;
  readonly color: number;
}

export interface StandaloneInteriorViews {
  readonly group: THREE.Group;
  readonly lamps: readonly InteriorLampAnchor[];
  update(x: number, z: number): void;
  dispose(): void;
}

const STANDALONE_LOOK = {
  garageFloor: 0x6f7476,
  garageWall: 0xc2c5be,
  garageCeiling: 0xd6d9d4,
  hazardTrim: 0x454a4c,
  hazardYellow: 0xe3b12c,
  steel: 0x454d52,
  wood: 0x7c5a3d,
  woodLight: 0xb58d60,
  warehouseFloor: 0x7a7c78,
  warehouseWall: 0xa4a9a6,
  cafeFloor: 0xc8bca8,
  cafeWall: 0xded5c5,
  cafeBaseboard: 0x5c4738,
  brickInner: 0xd8cdb9,
  abandonedOuter: 0x7c7b73,
  abandonedInner: 0x696860,
  lampWarm: 0xffebd0,
  lampCool: 0xf4f9ff,
} as const;

export const STANDALONE_VIEW = {
  roomReach: 64,
  refreshMetres: 8,
  capacity: { matte: 9000, tile: 40, metal: 6000, glass: 800, lamps: 400, fabric: 800, joinery: 9000, round: 4000, cone: 120, ring: 600, ball: 1200, spines: 200, goods: 400 },
} as const;

const FURNISH: Readonly<Record<StandaloneKind, (put: FittingPut, st: StandaloneInterior) => void>> = {
  warehouse: furnishWarehouse,
  cafe: furnishCafe,
  'brick-shop': furnishBrickShop,
  abandoned: furnishAbandoned,
};

export function furnishedRoom(spot: { readonly x: number; readonly z: number; readonly yaw: number }, middle: number, furnish: (put: FittingPut) => void): BatchedRoom {
  const cos = Math.cos(spot.yaw), sin = Math.sin(spot.yaw);
  return {
    cx: spot.x + middle * sin,
    cz: spot.z + middle * cos,
    build() {
      const boxes: RoomBox[] = [], turn = new THREE.Quaternion(), angles = new THREE.Euler();
      furnish((bucket, u, y, v, w, h, d, color, extra) => {
        const { yaw = 0, pitch = 0 } = typeof extra === 'object' ? extra : {};
        boxes.push({
          bucket,
          matrix: new THREE.Matrix4().compose(new THREE.Vector3(spot.x + u * cos + v * sin, y, spot.z - u * sin + v * cos), turn.setFromEuler(angles.set(pitch, spot.yaw + yaw, 0, 'YXZ')), new THREE.Vector3(w, h, d)),
          color,
        });
      });
      return boxes;
    },
  };
}

export interface FurnishedBuilding {
  readonly name: string;
  readonly plan: Pick<StandaloneInterior, 'x' | 'z' | 'height' | 'shell' | 'solids' | 'doors'>;
  readonly room: BatchedRoom;
}

export function standaloneRooms(world: Pick<World, 'garageInteriors' | 'standaloneInteriors'>): readonly FurnishedBuilding[] {
  return [
    ...[...world.garageInteriors.values()].map((plan, index) => ({ name: 'garage', plan, room: furnishedRoom(plan, -plan.depth / 2, (put) => furnishGarage(put, plan, index * 7 + 3)) })),
    ...[...world.standaloneInteriors.values()].map((plan) => ({ name: plan.kind, plan, room: furnishedRoom(plan, 0, (put) => FURNISH[plan.kind](put, plan)) })),
  ];
}

export function structureMeshes(all: readonly BoxItem[], material: THREE.Material, name: string): THREE.InstancedMesh[] {
  const color = new THREE.Color();
  return byContour(all, ({ matrix }) => standingOf(matrix)).map(({ cells, items }) => {
    const mesh = new THREE.InstancedMesh(celled(new THREE.BoxGeometry(), cells), material, items.length);
    items.forEach((item, i) => {
      mesh.setMatrixAt(i, item.matrix);
      mesh.setColorAt(i, color.setHex(item.color));
    });
    mesh.name = name;
    mesh.receiveShadow = true;
    return furnishedFixture(mesh);
  });
}

export interface StandaloneStructures {
  readonly matte: readonly BoxItem[];
  readonly industrial: readonly BoxItem[];
  readonly metal: readonly BoxItem[];
  readonly lamps: readonly BoxItem[];
  readonly glass: readonly BoxItem[];
  readonly frames: readonly BoxItem[];
  readonly lampAnchors: readonly InteriorLampAnchor[];
}

export function standaloneStructures(world: Pick<World, 'garageInteriors' | 'standaloneInteriors'>): StandaloneStructures {
  const matte: BoxItem[] = [];
  const industrial: BoxItem[] = [];
  const metal: BoxItem[] = [];
  const lamps: BoxItem[] = [];
  const glass: BoxItem[] = [];
  const frames: BoxItem[] = [];
  const lampAnchors: InteriorLampAnchor[] = [];

  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scl = new THREE.Vector3();

  const pushBox = (
    list: BoxItem[],
    x: number,
    y: number,
    z: number,
    yaw: number,
    w: number,
    h: number,
    d: number,
    color: number,
    pitch = 0,
    lampFloorY = 0.04,
  ): void => {
    if (w <= 0.005 || h <= 0.005 || d <= 0.005) return;
    pos.set(x, y, z);
    euler.set(pitch, yaw, 0, 'YXZ');
    quat.setFromEuler(euler);
    scl.set(w, h, d);
    list.push({ matrix: new THREE.Matrix4().compose(pos, quat, scl), color });
    if (list === lamps && lightsRoom(w, d)) {
      lampAnchors.push({ x, y, z, floorY: lampFloorY, color, intensity: color === STANDALONE_LOOK.lampCool ? 1.05 : 1.0 });
    }
  };

  const pushSolid = (list: BoxItem[], s: BuildingSolid, color: number): void => {
    pushBox(list, (s.minX + s.maxX) * 0.5, (s.minY + s.maxY) * 0.5, (s.minZ + s.maxZ) * 0.5, 0, s.maxX - s.minX, s.maxY - s.minY, s.maxZ - s.minZ, color);
  };

  const emitSteppedStair = (r: SlopedRamp, treadList: BoxItem[], treadCol: number, railCol: number): void => {
    const steps = 14;
    const stepRise = r.height / steps;
    const stepRun = r.length / steps;
    for (let i = 0; i < steps; i++) {
      const along = ((i + 0.5) / steps - 0.5) * r.length;
      const sx = r.x + along * r.sin;
      const sz = r.z + along * r.cos;
      const sy = r.baseY + (i + 1) * stepRise - 0.03;
      pushBox(treadList, sx, sy, sz, r.yaw, r.width, 0.06, stepRun + 0.04, treadCol);
    }
    const pitch = Math.atan2(r.height, r.length);
    const len = Math.hypot(r.length, r.height);
    for (const side of [-1, 1]) {
      const off = side * (r.width * 0.5 + 0.03);
      const ux = off * r.cos;
      const uz = -off * r.sin;
      pushBox(metal, r.x + ux, r.baseY + r.height * 0.5 - 0.06, r.z + uz, r.yaw, 0.06, 0.2, len, railCol, -pitch);
      pushBox(metal, r.x + ux, r.baseY + r.height * 0.5 + 0.9, r.z + uz, r.yaw, 0.045, 0.045, len, railCol, -pitch);
      for (const pf of [-0.42, 0, 0.42]) {
        pushBox(metal, r.x + ux + pf * r.length * r.sin, r.baseY + (pf + 0.5) * r.height + 0.45, r.z + uz + pf * r.length * r.cos, r.yaw, 0.035, 0.9, 0.035, railCol);
      }
    }
  };

  const addGarage = (g: GarageInteriorLayout): void => {
    const nx = Math.sin(g.yaw);
    const nz = Math.cos(g.yaw);
    const place = (list: BoxItem[], u: number, y: number, v: number, w: number, h: number, d: number, color: number): void => {
      pushBox(list, g.x + u * nz + v * nx, y, g.z - u * nx + v * nz, g.yaw, w, h, d, color);
    };
    const innerW = g.span - GARAGE_INTERIOR.wall * 2;
    const innerD = g.depth - GARAGE_INTERIOR.wall - GARAGE_INTERIOR.recess;
    const midV = -(g.depth - GARAGE_INTERIOR.wall + GARAGE_INTERIOR.recess) * 0.5;
    const ceilY = g.height - 0.36;
    place(industrial, 0, 0.04, midV, innerW, 0.08, innerD, STANDALONE_LOOK.garageFloor);
    place(industrial, 0, ceilY, midV, innerW, 0.08, innerD, STANDALONE_LOOK.garageCeiling);
    place(industrial, 0, ceilY * 0.5, -g.depth + GARAGE_INTERIOR.wall + 0.04, innerW, ceilY - 0.08, 0.08, STANDALONE_LOOK.garageWall);
    place(industrial, -innerW * 0.5 + 0.04, ceilY * 0.5, midV, 0.08, ceilY - 0.08, innerD, STANDALONE_LOOK.garageWall);
    place(industrial, innerW * 0.5 - 0.04, ceilY * 0.5, midV, 0.08, ceilY - 0.08, innerD, STANDALONE_LOOK.garageWall);
    place(industrial, 0, 0.12, -g.depth + GARAGE_INTERIOR.wall + 0.09, innerW, 0.16, 0.03, STANDALONE_LOOK.hazardTrim);
    place(industrial, -innerW * 0.5 + 0.09, 0.12, midV, 0.03, 0.16, innerD, STANDALONE_LOOK.hazardTrim);
    place(industrial, innerW * 0.5 - 0.09, 0.12, midV, 0.03, 0.16, innerD, STANDALONE_LOOK.hazardTrim);

    for (const tv of [-3.6, -7.8, -12.0]) {
      if (-tv < g.depth - 1.2) {
        place(metal, 0, ceilY - 0.24, tv, innerW - 0.2, 0.22, 0.18, STANDALONE_LOOK.steel);
      }
    }
    for (const side of [-1, 1]) {
      place(matte, side * 4.2, 0.085, midV, 0.14, 0.015, innerD - 1.4, STANDALONE_LOOK.hazardYellow);
    }

    const half = g.span * 0.5;
    const innerHalf = innerW * 0.5;
    const bayHalf = GARAGE_INTERIOR.bayWidth * 0.5;
    const pier = (g.span - GARAGE_INTERIOR.bayWidth) * 0.5;
    const serviceCenter = -(GARAGE_INTERIOR.bayWidth + pier) * 0.5;
    const sLo = Math.max(-half + GARAGE_INTERIOR.wall + 0.1, serviceCenter - GARAGE_INTERIOR.serviceWidth * 0.5);
    const sHi = Math.min(-bayHalf - 0.15, serviceCenter + GARAGE_INTERIOR.serviceWidth * 0.5);
    const bayHead = GARAGE_INTERIOR.sillY + GARAGE_INTERIOR.bayHeight;
    const servHead = GARAGE_INTERIOR.sillY + GARAGE_INTERIOR.serviceHeight;
    const frontV = -GARAGE_INTERIOR.recess - 0.04;
    if (ceilY > bayHead + 0.05) {
      place(industrial, 0, (bayHead + ceilY) * 0.5, frontV, innerW, ceilY - bayHead, 0.08, STANDALONE_LOOK.garageWall);
    }
    if (innerHalf > bayHalf + 0.05) {
      place(industrial, (bayHalf + innerHalf) * 0.5, bayHead * 0.5, frontV, innerHalf - bayHalf, bayHead, 0.08, STANDALONE_LOOK.garageWall);
    }
    if (sLo > -innerHalf + 0.05) {
      place(industrial, (-innerHalf + sLo) * 0.5, bayHead * 0.5, frontV, sLo + innerHalf, bayHead, 0.08, STANDALONE_LOOK.garageWall);
    }
    if (-bayHalf > sHi + 0.05) {
      place(industrial, (sHi - bayHalf) * 0.5, bayHead * 0.5, frontV, -bayHalf - sHi, bayHead, 0.08, STANDALONE_LOOK.garageWall);
    }
    if (bayHead > servHead + 0.05 && sHi > sLo + 0.05) {
      place(industrial, (sLo + sHi) * 0.5, (servHead + bayHead) * 0.5, frontV, sHi - sLo, bayHead - servHead, 0.08, STANDALONE_LOOK.garageWall);
    }

    for (const u of [-3.4, 0, 3.4]) {
      for (const v of [-4.2, -9.8, -14.2]) {
        if (-v < g.depth - 1) place(lamps, u, g.height - 0.48, v, 0.36, 0.1, 1.8, STANDALONE_LOOK.lampCool);
      }
    }
  };

  for (const g of world.garageInteriors.values()) addGarage(g);

  const addStandalone = (st: StandaloneInterior): void => {
    const c = Math.cos(st.yaw);
    const s = Math.sin(st.yaw);
    const place = (list: BoxItem[], u: number, y: number, v: number, w: number, h: number, d: number, color: number, pitch = 0, lampFloorY = 0.04): void => {
      pushBox(list, st.x + u * c + v * s, y, st.z - u * s + v * c, st.yaw, w, h, d, color, pitch, lampFloorY);
    };
    const hw = st.width * 0.5;
    const hd = st.depth * 0.5;
    const innerW = st.width - STANDALONE_SPEC.wall * 2;
    const innerD = st.depth - STANDALONE_SPEC.wall * 2;
    const innerHalfW = innerW * 0.5;

    if (st.kind === 'warehouse') {
      const ceilY = st.height - 0.3;
      const frontZ = hd - STANDALONE_SPEC.wall - 0.04;
      place(industrial, 0, 0.04, 0, innerW, 0.08, innerD, STANDALONE_LOOK.warehouseFloor);
      place(industrial, 0, ceilY, 0, innerW, 0.08, innerD, STANDALONE_LOOK.garageCeiling);
      place(industrial, 0, ceilY * 0.5, -hd + STANDALONE_SPEC.wall + 0.04, innerW, ceilY - 0.1, 0.08, STANDALONE_LOOK.warehouseWall);
      place(industrial, -innerHalfW + 0.04, ceilY * 0.5, 0, 0.08, ceilY - 0.1, innerD, STANDALONE_LOOK.warehouseWall);
      place(industrial, innerHalfW - 0.04, ceilY * 0.5, 0, 0.08, ceilY - 0.1, innerD, STANDALONE_LOOK.warehouseWall);
      for (const tv of [-hd * 0.48, 0, hd * 0.48]) {
        place(metal, 0, ceilY - 0.35, tv, innerW - 0.2, 0.32, 0.22, STANDALONE_LOOK.steel);
      }

      const bayW = Math.min(STANDALONE_SPEC.warehouseBayWidth, st.width * 0.42);
      const bayLo = -bayW * 0.5;
      const bayHi = bayW * 0.5;
      const sideU = Math.min(hw - STANDALONE_SPEC.wall - 0.9, bayHi + 2.2);
      const sLo = sideU - STANDALONE_SPEC.warehouseDoorWidth * 0.5;
      const sHi = sideU + STANDALONE_SPEC.warehouseDoorWidth * 0.5;
      const hasSide = sHi < hw - STANDALONE_SPEC.wall - 0.25 && sLo > bayHi + 0.4;
      if (bayLo > -innerHalfW + 0.05) {
        place(industrial, (-innerHalfW + bayLo) * 0.5, ceilY * 0.5, frontZ, bayLo + innerHalfW, ceilY - 0.1, 0.08, STANDALONE_LOOK.warehouseWall);
      }
      if (ceilY > STANDALONE_SPEC.warehouseBayHeight + 0.05) {
        place(industrial, 0, (STANDALONE_SPEC.warehouseBayHeight + ceilY) * 0.5, frontZ, bayW, ceilY - STANDALONE_SPEC.warehouseBayHeight, 0.08, STANDALONE_LOOK.warehouseWall);
      }
      if (hasSide) {
        if (sLo > bayHi + 0.05) {
          place(industrial, (bayHi + sLo) * 0.5, ceilY * 0.5, frontZ, sLo - bayHi, ceilY - 0.1, 0.08, STANDALONE_LOOK.warehouseWall);
        }
        if (ceilY > STANDALONE_SPEC.warehouseDoorHeight + 0.05) {
          place(industrial, (sLo + sHi) * 0.5, (STANDALONE_SPEC.warehouseDoorHeight + ceilY) * 0.5, frontZ, sHi - sLo, ceilY - STANDALONE_SPEC.warehouseDoorHeight, 0.08, STANDALONE_LOOK.warehouseWall);
        }
        if (innerHalfW > sHi + 0.05) {
          place(industrial, (sHi + innerHalfW) * 0.5, ceilY * 0.5, frontZ, innerHalfW - sHi, ceilY - 0.1, 0.08, STANDALONE_LOOK.warehouseWall);
        }
      } else if (innerHalfW > bayHi + 0.05) {
        place(industrial, (bayHi + innerHalfW) * 0.5, ceilY * 0.5, frontZ, innerHalfW - bayHi, ceilY - 0.1, 0.08, STANDALONE_LOOK.warehouseWall);
      }

      for (const u of [-hw * 0.4, 0, hw * 0.4]) {
        for (const v of [-hd * 0.45, 0, hd * 0.45]) {
          place(lamps, u, st.height - 0.44, v, 0.6, 0.14, 1.4, STANDALONE_LOOK.lampCool);
        }
      }
      return;
    }

    if (st.kind === 'cafe') {
      const ceilY = st.height - 0.3;
      const frontZ = hd - STANDALONE_SPEC.wall - 0.04;
      place(matte, 0, 0.04, 0, innerW, 0.08, innerD, STANDALONE_LOOK.cafeFloor);
      place(matte, 0, ceilY, 0, innerW, 0.08, innerD, STANDALONE_LOOK.garageCeiling);
      place(matte, -innerHalfW + 0.04, ceilY * 0.5, 0, 0.08, ceilY - 0.1, innerD, STANDALONE_LOOK.cafeWall);
      place(matte, innerHalfW - 0.04, ceilY * 0.5, 0, 0.08, ceilY - 0.1, innerD, STANDALONE_LOOK.cafeWall);
      place(matte, -innerHalfW + 0.09, 0.12, 0, 0.03, 0.14, innerD, STANDALONE_LOOK.cafeBaseboard);
      place(matte, innerHalfW - 0.09, 0.12, 0, 0.03, 0.14, innerD, STANDALONE_LOOK.cafeBaseboard);

      const rearHalf = STANDALONE_SPEC.cafeRearDoorWidth * 0.5;
      const rearFlank = Math.max(0, innerW * 0.5 - rearHalf);
      const backZ = -hd + STANDALONE_SPEC.wall + 0.04;
      if (rearFlank > 0.05) {
        for (const side of [-1, 1]) {
          place(matte, side * (rearHalf + rearFlank * 0.5), ceilY * 0.5, backZ, rearFlank, ceilY - 0.1, 0.08, STANDALONE_LOOK.cafeWall);
          place(matte, side * (rearHalf + rearFlank * 0.5), 0.12, backZ + 0.05, rearFlank, 0.14, 0.03, STANDALONE_LOOK.cafeBaseboard);
        }
      }
      const rearLintel = ceilY - STANDALONE_SPEC.cafeRearDoorHeight;
      if (rearLintel > 0.05) {
        place(matte, 0, STANDALONE_SPEC.cafeRearDoorHeight + rearLintel * 0.5, backZ, STANDALONE_SPEC.cafeRearDoorWidth, rearLintel, 0.08, STANDALONE_LOOK.cafeWall);
      }

      const frontHalf = STANDALONE_SPEC.cafeFrontDoorWidth * 0.5;
      const frontLintel = ceilY - STANDALONE_SPEC.cafeFrontDoorHeight;
      if (frontLintel > 0.05) {
        place(matte, 0, STANDALONE_SPEC.cafeFrontDoorHeight + frontLintel * 0.5, frontZ, STANDALONE_SPEC.cafeFrontDoorWidth, frontLintel, 0.08, STANDALONE_LOOK.cafeWall);
      }
      const frontFlank = Math.max(0, innerHalfW - frontHalf);
      if (frontFlank > 0.05) {
        for (const side of [-1, 1]) {
          const fu = side * (frontHalf + frontFlank * 0.5);
          place(matte, fu, STANDALONE_SPEC.cafeWindowSill * 0.5, frontZ, frontFlank, STANDALONE_SPEC.cafeWindowSill, 0.08, STANDALONE_LOOK.cafeWall);
          place(matte, fu, 0.12, frontZ - 0.05, frontFlank, 0.14, 0.03, STANDALONE_LOOK.cafeBaseboard);
          const headH = ceilY - STANDALONE_SPEC.cafeWindowHead;
          if (headH > 0.05) {
            place(matte, fu, STANDALONE_SPEC.cafeWindowHead + headH * 0.5, frontZ, frontFlank, headH, 0.08, STANDALONE_LOOK.cafeWall);
          }
        }
      }

      for (let slat = -3; slat <= 3; slat++) {
        place(matte, -innerHalfW + 0.12, 1.06 + (ceilY - 1.2) * 0.5, slat * 0.45, 0.04, ceilY - 1.3, 0.12, STANDALONE_LOOK.wood);
      }

      const winHalf = STANDALONE_SPEC.cafeFrontDoorWidth * 0.5;
      const winW = Math.max(0.4, hw - winHalf - 0.1);
      for (const side of [-1, 1]) {
        place(glass, side * (winHalf + winW * 0.5), (STANDALONE_SPEC.cafeWindowSill + STANDALONE_SPEC.cafeWindowHead) * 0.5, hd - 0.06, winW, STANDALONE_SPEC.cafeWindowHead - STANDALONE_SPEC.cafeWindowSill, 0.04, 0x98b7bd);
      }
      for (const u of [-hw * 0.45, 0, hw * 0.45]) place(lamps, u, ceilY - 0.07, 0, 0.42, 0.05, 0.42, STANDALONE_LOOK.lampWarm);
      return;
    }

    const shell = streetShell(st);
    for (const { u, y, v, width, height, depth, colour } of shell?.trim ?? []) place(frames, u, y, v, width, height, depth, colour);
    if (st.kind === 'brick-shop') {
      for (const solid of shell?.lining ?? []) pushSolid(matte, solid, STANDALONE_LOOK.brickInner);
      place(matte, 0, 0.1, -0.5, st.width - 0.72, 0.06, st.depth - 1.4, STANDALONE_LOOK.cafeFloor);
      place(matte, 1.8, STANDALONE_SPEC.floorHeight + 0.03, -0.5, st.width - 2.3, 0.06, st.depth - 1.4, STANDALONE_LOOK.wood);
      place(lamps, 0, STANDALONE_SPEC.floorHeight - 0.34, -0.4, 1.6, 0.08, 0.3, STANDALONE_LOOK.lampWarm, 0, 0.1);
      place(lamps, 0.5, st.height - 0.38, -0.4, 1.6, 0.08, 0.3, STANDALONE_LOOK.lampWarm, 0, STANDALONE_SPEC.floorHeight);
      for (const r of st.ramps) emitSteppedStair(r, matte, STANDALONE_LOOK.woodLight, STANDALONE_LOOK.steel);
      return;
    }

    for (const solid of shell?.lining ?? []) pushSolid(industrial, solid, STANDALONE_LOOK.abandonedOuter);
    if (shell) place(industrial, 0, 0.05, shell.floor.v, shell.floor.width, 0.08, shell.floor.depth, STANDALONE_LOOK.abandonedInner);
    place(metal, 0, 2.1, -1.5, 0.56, 4.1, 0.56, STANDALONE_LOOK.steel);
    place(metal, 2.8, 2.1, 1.5, 0.56, 4.1, 0.56, STANDALONE_LOOK.steel);
    const abFloor2 = STANDALONE_SPEC.abandonedFloorY;
    for (const r of st.ramps) emitSteppedStair(r, industrial, STANDALONE_LOOK.abandonedInner, STANDALONE_LOOK.steel);
    place(lamps, 0, 4.05, 0, 1.2, 0.08, 0.28, STANDALONE_LOOK.lampCool, 0, 0.05);
    place(lamps, 0, st.height - 0.38, 0, 1.2, 0.08, 0.28, STANDALONE_LOOK.lampCool, 0, abFloor2);
  };

  for (const st of world.standaloneInteriors.values()) addStandalone(st);
  return { matte, industrial, metal, lamps, glass, frames, lampAnchors };
}

export function buildStandaloneInteriorViews(world: World): StandaloneInteriorViews {
  const group = new THREE.Group();
  group.name = 'Standalone building interiors';
  const { matte, industrial, metal, lamps, glass, frames, lampAnchors } = standaloneStructures(world);

  const batches = buildRoomBatches('Stand-alone furniture', standaloneRooms(world).map(({ room }) => room), STANDALONE_VIEW.capacity);
  group.add(...batches.meshes);
  let lastX = Number.POSITIVE_INFINITY;
  let lastZ = Number.POSITIVE_INFINITY;

  const matteMat = interiorSurface(0xffffff, 0.84, 0.04, undefined, undefined, 'wall');
  const industrialMat = interiorSurface(0xffffff, 0.84, 0.06, undefined, undefined, 'industrial');
  const metalMat = interiorSurface(0xffffff, 0.46, 0.58, undefined, undefined, 'metal');
  const lampMat = interiorLamp(0xfff1dc, 1.0);
  const glassMat = interiorGlass(0x98b7bd, 0.24);
  const frameMat = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.3 });

  group.add(...structureMeshes(matte, matteMat, 'Standalone warm interior structures and furnishings'));
  group.add(...structureMeshes(industrial, industrialMat, 'Standalone industrial interior structures'));
  group.add(...structureMeshes(metal, metalMat, 'Standalone interior lifts and metalwork'));
  group.add(...structureMeshes(lamps, lampMat, 'Standalone interior lighting'));
  group.add(...structureMeshes(glass, glassMat, 'Standalone interior glazing'));
  const doorFrames = structureMeshes(frames, frameMat, 'Street building door frames');
  for (const mesh of doorFrames) receiveBuildingSun(mesh);
  group.add(...doorFrames);

  return {
    group,
    lamps: lampAnchors,
    update(x, z) {
      if ((x - lastX) ** 2 + (z - lastZ) ** 2 < STANDALONE_VIEW.refreshMetres ** 2) return;
      lastX = x;
      lastZ = z;
      batches.fill(x, z, STANDALONE_VIEW.roomReach);
    },
    dispose() {
      batches.dispose();
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose();
      });
      matteMat.dispose();
      industrialMat.dispose();
      metalMat.dispose();
      lampMat.dispose();
      glassMat.dispose();
      frameMat.dispose();
    },
  };
}
