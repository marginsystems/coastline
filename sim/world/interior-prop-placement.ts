import { M } from '../dmath.ts';
import type { CommercialInteriorsPlan, ShopRoom } from './commercial-interiors.ts';
import { GARAGE_INTERIOR, type GarageInteriorLayout } from './garage-interior.ts';
import { HOUSE_PLANS } from './neighborhoods.ts';
import { lotLocalToWorld, RESIDENCE_INTERIOR, RESIDENCE_LAYOUTS, type ResidenceInteriorsPlan } from './residence-interiors.ts';
import { faceToWorld } from './shopfronts.ts';
import { STANDALONE_SPEC, type StandaloneInterior } from './standalone-interiors.ts';
import type { Block } from './world.ts';
import {
  createInteriorPropRegistry,
  type InteriorPropKind,
  type InteriorPropPlacement,
  type InteriorPropRegistry,
} from './interior-props.ts';

export interface InteriorPropsBuildInput {
  readonly garageInteriors: ReadonlyMap<Block, GarageInteriorLayout>;
  readonly standaloneInteriors: ReadonlyMap<Block, StandaloneInterior>;
  readonly commercialInteriors: CommercialInteriorsPlan;
  readonly residenceInteriors: ResidenceInteriorsPlan;
}

function localXZ(ox: number, oz: number, yaw: number, u: number, v: number): { readonly x: number; readonly z: number } {
  const c = M.cos(yaw);
  const s = M.sin(yaw);
  return { x: ox + u * c + v * s, z: oz - u * s + v * c };
}

function pickShopPropPair(shop: ShopRoom): readonly [InteriorPropKind, InteriorPropKind] {
  const t = shop.unit.type;
  if (t === 'bakery' || t === 'cafe' || t === 'deli' || t === 'icecream') return ['barstool', 'bottle-crate'];
  if (t === 'hardware' || t === 'surf' || t === 'bikes') return ['crate', 'toolbox'];
  if (t === 'gallery' || t === 'boutique' || t === 'florist') return ['vase', 'plant-pot'];
  return ['box', 'trash-bin'];
}

