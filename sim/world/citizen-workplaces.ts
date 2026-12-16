import { M } from '../dmath.ts';
import { WARD } from './hospital.ts';
import { RESIDENCE_INTERIOR, RESIDENCE_LAYOUTS, lotLocalToWorld } from './residence-interiors.ts';
import { faceToWorld } from './shopfronts.ts';
import { resolveClearPoint } from './citizen-schedule.ts';
import type { HouseLot } from './neighborhoods.ts';
import { pushOutOfBlocks, type Block, type World } from './world.ts';

export type CitizenWorkRole = 'street' | 'doctor' | 'nurse';

export interface WorkplaceSite {
  readonly blockIndex: number;
  readonly doorId: number | null;
  readonly doorX: number;
  readonly doorZ: number;
  readonly insideX: number;
  readonly insideZ: number;
  readonly floorY: number;
  readonly yaw: number;
  readonly role: CitizenWorkRole;
  readonly weight: number;
  readonly fixedStaff: boolean;
}

const HOSPITAL_STAFF_OFFSETS = [
  { role: 'doctor' as const, x: -2.09, z: -7.12, yaw: 2.03 },
  { role: 'nurse' as const, x: -2.19, z: -10.21, yaw: 1.1 },
  { role: 'nurse' as const, x: 3.8, z: -3.54, yaw: -0.57 },
] as const;

function doorByTag(world: World): Map<string, number> {
  const byTag = new Map<string, number>();
  for (const def of world.doors.defs) {
    if (def.tag) byTag.set(def.tag, def.id);
  }
  return byTag;
}

export function findNearestDoorId(world: World, x: number, z: number, maxMetres: number): number | null {
  let bestId: number | null = null;
  let bestDistSq = maxMetres * maxMetres;
  for (const def of world.doors.defs) {
    if (def.y > 2.2 || def.kind === 'elevator') continue;
    const dx = def.x - x;
    const dz = def.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestId = def.id;
    }
  }
  return bestId;
}

function resolveIndoorPoint(
  world: World,
  x: number,
  z: number,
  floorY: number,
  radius = 0.36,
): { readonly x: number; readonly z: number } {
  let px = x;
  let pz = z;
  for (let i = 0; i < 4; i++) {
    const push = pushOutOfBlocks(world, px, pz, radius, floorY + 0.08, floorY + 1.75);
    if (!push) return { x: px, z: pz };
    px += push.x + push.nx * 0.03;
    pz += push.z + push.nz * 0.03;
  }
  return { x: px, z: pz };
}

export function computeHomeAnchor(
  world: World,
  lot: HouseLot,
  lotIndex: number,
  doorTagMap: ReadonlyMap<string, number>,
): {
  readonly doorId: number | null;
  readonly doorX: number;
  readonly doorZ: number;
  readonly insideX: number;
  readonly insideZ: number;
  readonly floorY: number;
} {
  const res = world.residenceInteriors.lots[lotIndex];
  const taggedId = res ? (doorTagMap.get(res.frontDoorTag) ?? null) : null;
  const doorId = taggedId ?? findNearestDoorId(world, lot.path.x, lot.path.z, 22);
  const doorDef = doorId !== null ? world.doors.defs[doorId] : undefined;
  const doorX = doorDef ? doorDef.x : lot.path.x;
  const doorZ = doorDef ? doorDef.z : lot.path.z;
  const layout = RESIDENCE_LAYOUTS[lot.style];
  const rawInside = lotLocalToWorld(lot, layout.door.u, layout.door.front - 2.4);
  const clearInside = resolveIndoorPoint(world, rawInside.x, rawInside.z, RESIDENCE_INTERIOR.floorY);
  return {
    doorId,
    doorX,
    doorZ,
    insideX: clearInside.x,
    insideZ: clearInside.z,
    floorY: RESIDENCE_INTERIOR.floorY,
  };
}

