import { TOWN } from './town.ts';
import { M } from '../dmath.ts';
import { mulberry32 } from '../rng.ts';
import { type FrontageMap, type loadingAccess, buildingFaces, buildingFrontage, cutsStorefrontEntry, DISPLAY_GLASS, displayCaseFrame, FACADE, facadeCharacter, facadeTrim, facadeWindowGrid, isProceduralBuilding } from './building-facade.ts';
import type { LooseProp } from './loose-props.ts';
import type { PatioPart } from './cafe-patio.ts';
import { vitrineBayKey } from './commercial-interiors.ts';
import { nearestRoad, onAnyRoad, roadSample } from './roads.ts';
import { SHOP_CATALOG, SHOP_SIGN_NAMES, SHOP_TYPES, type ShopType } from './shop-catalog.ts';
import { blocksNear, type Block, type WorldLayout } from './world.ts';

export const SHOPFRONT = {
  sill: 0.46,
  headShare: 0.8,
  bayShare: 0.9,
  fasciaGap: 0.08,
  fasciaHeight: 0.6,
  fasciaDepth: 0.36,
  pierClearance: 0.12,
  doorWidth: 1.12,
  slidingWidth: 2.1,
  mullion: 0.1,
  minVitrine: 1.3,
  unitBays: [1, 2, 2, 3, 3],
  nameSpacing: 320,
  maxBistroSets: 2,
  roadProbe: 6,
  roadReach: 15,
  roadFacing: 0.55,
  awningMount: 0.06,
  awningReach: 1.6,
  awningFall: 0.72,
  overhangReach: 2.85,
  overhangFall: 0.3,
  valance: 0.26,
  unitMargin: 0.12,
  bladeOut: 0.95,
  bistroEvery: 2.5,
  bistroSetback: 1.95,
  walk: { halfWidth: 0.64, run: 7, probe: 4, reach: 38, maxOffset: 1, apronLap: 0.75, exit: 0.94, base: -0.06 },
  apronDepth: 3.3, apronTop: 0.055, cornerReach: 1.5, parasolHeight: 2.27,
  tableSize: [0.66, 0.76, 0.66],
  chairSize: [0.44, 0.86, 0.44],
  chairSpread: 0.62,
  doorMargin: 0.14,
  postSize: [0.07, 0.07],
  roadClearance: 0.9,
  seed: 0x5f3759df,
} as const;

export type BayRole = 'display' | 'entry' | 'combo';

export interface Span {
  readonly u: number;
  readonly width: number;
}

export interface ShopBay {
  readonly column: number;
  readonly u: number;
  readonly width: number;
  readonly role: BayRole;
  readonly vitrine: Span | null;
  readonly door: Span | null;
}

export interface ShopFace {
  readonly block: Block;
  readonly quarter: number;
  readonly yaw: number;
  readonly x: number;
  readonly z: number;
  readonly depth: number;
  readonly span: number;
  readonly floorHeight: number;
  readonly road: string;
  readonly along: number;
}

export interface ShopUnit {
  readonly id: number;
  readonly face: ShopFace;
  readonly type: ShopType;
  readonly name: string;
  readonly signIndex: number;
  readonly u: number;
  readonly width: number;
  readonly bays: readonly ShopBay[];
  readonly sill: number;
  readonly head: number;
  readonly sliding: boolean;
  readonly entryDepth: number;
  readonly blade: -1 | 0 | 1;
  readonly variant: number;
}

export interface ShopPatioPiece {
  readonly prop: LooseProp;
  readonly unit: ShopUnit;
  readonly kind: 'table' | 'chair' | 'post';
  readonly part: Omit<PatioPart, 'prop'>;
  readonly yaw: number;
}

export interface ShopDoor {
  readonly unit: ShopUnit;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly u: number;
  readonly width: number;
}

export interface Approach extends ShopDoor {
  readonly run: number;
  readonly access: { x: number; z: number; yaw: number; halfWidth: number; halfLength: number };
}

export interface ShopApron {
  readonly face: ShopFace;
  readonly depth: number;
  readonly from: number;
  readonly to: number;
}

export interface ShopStreet {
  readonly aprons: ReadonlyMap<Block, ReadonlyMap<number, ShopApron>>;
  readonly entries: readonly Approach[];
  readonly aisles: ReturnType<typeof loadingAccess>;
  readonly approach: ReadonlyMap<ShopUnit, Approach>;
  readonly faces: ReadonlyMap<Block, ReadonlyMap<number, readonly ShopUnit[]>>;
  readonly units: readonly ShopUnit[];
  readonly patio: readonly ShopPatioPiece[];
  readonly doors: readonly ShopDoor[];
}

