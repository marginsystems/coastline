import { M } from '../dmath.ts';
import type { Vec3 } from '../vec.ts';
import { buildingFrontage, isProceduralBuilding } from './building-facade.ts';
import { GROCERY_STORE } from './grocery-store.ts';
import { HOUSE_PLANS, type HouseLot, type HouseMass, type HouseStyle } from './neighborhoods.ts';
import { pushFromOverlap, pushOutOfOrientedBox, type Push } from './push-geometry.ts';
import type { Road } from './roads.ts';
import {
  axisSolid,
  makeRoofPrism,
  makeSlopedRamp,
  orientedSolid,
  pushOutOfRoof,
  pushOutOfSolid,
  rampSurfaceY,
  rayHitsOrientedSolid,
  rayHitsRamp,
  rayHitsRoof,
  roofSurfaceY,
  solidContainsPoint,
  solidSurfaceY,
  type OrientedSolid,
  type RoofPrism,
  type SlopedRamp,
} from './roof-geometry.ts';
import type { BuildingSolid } from './storefront.ts';
import { planTowerGeometry, TOWER_GEOMETRY, type TowerGeometryPlan } from './tower-tiers.ts';
import { crossingPoint, TOWN, townBridge } from './town.ts';
import { obbOverlap, type Footprint } from './vehicle-contact.ts';
import { interiorRoomFor } from './world-doors.ts';
import type { Block, WorldLayout } from './world.ts';

export { roofTrimesh, roofSurfaceY, rampSurfaceY, solidSurfaceY } from './roof-geometry.ts';
export type { OrientedSolid, RoofKind, RoofPrism, SlopedRamp } from './roof-geometry.ts';

export const COLLIDER_SPEC = {
  cellMetres: 40,
  roofThickness: 0.16,
  coastalRidgeSink: 0.07,
  alignedSine: 0.5,
  cafeRoof: [1.38, 0.43, 0.58],
  warehouseRoofRise: 2.5,
  warehouseRoofMargin: 0.55,
  warehouseRoofSink: 0.08,
  warehouseRoofTone: 0.44,
  groceryRoofThickness: 0.25,
  groceryRoofTopLift: 0.05,
  groceryTrimBand: 0.9,
  groceryParapetInset: 1.2,
  groceryParapetOutset: 0.1,
  groceryAwningY: 3.55,
  groceryAwningThickness: 0.22,
  groceryAwningDepth: 2.2,
  groceryAwningMargin: 0.6,
  groceryHvac: [
    [34, 30, 3.2, 1.4, 2.4],
    [58, 34, 3.6, 1.6, 2.6],
    [72, 26, 2.8, 1.2, 2.2],
  ],
  viaductDeck: 0.88,
  viaductParapet: 1.04,
  viaductParapetThickness: 0.32,
  viaductStairs: 32,
  viaductStairRun: 0.29,
  viaductStairWidth: 1.58,
  viaductStairOffset: 2.08,
} as const;

const COAST_ROOF_STYLES = [
  { kind: 'hip', rise: 1.95, eave: 0.62, turn90: false },
  { kind: 'gable', rise: 2.52, eave: 0.86, turn90: true },
  { kind: 'shed', rise: 1.19, eave: 0.54, turn90: true },
  { kind: 'gable', rise: 2.8, eave: 0.52, turn90: false },
] as const;

export interface WorldStructures {
  readonly towers: TowerGeometryPlan;
  readonly solids: readonly OrientedSolid[];
  readonly roofs: readonly RoofPrism[];
  readonly ramps: readonly SlopedRamp[];
  readonly solidCells: ReadonlyMap<number, readonly number[]>;
  readonly roofCells: ReadonlyMap<number, readonly number[]>;
  readonly rampCells: ReadonlyMap<number, readonly number[]>;
}

const cellKey = (cx: number, cz: number): number => (cx + 2048) * 4096 + (cz + 2048);

function indexBounds(items: readonly { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number }[]): Map<number, number[]> {
  const cells = new Map<number, number[]>();
  items.forEach((item, index) => {
    const x0 = Math.floor(item.minX / COLLIDER_SPEC.cellMetres);
    const x1 = Math.floor(item.maxX / COLLIDER_SPEC.cellMetres);
    const z0 = Math.floor(item.minZ / COLLIDER_SPEC.cellMetres);
    const z1 = Math.floor(item.maxZ / COLLIDER_SPEC.cellMetres);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = cellKey(cx, cz);
        const list = cells.get(key);
        if (list) list.push(index);
        else cells.set(key, [index]);
      }
    }
  });
  return cells;
}