export function buildInteriorProps(input: InteriorPropsBuildInput): InteriorPropRegistry {
  const items: InteriorPropPlacement[] = [];
  const add = (kind: InteriorPropKind, x: number, floorY: number, z: number, yaw: number): void => {
    items.push({ kind, x, floorY, z, yaw });
  };

  for (const g of input.garageInteriors.values()) {
    const innerHalf = (g.span - GARAGE_INTERIOR.wall * 2) * 0.5;
    const backW = -g.depth + GARAGE_INTERIOR.wall;
    const fy = 0.08;
    const place = (kind: InteriorPropKind, u: number, v: number, yawOff = 0): void => {
      const p = localXZ(g.x, g.z, g.yaw, u, v);
      add(kind, p.x, fy, p.z, g.yaw + yawOff);
    };
    place('fuel-drum', Math.min(3.1, innerHalf - 1.5), -2.8, 0.2);
    place('fuel-drum', Math.min(3.9, innerHalf - 0.8), -3.45, -0.35);
    place('propane-tank', -innerHalf + 1.55, backW + 1.45, 0.15);
    place('tire-stack', -innerHalf + 1.65, -3.1, 0);
    place('toolbox', Math.min(2.6, innerHalf - 1.8), backW + 1.65, 0.35);
    place('crate', Math.min(3.3, innerHalf - 1.3), -5.6, -0.18);
  }

  for (const st of input.standaloneInteriors.values()) {
    const hw = st.width * 0.5;
    const hd = st.depth * 0.5;
    const innerHalf = hw - STANDALONE_SPEC.wall;
    const place = (kind: InteriorPropKind, u: number, fy: number, v: number, yawOff = 0): void => {
      const p = localXZ(st.x, st.z, st.yaw, u, v);
      add(kind, p.x, fy, p.z, st.yaw + yawOff);
    };
    if (st.kind === 'warehouse' && innerHalf > 3.2 && hd > 4.5) {
      const fy = 0.08;
      place('fuel-drum', Math.min(2.2, innerHalf - 2.2), fy, hd * 0.24, 0.1);
      place('fuel-drum', Math.min(3.0, innerHalf - 1.5), fy, hd * 0.14, -0.25);
      place('propane-tank', -Math.min(2.1, innerHalf - 2.2), fy, hd * 0.28, 0.4);
      place('crate', Math.min(1.4, innerHalf - 2.3), fy, -0.3, 0.12);
      place('box', 0, fy, hd * 0.34, -0.2);
    } else if (st.kind === 'cafe' && hw > 4 && hd > 2.5) {
      const fy = 0.08;
      const counterU = -hw + STANDALONE_SPEC.wall + 2.6;
      place('barstool', counterU - 0.85, fy, 0.98, 0);
      place('barstool', counterU + 0.65, fy, 0.98, 0.3);
      place('bottle-crate', counterU + 1.55, fy, -1.2, 0.18);
      place('plant-pot', -innerHalf + 0.72, fy, hd - STANDALONE_SPEC.wall - 0.72, 0);
    } else if (st.kind === 'brick-shop') {
      place('crate', -2.1, 0.13, -1.8, 0.15);
      place('box', -1.1, 0.13, -2.1, -0.25);
      place('plant-pot', 0.3, 0.13, 2.2, 0);
      place('office-chair', 2.6, STANDALONE_SPEC.floorHeight + 0.06, 1.55, M.PI);
      place('box', 0.4, STANDALONE_SPEC.floorHeight + 0.06, -2.4, 0.22);
    } else if (st.kind === 'abandoned') {
      place('fuel-drum', 1.4, 0.09, -0.6, 0.3);
      place('fuel-drum', 2.2, 0.09, -1.2, -0.2);
      place('crate', -1.6, 0.09, -2.6, 0.15);
      place('box', 0.8, 0.09, 2.4, -0.4);
      place('propane-tank', 0.8, STANDALONE_SPEC.abandonedFloorY, 1.6, 0.2);
      place('office-chair', 2.2, STANDALONE_SPEC.abandonedFloorY, 0, -0.6);
    }
  }

  for (const office of input.commercialInteriors.officeFloors) {
    for (const floor of office.floors) {
      const fy = floor.floorY + 0.04;
      const putOffice = (kind: InteriorPropKind, u: number, v: number, yawOff = 0): void => {
        const p = faceToWorld(office.face, u, v);
        add(kind, p.x, fy, p.z, office.face.yaw + yawOff);
      };
      for (const room of floor.rooms) {
        if (room.kind === 'server') {
          putOffice('server-node', room.u0 + 0.95, room.v1 - 0.85, 0);
          putOffice('server-node', room.u0 + 0.95, room.v1 - 1.65, 0);
        } else if (room.kind === 'conf') {
          putOffice('plant-pot', room.u1 - 0.65, room.v0 + 0.65, 0);
          putOffice('trash-bin', room.u0 + 0.65, room.v0 + 0.65, 0);
        } else if (room.kind === 'break') {
          putOffice('barstool', (room.u0 + room.u1) * 0.5 + 0.55, (room.v0 + room.v1) * 0.5 - 0.95, 0.2);
          putOffice('trash-bin', room.u1 - 0.55, room.v1 - 0.42, 0);
        } else if (room.kind === 'exec0') {
          putOffice('office-chair', (room.u0 + room.u1) * 0.5, room.v0 + 1.1, 0.35);
          putOffice('trash-bin', room.u0 + 0.65, room.v0 + 0.65, 0);
        } else if (room.kind === 'mgr') {
          putOffice('office-chair', (room.u0 + room.u1) * 0.5, room.v0 + 0.9, -0.25);
          putOffice('trash-bin', room.u0 + 0.65, room.v0 + 0.65, 0);
        } else if (room.kind === 'exec1') {
          putOffice('office-chair', (room.u0 + room.u1) * 0.5, room.v1 - 0.9, M.PI);
          putOffice('plant-pot', room.u1 - 0.65, room.v0 + 0.65, 0);
        }
      }
      putOffice('office-chair', floor.stairCenterU - 0.55, -4.5, 0.4);
      putOffice('office-chair', floor.stairCenterU + 0.55, -5.5, -2.5);
      putOffice('plant-pot', floor.stairCenterU, floor.suiteVMax - 0.65, 0);
    }
  }

  for (const shop of input.commercialInteriors.shops) {
    if (shop.uMax - shop.uMin < 4.2 || shop.depth < 4.6) continue;
    const fy = shop.floorY + 0.04;
    const [firstKind, secondKind] = pickShopPropPair(shop);
    const uLeft = shop.uMin + 0.75;
    const uRight = shop.uMax - 0.75;
    const isFood = shop.unit.type === 'bakery' || shop.unit.type === 'cafe' || shop.unit.type === 'deli' || shop.unit.type === 'icecream';
    if (Math.abs(uLeft - shop.doorU) > 1.25) {
      const p1 = localXZ(shop.x, shop.z, shop.yaw, uLeft, -1.45);
      add(firstKind, p1.x, fy, p1.z, shop.yaw + 0.2);
    } else if (!isFood && Math.abs(uRight - shop.doorU) > 1.25) {
      const p1 = localXZ(shop.x, shop.z, shop.yaw, uRight, -1.45);
      add(firstKind, p1.x, fy, p1.z, shop.yaw - 0.2);
    }
    if (shop.depth > 5.0) {
      const p2 = localXZ(shop.x, shop.z, shop.yaw, uLeft, -shop.depth + 2.35);
      add(secondKind, p2.x, fy, p2.z, shop.yaw + 0.35);
    }
  }

  const wt = RESIDENCE_INTERIOR.wall;
  for (const entry of input.residenceInteriors.lots) {
    const lot = entry.lot;
    const layout = RESIDENCE_LAYOUTS[lot.style];
    if (layout.apartments) {
      const fy = RESIDENCE_INTERIOR.floorY + 0.025;
      const pL = lotLocalToWorld(lot, -4.4, -2.1);
      const pR = lotLocalToWorld(lot, 4.4, -2.1);
      add('plant-pot', pL.x, fy, pL.z, lot.yaw);
      add('vase', pR.x, fy, pR.z, lot.yaw);
      continue;
    }
    const masses = HOUSE_PLANS[lot.style].masses;
    const garage = masses.find((m) => m.part === 'garage');
    const main = masses.find((m) => m.part === 'main');
    if (garage && layout.garage) {
      const gTop = 0.075;
      const pTank = lotLocalToWorld(lot, garage.u0 + wt + 0.65, garage.front - wt - 0.85);
      add('propane-tank', pTank.x, gTop, pTank.z, lot.yaw + 0.25);
      const pBox = lotLocalToWorld(lot, (garage.u0 + garage.u1) * 0.5, garage.back + wt + 1.65);
      add('toolbox', pBox.x, gTop, pBox.z, lot.yaw - 0.15);
    }
    if (main && main.u1 - main.u0 > 6.5 && main.front - main.back > 6.5) {
      const fy = RESIDENCE_INTERIOR.floorY + 0.025;
      const cornerU = main.u1 - wt - 0.72;
      if (Math.abs(cornerU - layout.door.u) > 1.35) {
        const p = lotLocalToWorld(lot, cornerU, main.front - wt - 0.85);
        add(entry.lotIndex % 2 === 0 ? 'vase' : 'lamp', p.x, fy, p.z, lot.yaw);
      }
    }
  }

  return createInteriorPropRegistry(items);
}