export function collectWorkplaceSites(world: World): {
  readonly fixedSites: readonly WorkplaceSite[];
  readonly poolSites: readonly WorkplaceSite[];
  readonly weightedPool: readonly number[];
  readonly doorTagMap: ReadonlyMap<string, number>;
} {
  const doorTagMap = doorByTag(world);
  const blockIndexMap = new Map<Block, number>();
  world.blocks.forEach((b, idx) => blockIndexMap.set(b, idx));

  const fixedSites: WorkplaceSite[] = [];
  let hospitalIdx = 0;
  for (const [block, ward] of world.hospitals.entries()) {
    const blockIndex = blockIndexMap.get(block) ?? 0;
    const doorId = doorTagMap.get(`hospital:${hospitalIdx}`) ?? findNearestDoorId(world, ward.x, ward.z, 14);
    const doorDef = doorId !== null ? world.doors.defs[doorId] : undefined;
    const doorX = doorDef ? doorDef.x : ward.x;
    const doorZ = doorDef ? doorDef.z : ward.z;
    for (const st of HOSPITAL_STAFF_OFFSETS) {
      fixedSites.push({
        blockIndex,
        doorId,
        doorX,
        doorZ,
        insideX: ward.x + st.x,
        insideZ: ward.z + st.z,
        floorY: WARD.floor,
        yaw: st.yaw,
        role: st.role,
        weight: 1,
        fixedStaff: true,
      });
    }
    hospitalIdx++;
  }

  const poolSites: WorkplaceSite[] = [];
  for (const shop of world.commercialInteriors.shops) {
    const blockIndex = blockIndexMap.get(shop.block) ?? 0;
    const doorId = doorTagMap.get(shop.doorTag) ?? null;
    const doorDef = doorId !== null ? world.doors.defs[doorId] : undefined;
    const uMid = (shop.uMin + shop.uMax) * 0.5;
    const vIn = -Math.min(Math.max(0.85, shop.depth * 0.45), Math.max(0.85, shop.depth - 0.85));
    const raw = faceToWorld(shop.unit.face, uMid, vIn);
    const clear = resolveIndoorPoint(world, raw.x, raw.z, shop.floorY);
    const doorPt = faceToWorld(shop.unit.face, shop.doorU, 0.25);
    poolSites.push({
      blockIndex,
      doorId,
      doorX: doorDef ? doorDef.x : doorPt.x,
      doorZ: doorDef ? doorDef.z : doorPt.z,
      insideX: clear.x,
      insideZ: clear.z,
      floorY: shop.floorY,
      yaw: shop.yaw,
      role: 'street',
      weight: 2,
      fixedStaff: false,
    });
  }

  for (const office of world.commercialInteriors.officeFloors) {
    const doorId = doorTagMap.get(`lobby:${office.blockIndex}`) ?? null;
    const doorDef = doorId !== null ? world.doors.defs[doorId] : undefined;
    const doorFallback = faceToWorld(office.face, (office.lobbyUMin + office.lobbyUMax) * 0.5, 0.3);
    const doorX = doorDef ? doorDef.x : doorFallback.x;
    const doorZ = doorDef ? doorDef.z : doorFallback.z;

    for (const floor of office.floors) {
      for (const room of floor.rooms) {
        if (room.kind === 'server') continue;
        const uMid = (room.u0 + room.u1) * 0.5;
        const vMid = (room.v0 + room.v1) * 0.5;
        const raw = faceToWorld(office.face, uMid, vMid);
        poolSites.push({
          blockIndex: office.blockIndex,
          doorId,
          doorX,
          doorZ,
          insideX: raw.x,
          insideZ: raw.z,
          floorY: floor.floorY,
          yaw: office.face.yaw,
          role: 'street',
          weight: 2,
          fixedStaff: false,
        });
      }
    }
  }

  if (world.grocery) {
    const gDoorId = doorTagMap.get('grocery') ?? findNearestDoorId(world, world.grocery.store.door.x, world.grocery.store.door.z, 12);
    const doorX = world.grocery.store.door.x;
    const doorZ = world.grocery.store.door.z;
    for (const offsetU of [-6, -2, 2, 6]) {
      const clear = resolveIndoorPoint(world, doorX + offsetU, doorZ - 5.2, 0.08);
      poolSites.push({
        blockIndex: 0,
        doorId: gDoorId,
        doorX,
        doorZ,
        insideX: clear.x,
        insideZ: clear.z,
        floorY: 0.08,
        yaw: 0,
        role: 'street',
        weight: 2,
        fixedStaff: false,
      });
    }
  }

  if (poolSites.length === 0) {
    const fallback = resolveClearPoint(world, 0, 220, 0.7);
    poolSites.push({
      blockIndex: 0,
      doorId: null,
      doorX: fallback.x,
      doorZ: fallback.z,
      insideX: fallback.x,
      insideZ: fallback.z,
      floorY: 0.06,
      yaw: 0,
      role: 'street',
      weight: 1,
      fixedStaff: false,
    });
  }

  const weightedPool: number[] = [];
  poolSites.forEach((wp, idx) => {
    for (let k = 0; k < wp.weight; k++) weightedPool.push(idx);
  });

  return { fixedSites, poolSites, weightedPool, doorTagMap };
}

export function buildDoorExitPoint(
  world: World,
  doorX: number,
  doorZ: number,
  towardX: number,
  towardZ: number,
): { readonly x: number; readonly z: number } {
  const dx = towardX - doorX;
  const dz = towardZ - doorZ;
  const len = M.hypot(dx, dz);
  const stepX = len > 0.1 ? (dx / len) * 1.35 : 0;
  const stepZ = len > 0.1 ? (dz / len) * 1.35 : 1.35;
  return resolveClearPoint(world, doorX + stepX, doorZ + stepZ, 0.55);
}