function addHouseLotRoofs(lot: HouseLot, roofs: RoofPrism[], solids: OrientedSolid[]): void {
  const plan = HOUSE_PLANS[lot.style];
  const flip = lot.mirrored ? -1 : 1;
  const scale = lot.scale;
  const cos = M.cos(lot.yaw);
  const sin = M.sin(lot.yaw);
  const part = (name: HouseMass['part']): HouseMass | undefined => plan.masses.find((m) => m.part === name);
  const toWorld = (u: number, w: number): readonly [number, number] => {
    const su = u * flip * scale;
    const sw = w * scale;
    return [lot.x + su * cos + sw * sin, lot.z - su * sin + sw * cos];
  };
  const addBox = (u0: number, u1: number, back: number, front: number, minY: number, maxY: number): void => {
    const [cx, cz] = toWorld((u0 + u1) * 0.5, (back + front) * 0.5);
    solids.push(orientedSolid(cx, cz, lot.yaw, Math.abs(u1 - u0) * scale, Math.abs(front - back) * scale, minY, maxY));
  };
  const addGable = (u0: number, u1: number, back: number, front: number, base: number, rise: number, ridge: 'across' | 'deep', eave: number): void => {
    const wU = (u1 - u0 + eave * 2) * scale;
    const wW = (front - back + eave * 2) * scale;
    const [cx, cz] = toWorld((u0 + u1) * 0.5, (back + front) * 0.5);
    const lift = COLLIDER_SPEC.roofThickness;
    if (ridge === 'deep') roofs.push(makeRoofPrism('gable', cx, cz, lot.yaw, wU, wW, base, rise + lift, 0, 0));
    else roofs.push(makeRoofPrism('gable', cx, cz, lot.yaw + M.PI * 0.5, wW, wU, base, rise + lift, 0, 0));
  };
  const addHip = (u0: number, u1: number, back: number, front: number, base: number, rise: number, eave: number): void => {
    const wU = (u1 - u0 + eave * 2) * scale;
    const wW = (front - back + eave * 2) * scale;
    const [cx, cz] = toWorld((u0 + u1) * 0.5, (back + front) * 0.5);
    const foot = base + 0.02 + COLLIDER_SPEC.roofThickness;
    const wide = wU >= wW;
    const longSpan = wide ? wU : wW;
    const shortSpan = wide ? wW : wU;
    const ridgeHalf = Math.max(0, (longSpan - shortSpan) * 0.5 / longSpan);
    roofs.push(makeRoofPrism('hip', cx, cz, wide ? lot.yaw : lot.yaw + M.PI * 0.5, longSpan, shortSpan, foot, rise, ridgeHalf, 0));
  };
  const addShed = (u0: number, u1: number, back: number, front: number, base: number, rise: number, high: 'left' | 'right', eave: number): void => {
    const wU = (u1 - u0 + eave * 2) * scale;
    const wW = (front - back + eave * 2) * scale;
    const [cx, cz] = toWorld((u0 + u1) * 0.5, (back + front) * 0.5);
    const highOnPosX = (high === 'right') !== lot.mirrored;
    roofs.push(makeRoofPrism('shed', cx, cz, highOnPosX ? lot.yaw : lot.yaw + M.PI, wU, wW, base, rise + COLLIDER_SPEC.roofThickness, 0, 0));
  };
  const addFlat = (mass: HouseMass, parapet: number): void => {
    addBox(mass.u0 - 0.06, mass.u1 + 0.06, mass.back - 0.06, mass.front + 0.06, mass.height, mass.height + parapet * 0.25);
  };
  const main = part('main');
  const garage = part('garage');
  const wing = part('wing');
  const upper = part('upper');
  const style: HouseStyle = lot.style;
  if (style === 'stucco' && main && garage) {
    addHip(main.u0, main.u1, main.back, main.front, main.height, 1.75, 0.62);
    addHip(garage.u0, garage.u1, garage.back, garage.front, garage.height, 1.05, 0.45);
    addBox(plan.door - 1.7, plan.door + 1.7, 0, 1.7, 2.55, 2.9);
    addHip(plan.door - 1.7, plan.door + 1.7, 0, 1.7, 2.9, 0.55, 0.2);
  } else if (style === 'craftsman' && main && garage) {
    addGable(main.u0, main.u1, main.back, main.front, main.height, 2.9, 'deep', 0.75);
    addGable(garage.u0, garage.u1, garage.back, garage.front, garage.height, 1.25, 'deep', 0.4);
    addBox(main.u0 + 0.5, main.u1 - 0.5, 0, 2.3, 0, 0.34);
    addBox(main.u0 + 0.2, main.u1 - 0.2, -0.1, 2.75, 2.7, 3.5);
  } else if (style === 'modern' && main && upper && garage) {
    addBox(upper.u1, main.u1 + 0.06, main.back - 0.06, main.front + 0.06, main.height, main.height + 0.34 * 0.25);
    addBox(main.u0 - 0.06, upper.u1, main.back - 0.06, upper.back, main.height, main.height + 0.34 * 0.25);
    addFlat(garage, 0.3);
    addFlat(upper, 0.36);
    addBox(-1.2, 2, -1.4, 0.5, 2.72, 2.9);
  } else if (style === 'cottage' && main && wing && garage) {
    addGable(main.u0, main.u1, main.back, main.front, main.height, 3.4, 'across', 0.4);
    addGable(wing.u0, wing.u1, -5.8, wing.front, wing.height, 2.7, 'deep', 0.35);
    addGable(garage.u0, garage.u1, garage.back, garage.front, garage.height, 1.7, 'deep', 0.3);
    addBox(plan.door - 1.3, plan.door + 1.3, -1.6, -0.2, 2.5, 2.62);
  } else if (style === 'spanish' && main && wing && upper && garage) {
    addGable(main.u0, main.u1, main.back, main.front, main.height, 1.75, 'across', 0.5);
    addGable(wing.u0, wing.u1, -6.9, wing.front, wing.height, 1.2, 'deep', 0.4);
    addHip(upper.u0, upper.u1, upper.back, upper.front, upper.height, 0.95, 0.32);
    addHip(garage.u0, garage.u1, garage.back, garage.front, garage.height, 1.1, 0.4);
  } else if (style === 'ranch' && main && garage) {
    addGable(main.u0, main.u1, main.back, main.front, main.height, 1.5, 'across', 0.85);
    addGable(garage.u0, garage.u1, garage.back, garage.front, garage.height, 1.6, 'deep', 0.5);
    addBox(-6.6, 1.2, 0.2, 1.9, 2.42, 2.86);
  } else if (style === 'duplex' && main && wing && garage) {
    addShed(main.u0, main.u1, main.back, main.front, main.height, 1.5, 'left', 0.55);
    addShed(wing.u0, wing.u1, wing.back, wing.front, wing.height, 0.75, 'right', 0.3);
    addFlat(garage, 0.95);
    addBox(-6.7, -2.1, 0, 1.35, 3.1, 3.28);
  } else if (style === 'colonial' && main && garage) {
    addGable(main.u0, main.u1, main.back, main.front, main.height, 2.5, 'across', 0.35);
    addGable(garage.u0, garage.u1, garage.back, garage.front, garage.height, 1.5, 'deep', 0.3);
    addBox(plan.door - 1.25, plan.door + 1.25, 0, 1.35, 2.75, 3.0);
  } else if (style === 'apartments' && main) {
    addFlat(main, 0.7);
    addBox(-1.6, 1.6, -11.4, -8, 9, 11.4);
    for (const u of [-8.4, 7.4]) addBox(u, u + 1.5, -7, -5.6, 9, 10.15);
  }
}