export const faceToWorld = (face: Pick<ShopFace, 'x' | 'z' | 'yaw'>, u: number, outset: number) => {
  const sine = M.sin(face.yaw), cosine = M.cos(face.yaw);
  return { x: face.x + u * cosine + outset * sine, z: face.z - u * sine + outset * cosine };
};

function retailRoad(world: FrontageMap, block: Block, quarter: number, face: { readonly yaw: number; readonly depth: number }, frontage: ReturnType<typeof buildingFrontage>): { readonly road: string; readonly along: number } | null {
  const nx = M.sin(face.yaw), nz = M.cos(face.yaw);
  const cx = frontage.x + nx * face.depth / 2, cz = frontage.z + nz * face.depth / 2;
  const hit = nearestRoad(world.index, cx + nx * SHOPFRONT.roadProbe, cz + nz * SHOPFRONT.roadProbe, SHOPFRONT.roadReach);
  const front = quarter === 0 && (block.kind === 'shop' || block.kind === 'cafe' || block.kind === 'tower');
  const cafeRear = block.kind === 'cafe' && quarter === 2;
  if (!hit) return front || cafeRear ? { road: `block-${Math.round(cx)}-${Math.round(cz)}`, along: 0 } : null;
  const sample = roadSample(hit.road, hit.index);
  const dx = sample.x - cx, dz = sample.z - cz, length = M.hypot(dx, dz);
  const facing = length > 0 && (dx * nx + dz * nz) / length > SHOPFRONT.roadFacing;
  const stretch = { road: hit.road.id, along: hit.index * hit.road.spacing };
  if (front || cafeRear) return stretch;
  if (block.kind === 'house' || block.kind === 'warehouse') return null;
  return facing && hit.road.kind !== 'highway' ? stretch : null;
}

function splitUnits(columns: readonly number[], random: () => number): number[][] {
  const runs: number[][] = [];
  let run: number[] = [];
  for (const column of columns) {
    const last = run[run.length - 1];
    if (last !== undefined && column !== last + 1) {
      runs.push(run);
      run = [];
    }
    run.push(column);
  }
  if (run.length > 0) runs.push(run);
  const units: number[][] = [];
  for (const columnsInRun of runs) {
    let at = 0;
    while (at < columnsInRun.length) {
      const pick = SHOPFRONT.unitBays[Math.floor(random() * SHOPFRONT.unitBays.length)] ?? 2;
      const left = columnsInRun.length - at;
      const size = left - pick === 1 && pick > 1 ? pick - 1 : Math.min(pick, left);
      units.push(columnsInRun.slice(at, at + size));
      at += size;
    }
  }
  return units;
}

function layoutBays(columns: readonly number[], bayCentre: (column: number) => number, width: number, sliding: boolean, random: () => number): ShopBay[] {
  const entryAt = columns.length === 1 ? 0 : Math.floor(random() * columns.length);
  return columns.map((column, i) => {
    const u = bayCentre(column);
    if (i !== entryAt) return { column, u, width, role: 'display', vitrine: { u, width }, door: null };
    const doorWidth = Math.min(sliding ? SHOPFRONT.slidingWidth : SHOPFRONT.doorWidth, width * 0.6);
    const vitrineWidth = width - doorWidth - SHOPFRONT.mullion;
    if (columns.length > 1 || vitrineWidth < SHOPFRONT.minVitrine) {
      return { column, u, width, role: 'entry', vitrine: null, door: { u, width: doorWidth } };
    }
    const side = random() < 0.5 ? -1 : 1;
    return {
      column, u, width, role: 'combo',
      door: { u: u + side * (width - doorWidth) / 2, width: doorWidth },
      vitrine: { u: u - side * (doorWidth + SHOPFRONT.mullion) / 2, width: vitrineWidth },
    };
  });
}

function chooseType(random: () => number, used: ReadonlySet<string>, block: Block, nearby: ReadonlySet<ShopType>): ShopType {
  const named = SHOP_TYPES.filter((type) => SHOP_CATALOG[type].names.some((name) => !used.has(name)));
  const fresh = named.filter((type) => !nearby.has(type));
  const pool = fresh.length > 0 ? fresh : named.length > 0 ? named : SHOP_TYPES;
  const favoured = block.kind === 'cafe' ? pool.filter((type) => SHOP_CATALOG[type].patio) : pool;
  const from = favoured.length > 0 ? favoured : pool;
  return from[Math.floor(random() * from.length)] ?? 'cafe';
}

