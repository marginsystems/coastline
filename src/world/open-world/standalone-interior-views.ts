import * as THREE from 'three';
import { GARAGE_INTERIOR, type GarageInteriorLayout } from '../../../sim/world/garage-interior.ts';
import { STANDALONE_SPEC, type StandaloneInterior } from '../../../sim/world/standalone-interiors.ts';
import type { BuildingSolid } from '../../../sim/world/storefront.ts';
import type { World } from '../../../sim/world/world.ts';
import type { InteriorLampAnchor } from './interior-lights.ts';
import { interiorGlass, interiorLamp, interiorSurface } from './interior-materials.ts';

interface BoxItem {
  readonly matrix: THREE.Matrix4;
  readonly color: number;
}

export interface StandaloneInteriorViews {
  readonly group: THREE.Group;
  readonly lamps: readonly InteriorLampAnchor[];
  dispose(): void;
}

const STANDALONE_LOOK = {
  garageFloor: 0x6f7476,
  garageWall: 0xc2c5be,
  garageCeiling: 0xd6d9d4,
  hazardTrim: 0x454a4c,
  liftRed: 0xb6332a,
  toolRed: 0xc43c2e,
  steel: 0x454d52,
  wood: 0x7c5a3d,
  crate: 0xa27e54,
  warehouseFloor: 0x7a7c78,
  warehouseWall: 0xa4a9a6,
  cafeFloor: 0xc8bca8,
  cafeWall: 0xded5c5,
  cafeBaseboard: 0x5c4738,
  cafeCounter: 0x5c4738,
  brickOuter: 0x8f4c3a,
  brickTrim: 0xd6cbb8,
  brickInner: 0xbda892,
  abandonedOuter: 0x7c7b73,
  abandonedInner: 0x696860,
  lampWarm: 0xffebd0,
  lampCool: 0xf4f9ff,
} as const;

function flushBatch(parent: THREE.Group, items: readonly BoxItem[], material: THREE.Material, name: string): void {
  if (items.length === 0) return;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, items.length);
  const c = new THREE.Color();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it) continue;
    mesh.setMatrixAt(i, it.matrix);
    c.setHex(it.color);
    mesh.setColorAt(i, c);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  parent.add(mesh);
}