function addProceduralRoofs(world: Pick<WorldLayout, 'blocks' | 'index' | 'hospitals' | 'storefronts' | 'homes' | 'facades'>, roofs: RoofPrism[]): void {
  for (const block of world.blocks) {
    if (!isProceduralBuilding(block)) continue;
    const frontage = buildingFrontage(world, block);
    const { x, z, width: w, depth: d, height, form, yaw: face } = frontage;
    if (block.kind === 'house') {
      const style = COAST_ROOF_STYLES[form] ?? COAST_ROOF_STYLES[0];
      const roofW = w + style.eave * 2;
      const roofD = d + style.eave * 2;
      const slopeYaw = style.turn90 ? face + M.PI * 0.5 : face;
      const alongX = Math.abs(M.sin(slopeYaw)) < COLLIDER_SPEC.alignedSine;
      roofs.push(makeRoofPrism(
        style.kind, x, z, slopeYaw,
        alongX ? roofW : roofD, alongX ? roofD : roofW,
        height - COLLIDER_SPEC.coastalRidgeSink, style.rise,
      ));
    } else if (block.kind === 'cafe') {
      const [rise, shedRise, margin] = COLLIDER_SPEC.cafeRoof;
      const gable = form % 2 === 0;
      roofs.push(makeRoofPrism(gable ? 'gable' : 'shed', x, z, 0, w + margin, d + margin, height, gable ? rise : shedRise));
    } else if (block.kind === 'warehouse' && block.tone > COLLIDER_SPEC.warehouseRoofTone) {
      const yaw = w > d ? M.PI * 0.5 : 0;
      roofs.push(makeRoofPrism(
        'gable', x, z, yaw,
        Math.min(w, d) + COLLIDER_SPEC.warehouseRoofMargin,
        Math.max(w, d) + COLLIDER_SPEC.warehouseRoofMargin,
        height - COLLIDER_SPEC.warehouseRoofSink,
        COLLIDER_SPEC.warehouseRoofRise,
      ));
    }
  }
}