const plans = new WeakMap<readonly Block[], ShopStreet>();

export function planShopStreet(world: FrontageMap): ShopStreet {
  const cached = plans.get(world.blocks);
  if (cached) return cached;
  const faces = new Map<Block, Map<number, ShopUnit[]>>();
  const units: ShopUnit[] = [];
  const namesByRoad = new Map<string, { readonly name: string; readonly along: number }[]>();
  for (const block of world.blocks) {
    if (!isProceduralBuilding(block) || block.kind === 'house' || block.kind === 'warehouse') continue;
    const frontage = buildingFrontage(world, block);
    const character = facadeCharacter(block.kind, block.tone);
    for (const [quarter, side] of buildingFaces(frontage).entries()) {
      const fronting = retailRoad(world, block, quarter, side, frontage);
      if (!fronting) continue;
      const { road, along } = fronting;
      const { bays, bay, floorHeight, bayCentre } = facadeWindowGrid(side.span, frontage.height, character, frontage.form);
      const random = mulberry32(SHOPFRONT.seed ^ Math.round(block.tone * 0x7fffffff) ^ (quarter * 0x9e3779b1));
      const building = quarter === 0 ?Math.floor(bays / 2) : -1;
      const columns: number[] = [];
      for (let column = 0; column < bays; column++) {
        if (column === building || cutsStorefrontEntry(bayCentre(column), bay, side.entryWidth)) continue;
        columns.push(column);
      }
      if (columns.length === 0) continue;
      const nx = M.sin(side.yaw), nz = M.cos(side.yaw);
      const face: ShopFace = {
        block, quarter, yaw: side.yaw, depth: side.depth, span: side.span, floorHeight, road, along,
        x: frontage.x + nx * side.depth / 2, z: frontage.z + nz * side.depth / 2,
      };
      const piered = block.kind === 'office' || block.kind === 'tower';
      const glazing = piered ? bay - FACADE.pier.plinthWidth - SHOPFRONT.pierClearance : bay * SHOPFRONT.bayShare;
      const named = namesByRoad.get(road) ?? [];
      namesByRoad.set(road, named);
      const used = new Set(named.filter((entry) => Math.abs(entry.along - along) < SHOPFRONT.nameSpacing).map((entry) => entry.name));
      const trim = facadeTrim(block, side, frontage.height, frontage.form);
      const placed: ShopUnit[] = [];
      const onFace = new Set<ShopType>();
      for (const group of splitUnits(columns, random)) {
        const type = chooseType(random, used, block, onFace);
        onFace.add(type);
        const spec = SHOP_CATALOG[type];
        const free = spec.names.filter((name) => !used.has(name));
        const name = free[Math.floor(random() * free.length)] ?? spec.names[0] ?? type;
        used.add(name);
        named.push({ name, along });
        const first = group[0] ?? 0, last = group[group.length - 1] ?? first;
        const u = (bayCentre(first) + bayCentre(last)) / 2;
        const width = (last - first + 1) * bay - SHOPFRONT.unitMargin * 2;
        const head = floorHeight * SHOPFRONT.headShare;
        const bladeRoll = random();
        const layout = layoutBays(group, bayCentre, glazing, spec.slidingDoor, random);
        const entry = layout.find(bay => bay.door);
        const span = entry?.role === 'entry' ? entry : entry?.door;
        let entryDepth = 0;
        if (span) {
          for (const part of trim) {
            if (part.y - part.size[1] / 2 >= head || Math.abs(part.u - span.u) >= (part.size[0] + span.width) / 2) continue;
            entryDepth = Math.max(entryDepth, part.outset + part.size[2] / 2);
          }
        }
        const unit: ShopUnit = {
          id: units.length, face, type, name, signIndex: SHOP_SIGN_NAMES.indexOf(name),
          u, width, sill: SHOPFRONT.sill, head, sliding: spec.slidingDoor,
          bays: layout, entryDepth,
          blade: bladeRoll < spec.blade ? (bladeRoll < spec.blade / 2 ? -1 : 1) : 0,
          variant: Math.floor(random() * 1_000_000),
        };
        units.push(unit);
        placed.push(unit);
      }
      const byQuarter = faces.get(block) ?? new Map<number, ShopUnit[]>();
      byQuarter.set(quarter, placed);
      faces.set(block, byQuarter);
    }
  }
  const entries = planShopDoors(world, units);
  const aisles = entries.map(({ access: a }) => {
    const span = Math.abs(M.sin(a.yaw)) > 0.5;
    return { x: a.x, z: a.z, nx: M.sin(a.yaw), nz: M.cos(a.yaw), halfWidth: span ? a.halfLength : a.halfWidth, halfLength: span ? a.halfWidth : a.halfLength, yaw: 0 };
  });
  const approach = new Map(entries.map((entry) => [entry.unit, entry]));
  const street: ShopStreet = {
    faces, units, entries, aisles, approach, aprons: planAprons(faces, approach),
    patio: planShopPatios(world, units), doors: entries.filter(e => e.unit.sliding),
  };
  plans.set(world.blocks, street);
  return street;
}