export function buildStandaloneInteriorViews(world: World): StandaloneInteriorViews {
  const group = new THREE.Group();
  group.name = 'Standalone building interiors';

  const matte: BoxItem[] = [];
  const industrial: BoxItem[] = [];
  const metal: BoxItem[] = [];
  const lamps: BoxItem[] = [];
  const glass: BoxItem[] = [];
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
    if (list === lamps) {
      lampAnchors.push({ x, y, z, floorY: lampFloorY, color, intensity: color === STANDALONE_LOOK.lampCool ? 1.05 : 1.0 });
    }
  };

  const pushSolid = (list: BoxItem[], s: BuildingSolid, color: number): void => {
    pushBox(list, (s.minX + s.maxX) * 0.5, (s.minY + s.maxY) * 0.5, (s.minZ + s.maxZ) * 0.5, 0, s.maxX - s.minX, s.maxY - s.minY, s.maxZ - s.minZ, color);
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

    const lx = GARAGE_INTERIOR.liftX;
    const lz = GARAGE_INTERIOR.liftZ;
    place(metal, lx, 1.8, lz, 0.36, 3.6, 0.36, STANDALONE_LOOK.liftRed);
    place(metal, lx + 3.25, 1.8, lz, 0.36, 3.6, 0.36, STANDALONE_LOOK.liftRed);
    place(metal, lx + 1.625, 3.55, lz, 3.6, 0.22, 0.28, STANDALONE_LOOK.liftRed);
    for (const arm of [0.65, 2.6]) {
      place(metal, lx + arm, 0.22, lz, 0.28, 0.14, 2.4, STANDALONE_LOOK.steel);
    }
    place(metal, 0, 0.48, -g.depth + GARAGE_INTERIOR.wall + 0.44, GARAGE_INTERIOR.benchWidth, 0.9, 0.82, STANDALONE_LOOK.steel);
    place(matte, 0, 0.95, -g.depth + GARAGE_INTERIOR.wall + 0.44, GARAGE_INTERIOR.benchWidth + 0.1, 0.07, 0.88, STANDALONE_LOOK.wood);
    place(metal, innerW * 0.5 - 0.4, 0.68, -g.depth * 0.55, 0.68, 1.32, GARAGE_INTERIOR.chestWidth, STANDALONE_LOOK.toolRed);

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

      const rackD = Math.min(st.depth * 0.52, 8.5);
      for (const side of [-1, 1]) {
        const ru = side * (hw - STANDALONE_SPEC.wall - 1.0);
        for (const ry of [0.85, 1.75, 2.65]) {
          place(metal, ru, ry, 0, 1.15, 0.08, rackD, STANDALONE_LOOK.steel);
        }
        for (let rz = -rackD * 0.38; rz <= rackD * 0.39; rz += 1.6) {
          place(matte, ru, 0.45, rz, 0.96, 0.72, 1.05, STANDALONE_LOOK.crate);
          place(matte, ru, 1.32, rz, 0.92, 0.68, 0.98, STANDALONE_LOOK.wood);
        }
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

      place(matte, -hw + STANDALONE_SPEC.wall + 2.6, 0.54, 0.05, 3.6, 1.0, 0.88, STANDALONE_LOOK.cafeCounter);
      place(matte, -hw + STANDALONE_SPEC.wall + 2.6, 1.07, 0.05, 3.74, 0.07, 0.96, STANDALONE_LOOK.brickTrim);
      place(matte, hw - STANDALONE_SPEC.wall - 1.9, 0.4, -0.5, 1.35, 0.78, 1.35, STANDALONE_LOOK.wood);
      const winHalf = STANDALONE_SPEC.cafeFrontDoorWidth * 0.5;
      const winW = Math.max(0.4, hw - winHalf - 0.1);
      for (const side of [-1, 1]) {
        place(glass, side * (winHalf + winW * 0.5), (STANDALONE_SPEC.cafeWindowSill + STANDALONE_SPEC.cafeWindowHead) * 0.5, hd - 0.06, winW, STANDALONE_SPEC.cafeWindowHead - STANDALONE_SPEC.cafeWindowSill, 0.04, 0x98b7bd);
      }
      for (const u of [-hw * 0.45, 0, hw * 0.45]) {
        place(lamps, u, st.height - 0.42, 0, 0.42, 0.1, 0.42, STANDALONE_LOOK.lampWarm);
      }
      return;
    }

    if (st.kind === 'brick-shop') {
      for (const solid of st.shell) pushSolid(matte, solid, STANDALONE_LOOK.brickOuter);
      place(matte, 0, st.height + 0.14, 0, st.width + 0.34, 0.28, st.depth + 0.34, STANDALONE_LOOK.brickTrim);
      place(matte, 0, 0.1, -0.5, st.width - 0.72, 0.06, st.depth - 1.4, STANDALONE_LOOK.cafeFloor);
      place(matte, 1.8, STANDALONE_SPEC.floorHeight + 0.03, -0.5, st.width - 2.3, 0.06, st.depth - 1.4, STANDALONE_LOOK.wood);
      place(matte, 2.8, 0.58, -0.1, 2.8, 1.0, 2.9, STANDALONE_LOOK.cafeCounter);
      place(lamps, 0, STANDALONE_SPEC.floorHeight - 0.34, -0.4, 1.6, 0.08, 0.3, STANDALONE_LOOK.lampWarm, 0, 0.1);
      place(lamps, 0.5, st.height - 0.38, -0.4, 1.6, 0.08, 0.3, STANDALONE_LOOK.lampWarm, 0, STANDALONE_SPEC.floorHeight);
      for (const r of st.ramps) {
        const pitch = Math.atan2(r.height, r.length);
        const len = Math.hypot(r.length, r.height);
        pushBox(matte, r.x, r.baseY + r.height * 0.5, r.z, r.yaw, r.width, 0.18, len, STANDALONE_LOOK.wood, -pitch);
      }
      return;
    }

    for (const solid of st.shell) pushSolid(industrial, solid, STANDALONE_LOOK.abandonedOuter);
    place(industrial, 0, 0.05, 0, innerW, 0.08, innerD, STANDALONE_LOOK.abandonedInner);
    place(metal, 0, 2.1, -1.5, 0.56, 4.1, 0.56, STANDALONE_LOOK.steel);
    place(metal, 2.8, 2.1, 1.5, 0.56, 4.1, 0.56, STANDALONE_LOOK.steel);
    place(matte, -2.5, 0.5, 2.2, 1.2, 0.9, 1.2, STANDALONE_LOOK.crate);
    place(matte, 3.2, 0.45, -3.5, 1.4, 0.85, 1.1, STANDALONE_LOOK.crate);
    for (const r of st.ramps) {
      const pitch = Math.atan2(r.height, r.length);
      const len = Math.hypot(r.length, r.height);
      pushBox(industrial, r.x, r.baseY + r.height * 0.5, r.z, r.yaw, r.width, 0.2, len, STANDALONE_LOOK.abandonedInner, -pitch);
    }
    place(lamps, 0, 4.05, 0, 1.2, 0.08, 0.28, STANDALONE_LOOK.lampCool, 0, 0.05);
    place(lamps, 0, st.height - 0.38, 0, 1.2, 0.08, 0.28, STANDALONE_LOOK.lampCool, 0, 4.4);
  };

  for (const st of world.standaloneInteriors.values()) addStandalone(st);

  const matteMat = interiorSurface(0xffffff, 0.84, 0.04, undefined, undefined, 'wall');
  const industrialMat = interiorSurface(0xffffff, 0.84, 0.06, undefined, undefined, 'industrial');
  const metalMat = interiorSurface(0xffffff, 0.46, 0.58, undefined, undefined, 'metal');
  const lampMat = interiorLamp(0xfff1dc, 1.0);
  const glassMat = interiorGlass(0x98b7bd, 0.24);

  flushBatch(group, matte, matteMat, 'Standalone warm interior structures and furnishings');
  flushBatch(group, industrial, industrialMat, 'Standalone industrial interior structures');
  flushBatch(group, metal, metalMat, 'Standalone interior lifts and metalwork');
  flushBatch(group, lamps, lampMat, 'Standalone interior lighting');
  flushBatch(group, glass, glassMat, 'Standalone interior glazing');

  return {
    group,
    lamps: lampAnchors,
    dispose() {
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose();
      });
      matteMat.dispose();
      industrialMat.dispose();
      metalMat.dispose();
      lampMat.dispose();
      glassMat.dispose();
    },
  };
}