function addGroceryRoofSolids(solids: OrientedSolid[]): void {
  const s = GROCERY_STORE;
  const c = COLLIDER_SPEC;
  const { minX, maxX, minZ, maxZ } = s.footprint;
  const h = s.height;
  solids.push(axisSolid(minX, maxX, minZ, maxZ, h - c.groceryRoofThickness + c.groceryRoofTopLift, h + c.groceryRoofTopLift));
  const door = s.door.x;
  solids.push(axisSolid(
    door - s.parapet.halfWidth, door + s.parapet.halfWidth,
    maxZ - c.groceryParapetInset, maxZ + c.groceryParapetOutset,
    h - c.groceryTrimBand, s.parapet.height,
  ));
  solids.push(axisSolid(
    door - s.glass.halfWidth - c.groceryAwningMargin, door + s.glass.halfWidth + c.groceryAwningMargin,
    maxZ, maxZ + c.groceryAwningDepth, c.groceryAwningY, c.groceryAwningY + c.groceryAwningThickness,
  ));
  for (const [hx, hz, hw, hh, hd] of c.groceryHvac) {
    solids.push(axisSolid(hx - hw * 0.5, hx + hw * 0.5, hz - hd * 0.5, hz + hd * 0.5, h + c.groceryRoofTopLift, h + c.groceryRoofTopLift + hh));
  }
}

function addViaductColliders(roads: readonly Road[], solids: OrientedSolid[], ramps: SlopedRamp[]): void {
  const bridge = townBridge({ roads });
  if (!bridge) return;
  const { clearance, halfLength, beyondCurb } = TOWN.bridge;
  const c = COLLIDER_SPEC;
  const edge = bridge.road.halfWidth + beyondCurb;
  const elevation = clearance + c.viaductDeck;
  const yaw = M.atan2(bridge.tx, bridge.tz);
  const deckAt = crossingPoint(bridge, 0, 0);
  solids.push(orientedSolid(deckAt.x, deckAt.z, yaw, edge * 2, halfLength * 2, clearance, elevation));
  const approach = c.viaductStairs * c.viaductStairRun;
  for (const side of [-1, 1] as const) {
    const face = side * (halfLength - c.viaductParapetThickness * 0.5);
    const stairU = side * (edge - c.viaductStairOffset);
    const stairHalf = c.viaductStairWidth * 0.5;
    for (const [u0, u1] of [[-edge, stairU - stairHalf], [stairU + stairHalf, edge]] as const) {
      if (u1 - u0 < 0.2) continue;
      const pt = crossingPoint(bridge, (u0 + u1) * 0.5, face);
      solids.push(orientedSolid(pt.x, pt.z, yaw, u1 - u0, c.viaductParapetThickness, elevation, elevation + c.viaductParapet));
    }
    const stairMid = crossingPoint(bridge, stairU, side * (halfLength + approach * 0.5));
    ramps.push(makeSlopedRamp(stairMid.x, stairMid.z, side > 0 ? yaw + M.PI : yaw, c.viaductStairWidth, approach, 0, elevation));
  }
}