function planAprons(faces: ShopStreet['faces'], approach: ShopStreet['approach']): ShopStreet['aprons'] {
  return new Map([...faces].map(([block, sides]) => {
    const depths = new Map([...sides].map(([quarter, units]) => {
      const run = Math.max(0, ...units.map((unit) => approach.get(unit)?.run ?? 0));
      return [quarter, run > SHOPFRONT.apronDepth ? run + SHOPFRONT.walk.apronLap : SHOPFRONT.apronDepth] as const;
    }));
    const corner = (quarter: number, turn: number): number => quarter % 2 === 0 ? depths.get((quarter + turn) % 4) ?? 0 : 0;
    const aprons = new Map<number, ShopApron>();
    for (const [quarter, units] of sides) {
      const face = units[0]?.face;
      if (!face) continue;
      aprons.set(quarter, {
        face, depth: depths.get(quarter) ?? SHOPFRONT.apronDepth,
        from: -face.span / 2 - corner(quarter, 3), to: face.span / 2 + corner(quarter, 1),
      });
    }
    return [block, aprons] as const;
  }));
}

export function shopPavingHeight(world: WorldLayout, x: number, z: number, margin = 0): number {
  const { aprons } = planShopStreet(world);
  for (const index of blocksNear(world, x, z, (SHOPFRONT.walk.run + SHOPFRONT.walk.apronLap) * SHOPFRONT.cornerReach + margin)) {
    const block = world.blocks[index];
    const sides = block && aprons.get(block);
    if (!sides) continue;
    for (const { face: f, depth, from, to } of sides.values()) {
      const sx = M.sin(f.yaw), sz = M.cos(f.yaw);
      const out = (x - f.x) * sx + (z - f.z) * sz, u = (x - f.x) * sz - (z - f.z) * sx;
      if (out >= -margin && out <= depth + margin && u >= from - margin && u <= to + margin) return SHOPFRONT.apronTop;
    }
  }
  return 0;
}

export function shopUnitsOn(world: WorldLayout, block: Block, quarter: number): readonly ShopUnit[] | null {
  return planShopStreet(world).faces.get(block)?.get(quarter) ?? null;
}

export function awningShape(unit: ShopUnit) {
  const overhang = SHOP_CATALOG[unit.type].awningStyle === 'overhang';
  return {
    overhang,
    mount: unit.head + SHOPFRONT.awningMount,
    reach: overhang ? SHOPFRONT.overhangReach : SHOPFRONT.awningReach,
    fall: overhang ? SHOPFRONT.overhangFall : SHOPFRONT.awningFall,
    width: unit.width,
  };
}

function planShopDoors(world: FrontageMap, units: readonly ShopUnit[]): Approach[] {
  const doors: Approach[] = [];
  const { apronDepth, walk } = SHOPFRONT;
  for (const unit of units) {
    const yaw = unit.face.yaw, nx = M.sin(yaw), nz = M.cos(yaw);
    for (const { door } of unit.bays) {
      if (!door) continue;
      const at = faceToWorld(unit.face, door.u, 0);
      const hit = nearestRoad(world.index, at.x + nx * walk.probe, at.z + nz * walk.probe, walk.reach);
      let run: number = apronDepth;
      if (hit && hit.road.kind === 'street') {
        const pt = roadSample(hit.road, hit.index);
        const x = pt.x - at.x, z = pt.z - at.z;
        const end = x * nx + z * nz - hit.road.halfWidth - TOWN.sidewalkWidth;
        if (end > apronDepth && end <= walk.run && Math.abs(x * nz - z * nx) <= walk.maxOffset) run = end;
      }
      const halfLength = (run + walk.exit) / 2;
      const access = { ...faceToWorld(unit.face, door.u, halfLength), yaw, halfWidth: Math.max(walk.halfWidth, door.width / 2), halfLength };
      doors.push({ unit, ...at, yaw, u: door.u, width: door.width, run, access });
    }
  }
  return doors;
}