export function buildWorldStructures(
  world: Pick<WorldLayout, 'blocks' | 'index' | 'hospitals' | 'storefronts' | 'homes' | 'facades' | 'houseLots' | 'roads' | 'map' | 'grocery'>,
  extraRamps: readonly SlopedRamp[] = [],
  extraSolids: readonly OrientedSolid[] = [],
  existingTowers?: TowerGeometryPlan,
): WorldStructures {
  const towers = existingTowers ?? planTowerGeometry(world);
  const solids: OrientedSolid[] = [...extraSolids];
  const roofs: RoofPrism[] = [];
  const ramps: SlopedRamp[] = [...extraRamps];
  addProceduralRoofs(world, roofs);
  for (const lot of world.houseLots) addHouseLotRoofs(lot, roofs, solids);
  if (world.grocery) addGroceryRoofSolids(solids);
  addViaductColliders(world.roads, solids, ramps);
  return {
    towers, solids, roofs, ramps,
    solidCells: indexBounds(solids),
    roofCells: indexBounds(roofs),
    rampCells: indexBounds(ramps),
  };
}

export function structureIndicesNear(
  cells: ReadonlyMap<number, readonly number[]>,
  x: number,
  z: number,
  radius: number,
): readonly number[] {
  const minCx = Math.floor((x - radius) / COLLIDER_SPEC.cellMetres);
  const maxCx = Math.floor((x + radius) / COLLIDER_SPEC.cellMetres);
  const minCz = Math.floor((z - radius) / COLLIDER_SPEC.cellMetres);
  const maxCz = Math.floor((z + radius) / COLLIDER_SPEC.cellMetres);
  if (minCx === maxCx && minCz === maxCz) return cells.get(cellKey(minCx, minCz)) ?? [];
  const found = new Set<number>();
  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      for (const i of cells.get(cellKey(cx, cz)) ?? []) found.add(i);
    }
  }
  return [...found];
}

const blockSolidsCache = new WeakMap<WorldStructures, WeakMap<Block, readonly BuildingSolid[]>>();

export function blockSolidsFor(
  block: Block,
  room: { readonly solids: readonly BuildingSolid[] } | undefined,
  structures: WorldStructures,
): readonly BuildingSolid[] {
  let byBlock = blockSolidsCache.get(structures);
  if (!byBlock) {
    byBlock = new WeakMap<Block, readonly BuildingSolid[]>();
    blockSolidsCache.set(structures, byBlock);
  }
  const cached = byBlock.get(block);
  if (cached) return cached;
  const upper = structures.towers.upperSolids.get(block);
  let result: readonly BuildingSolid[];
  if (!upper) {
    result = room ? room.solids : [{ minX: block.minX, maxX: block.maxX, minZ: block.minZ, maxZ: block.maxZ, minY: 0, maxY: block.height }];
  } else {
    const podium = TOWER_GEOMETRY.podium;
    const base: BuildingSolid[] = room
      ? room.solids.map((s) => (s.maxY > podium ? { ...s, maxY: podium } : s)).filter((s) => s.maxY > s.minY)
      : [{ minX: block.minX, maxX: block.maxX, minZ: block.minZ, maxZ: block.maxZ, minY: 0, maxY: podium }];
    result = [...base, ...upper];
  }
  byBlock.set(block, result);
  return result;
}

const seenStructure = new Set<number>();

export function pushOutOfStructures(
  structures: WorldStructures,
  x: number,
  z: number,
  radius: number,
  bottom: number,
  height: number,
  body?: Footprint,
): Push | null {
  let best: Push | null = null;
  const top = bottom + height;
  const minCx = Math.floor((x - radius) / COLLIDER_SPEC.cellMetres);
  const maxCx = Math.floor((x + radius) / COLLIDER_SPEC.cellMetres);
  const minCz = Math.floor((z - radius) / COLLIDER_SPEC.cellMetres);
  const maxCz = Math.floor((z + radius) / COLLIDER_SPEC.cellMetres);
  const single = minCx === maxCx && minCz === maxCz;

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const list = structures.solidCells.get(cellKey(cx, cz));
      if (!list) continue;
      for (const idx of list) {
        if (!single) {
          if (seenStructure.has(idx)) continue;
          seenStructure.add(idx);
        }
        const solid = structures.solids[idx];
        if (!solid || bottom >= solid.maxY || top <= solid.minY) continue;
        const push = pushOutOfSolid(solid, x, z, radius, bottom, height, body);
        if (push && (!best || push.depth > best.depth)) best = push;
      }
    }
  }
  if (!single) seenStructure.clear();

  if (top > 2.4) {
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const list = structures.roofCells.get(cellKey(cx, cz));
        if (!list) continue;
        for (const idx of list) {
          if (!single) {
            if (seenStructure.has(idx)) continue;
            seenStructure.add(idx);
          }
          const roof = structures.roofs[idx];
          if (!roof || bottom >= roof.maxY || top <= roof.baseY) continue;
          const push = pushOutOfRoof(roof, x, z, radius, bottom, height, body);
          if (push && (!best || push.depth > best.depth)) best = push;
        }
      }
    }
    if (!single) seenStructure.clear();
  }

  if (structures.ramps.length > 0) {
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const list = structures.rampCells.get(cellKey(cx, cz));
        if (!list) continue;
        for (const idx of list) {
          if (!single) {
            if (seenStructure.has(idx)) continue;
            seenStructure.add(idx);
          }
          const ramp = structures.ramps[idx];
          if (!ramp || bottom >= ramp.maxY || top <= ramp.baseY) continue;
          const surface = rampSurfaceY(ramp, x, z);
          if (surface !== null && bottom >= surface - 0.5) continue;
          const dx = x - ramp.x;
          const dz = z - ramp.z;
          const along = dx * ramp.sin + dz * ramp.cos;
          const across = dx * ramp.cos - dz * ramp.sin;
          const cAlong = Math.max(-ramp.length * 0.5, Math.min(ramp.length * 0.5, along));
          const cAcross = Math.max(-ramp.width * 0.5, Math.min(ramp.width * 0.5, across));
          const edgeY = ramp.baseY + ((cAlong + ramp.length * 0.5) / ramp.length) * ramp.height;
          if (bottom >= edgeY - 0.7) continue;
          if (Math.abs(across - cAcross) > radius && Math.abs(along - cAlong) > radius) continue;
          const push = body
            ? pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength, ramp.x, ramp.z, ramp.yaw, ramp.width * 0.5, ramp.length * 0.5))
            : pushOutOfOrientedBox(x, z, radius, { x: ramp.x, z: ramp.z, yaw: ramp.yaw, halfWidth: ramp.width * 0.5, halfLength: ramp.length * 0.5 });
          if (push && (!best || push.depth > best.depth)) best = push;
        }
      }
    }
    if (!single) seenStructure.clear();
  }
  return best;
}

export function blockedByStructures(
  structures: WorldStructures,
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
): BuildingSolid | null {
  for (const idx of structureIndicesNear(structures.solidCells, x, z, radius + 1)) {
    const solid = structures.solids[idx];
    if (solid && solidContainsPoint(solid, x, y, z, radius, height)) {
      return { minX: solid.minX, maxX: solid.maxX, minZ: solid.minZ, maxZ: solid.maxZ, minY: solid.minY, maxY: solid.maxY };
    }
  }
  for (const idx of structureIndicesNear(structures.roofCells, x, z, radius + 1)) {
    const roof = structures.roofs[idx];
    if (!roof || y >= roof.maxY || y + height <= roof.baseY) continue;
    if (x + radius <= roof.minX || x - radius >= roof.maxX || z + radius <= roof.minZ || z - radius >= roof.maxZ) continue;
    const dx = x - roof.x;
    const dz = z - roof.z;
    const lx = dx * roof.cos - dz * roof.sin;
    const lz = dx * roof.sin + dz * roof.cos;
    const cx = Math.max(-roof.halfX, Math.min(roof.halfX, lx));
    const cz = Math.max(-roof.halfZ, Math.min(roof.halfZ, lz));
    if ((lx - cx) * (lx - cx) + (lz - cz) * (lz - cz) >= radius * radius) continue;
    const wx = roof.x + cx * roof.cos + cz * roof.sin;
    const wz = roof.z - cx * roof.sin + cz * roof.cos;
    const sy = roofSurfaceY(roof, wx, wz);
    if (sy !== null && y < sy - 0.04) {
      return { minX: roof.minX, maxX: roof.maxX, minZ: roof.minZ, maxZ: roof.maxZ, minY: roof.baseY, maxY: sy };
    }
  }
  for (const idx of structureIndicesNear(structures.rampCells, x, z, radius + 1)) {
    const ramp = structures.ramps[idx];
    if (!ramp || y >= ramp.maxY || y + height <= ramp.baseY) continue;
    const sy = rampSurfaceY(ramp, x, z);
    if (sy !== null && y < sy - 0.45) {
      return { minX: ramp.minX, maxX: ramp.maxX, minZ: ramp.minZ, maxZ: ramp.maxZ, minY: ramp.baseY, maxY: sy };
    }
  }
  return null;
}