function planShopPatios(world: FrontageMap, units: readonly ShopUnit[]): ShopPatioPiece[] {
  const pieces: ShopPatioPiece[] = [];
  let tables = 0;
  const clear = (x: number, z: number): boolean => !onAnyRoad(world.index, x, z, SHOPFRONT.roadClearance);
  for (const unit of units) {
    const spec = SHOP_CATALOG[unit.type];
    const { face } = unit;
    const put = (kind: ShopPatioPiece['kind'], u: number, outset: number, size: readonly [number, number, number], material: PatioPart['material']): void => {
      const at = faceToWorld(face, u, outset);
      const yaw = face.yaw;
      const prop: LooseProp = {
        kind: 'loose', model: kind === 'table' ? 'cafe-table' : kind === 'chair' ? 'cafe-chair' : 'awning-post',
        ...at, y: SHOPFRONT.apronTop, yaw, halfWidth: size[0] / 2, halfLength: size[2] / 2,
        height: kind === 'table' && ++tables % 2 === 0 ? SHOPFRONT.parasolHeight : size[1],
      };
      pieces.push({ unit, kind, yaw, prop, part: { material, x: at.x, y: prop.y + size[1] / 2, z: at.z, size } });
    };
    if (spec.awningStyle === 'overhang') {
      const { reach, mount, fall } = awningShape(unit);
      const [post] = SHOPFRONT.postSize;
      for (const side of [-1, 1]) {
        const u = unit.u + side * (unit.width / 2 - post);
        const at = faceToWorld(face, u, reach);
        if (clear(at.x, at.z)) put('post', u, reach, [post, mount - fall, post], 'iron');
      }
    }
    if (!spec.patio) continue;
    const sets = Math.max(1, Math.min(SHOPFRONT.maxBistroSets, Math.floor(unit.width / SHOPFRONT.bistroEvery)));
    const placed: number[] = [];
    for (let i = 0; i < sets; i++) {
      const centreU = unit.u + ((i + 0.5) / sets - 0.5) * unit.width;
      const extent = SHOPFRONT.chairSpread + SHOPFRONT.chairSize[0] / 2 + SHOPFRONT.doorMargin;
      const edges = unit.width / 2 - extent;
      const u = [centreU, unit.u - edges, unit.u + edges].find((candidate) =>
        Math.abs(candidate - unit.u) <= edges &&
        unit.bays.every(({ door }) => !door || Math.abs(candidate - door.u) >= door.width / 2 + extent) &&
        placed.every((other) => Math.abs(candidate - other) > extent * 2));
      if (u === undefined) continue;
      const outset = SHOPFRONT.bistroSetback + (i % 2) * 0.18;
      const centre = faceToWorld(face, u, outset);
      if (!clear(centre.x, centre.z)) continue;
      placed.push(u);
      put('table', u, outset, SHOPFRONT.tableSize, 'wood');
      for (const side of [-1, 1]) put('chair', u + side * SHOPFRONT.chairSpread, outset + side * 0.08, SHOPFRONT.chairSize, 'iron');
    }
  }
  return pieces;
}

export function vitrineBox(unit: ShopUnit, vitrine: Span) {
  const reach = DISPLAY_GLASS.depth + DISPLAY_GLASS.thickness / 2;
  const height = unit.head - unit.sill;
  return { u: vitrine.u, y: unit.sill + height / 2, outset: reach / 2, size: [vitrine.width, height, reach] as const };
}

export function shopfrontObstacles(world: WorldLayout) {
  const street = planShopStreet(world);
  const vitrineGlass = world.commercialInteriors.vitrineGlassByBay;
  const obstacles = [];
  for (const unit of street.units) {
    const { face } = unit;
    for (const bay of unit.bays) {
      if (!bay.vitrine) continue;
      const box = vitrineBox(unit, bay.vitrine);
      const [, glassHeight] = box.size;
      const carved = vitrineGlass.has(vitrineBayKey(unit.id, bay.column));
      const baseBox = carved
        ? { u: bay.vitrine.u, y: unit.sill / 2, outset: box.outset, size: [bay.vitrine.width, unit.sill, box.size[2]] as const }
        : box;
      for (const { u, y, outset, size: [width, height, length] } of [baseBox, ...displayCaseFrame(box.u, box.y, bay.vitrine.width, glassHeight)]) {
        const at = faceToWorld(face, u, outset);
        obstacles.push({
          kind: 'building-trim' as const, x: at.x, y: y - height / 2, z: at.z, yaw: face.yaw,
          height, halfWidth: width / 2, halfLength: length / 2,
        });
      }
    }
  }
  return [...obstacles, ...street.patio.map((item) => item.prop)];
}