export function interiorFloorHeightAt(
  world: Pick<WorldLayout, 'blocks' | 'commercialInteriors' | 'residenceInteriors'>,
  nearBlocks: readonly number[],
  x: number,
  z: number,
): number | null {
  let top: number | null = null;
  for (const idx of nearBlocks) {
    const block = world.blocks[idx];
    if (!block) continue;
    const com = world.commercialInteriors.floorsByBlock.get(block);
    if (com) {
      for (const f of com) {
        if (x >= f.minX && x <= f.maxX && z >= f.minZ && z <= f.maxZ && (top === null || f.topY > top)) top = f.topY;
      }
    }
    const res = world.residenceInteriors.floorsByBlock.get(block);
    if (res) {
      for (const f of res) {
        if (x >= f.minX && x <= f.maxX && z >= f.minZ && z <= f.maxZ && (top === null || f.topY > top)) top = f.topY;
      }
    }
  }
  return top;
}

export function structureSurfaceBelow(
  world: Pick<WorldLayout, 'blocks' | 'storefronts' | 'hospitals' | 'homeSolids' | 'latigoInteriors' | 'garageInteriors' | 'standaloneInteriors' | 'commercialInteriors' | 'residenceInteriors' | 'structures' | 'grocery'>,
  nearBlocks: readonly number[],
  x: number,
  y: number,
  z: number,
  maxDepth: number,
): number | null {
  let top: number | null = null;
  const offer = (h: number | null): void => {
    if (h !== null && h <= y + 0.14 && h >= y - maxDepth && (top === null || h > top)) top = h;
  };
  offer(interiorFloorHeightAt(world, nearBlocks, x, z));
  for (const idx of nearBlocks) {
    const block = world.blocks[idx];
    if (!block) continue;
    const room = interiorRoomFor(world, block);
    for (const s of blockSolidsFor(block, room, world.structures)) {
      if (x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) offer(s.maxY);
    }
  }
  const structures = world.structures;
  for (const idx of structureIndicesNear(structures.solidCells, x, z, 1)) {
    const solid = structures.solids[idx];
    if (solid) offer(solidSurfaceY(solid, x, z));
  }
  for (const idx of structureIndicesNear(structures.roofCells, x, z, 1)) {
    const roof = structures.roofs[idx];
    if (roof) offer(roofSurfaceY(roof, x, z));
  }
  for (const idx of structureIndicesNear(structures.rampCells, x, z, 1)) {
    const ramp = structures.ramps[idx];
    if (ramp) offer(rampSurfaceY(ramp, x, z));
  }
  if (world.grocery) {
    const fp = world.grocery.store.footprint;
    if (x >= fp.minX && x <= fp.maxX && z >= fp.minZ && z <= fp.maxZ) offer(GROCERY_STORE.floorY);
  }
  return top;
}

export function rayHitsStructures(structures: WorldStructures, origin: Vec3, dir: Vec3, maxDist: number): number | null {
  const cx = origin.x + dir.x * maxDist * 0.5;
  const cz = origin.z + dir.z * maxDist * 0.5;
  const reach = maxDist * 0.55 + 20;
  let best = maxDist;
  let hit = false;
  for (const idx of structureIndicesNear(structures.solidCells, cx, cz, reach)) {
    const solid = structures.solids[idx];
    if (!solid) continue;
    const t = rayHitsOrientedSolid(origin, dir, best, solid);
    if (t !== null && t < best) {
      best = t;
      hit = true;
    }
  }
  for (const idx of structureIndicesNear(structures.roofCells, cx, cz, reach)) {
    const roof = structures.roofs[idx];
    if (!roof) continue;
    const t = rayHitsRoof(origin, dir, best, roof);
    if (t !== null && t < best) {
      best = t;
      hit = true;
    }
  }
  for (const idx of structureIndicesNear(structures.rampCells, cx, cz, reach)) {
    const ramp = structures.ramps[idx];
    if (!ramp) continue;
    const t = rayHitsRamp(origin, dir, best, ramp);
    if (t !== null && t < best) {
      best = t;
      hit = true;
    }
  }
  return hit ? best : null;
}
