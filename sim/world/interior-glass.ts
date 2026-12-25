import { M } from '../dmath.ts';
import type { SimEvent } from '../combat.ts';
import type { Vec3 } from '../vec.ts';
import {
  doorSolids,
  rayHitsDoors,
  shatterDoor,
  shatterGlassDoorsNear,
  type DoorDef,
  type DoorRegistry,
} from './doors.ts';
import type { Push } from './push-geometry.ts';
import {
  orientedSolid,
  pushOutOfSolid,
  rayHitsOrientedSolid,
  solidContainsPoint,
  type OrientedSolid,
} from './roof-geometry.ts';
import type { BuildingSolid } from './storefront.ts';
import type { Footprint } from './vehicle-contact.ts';

export const INTERIOR_GLASS_SPEC = {
  cellMetres: 24,
  shotSlack: 0.05,
  reachSlack: 0.01,
} as const;

export type InteriorGlassKind = 'office-partition' | 'office-window' | 'shop-vitrine';

export interface InteriorGlassInput {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly width: number;
  readonly height: number;
  readonly thickness: number;
  readonly blockIndex: number;
  readonly floorNumber: number;
  readonly kind?: InteriorGlassKind;
}

export interface InteriorGlassPane extends InteriorGlassInput {
  readonly id: number;
  readonly kind: InteriorGlassKind;
  readonly solid: OrientedSolid;
}

export interface InteriorGlassRegistry {
  readonly panes: readonly InteriorGlassPane[];
  readonly broken: Uint8Array;
  readonly brokenIds: Set<number>;
  readonly cells: ReadonlyMap<number, readonly number[]>;
  readonly listeners: Set<(paneId: number) => void>;
  version: number;
}

function cellKey(cx: number, cz: number): number {
  return (cx + 16384) * 32768 + (cz + 16384);
}

export function createInteriorGlassRegistry(inputs: readonly InteriorGlassInput[]): InteriorGlassRegistry {
  const panes: InteriorGlassPane[] = [];
  const cells = new Map<number, number[]>();

  for (let i = 0; i < inputs.length; i++) {
    const entry = inputs[i];
    if (!entry) continue;
    const solid = orientedSolid(
      entry.x,
      entry.z,
      entry.yaw,
      entry.width,
      entry.thickness,
      entry.y,
      entry.y + entry.height,
    );
    const pane: InteriorGlassPane = { ...entry, id: panes.length, kind: entry.kind ?? 'office-partition', solid };
    panes.push(pane);

    const reach = Math.max(entry.width, entry.thickness) * 0.5 + 1;
    const x0 = Math.floor((entry.x - reach) / INTERIOR_GLASS_SPEC.cellMetres);
    const x1 = Math.floor((entry.x + reach) / INTERIOR_GLASS_SPEC.cellMetres);
    const z0 = Math.floor((entry.z - reach) / INTERIOR_GLASS_SPEC.cellMetres);
    const z1 = Math.floor((entry.z + reach) / INTERIOR_GLASS_SPEC.cellMetres);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = cellKey(cx, cz);
        const list = cells.get(key);
        if (list) list.push(pane.id);
        else cells.set(key, [pane.id]);
      }
    }
  }

  return {
    panes,
    broken: new Uint8Array(panes.length),
    brokenIds: new Set(),
    cells,
    listeners: new Set(),
    version: 0,
  };
}

export function shatterInteriorGlass(registry: InteriorGlassRegistry, paneId: number): boolean {
  if (paneId < 0 || paneId >= registry.panes.length || registry.broken[paneId] === 1) return false;
  registry.broken[paneId] = 1;
  registry.brokenIds.add(paneId);
  registry.version++;
  for (const listener of registry.listeners) listener(paneId);
  return true;
}

const seenGlass = new Set<number>();

export function blockedByInteriorGlass(
  registry: InteriorGlassRegistry,
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
): BuildingSolid | null {
  if (registry.panes.length === 0) return null;
  const reach = radius + 4;
  const minCx = Math.floor((x - reach) / INTERIOR_GLASS_SPEC.cellMetres);
  const maxCx = Math.floor((x + reach) / INTERIOR_GLASS_SPEC.cellMetres);
  const minCz = Math.floor((z - reach) / INTERIOR_GLASS_SPEC.cellMetres);
  const maxCz = Math.floor((z + reach) / INTERIOR_GLASS_SPEC.cellMetres);
  const single = minCx === maxCx && minCz === maxCz;

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const list = registry.cells.get(cellKey(cx, cz));
      if (!list) continue;
      for (const id of list) {
        if (!single) {
          if (seenGlass.has(id)) continue;
          seenGlass.add(id);
        }
        if (registry.broken[id] === 1) continue;
        const pane = registry.panes[id];
        if (!pane) continue;
        if (solidContainsPoint(pane.solid, x, y, z, radius, height)) {
          if (!single) seenGlass.clear();
          return {
            minX: pane.solid.minX,
            maxX: pane.solid.maxX,
            minY: pane.solid.minY,
            maxY: pane.solid.maxY,
            minZ: pane.solid.minZ,
            maxZ: pane.solid.maxZ,
          };
        }
      }
    }
  }
  if (!single) seenGlass.clear();
  return null;
}

function withinReach(solid: InteriorGlassPane['solid'], x: number, z: number, extent: number): boolean {
  const reach = extent + INTERIOR_GLASS_SPEC.reachSlack;
  return x + reach >= solid.minX && x - reach <= solid.maxX && z + reach >= solid.minZ && z - reach <= solid.maxZ;
}

export function pushOutOfInteriorGlass(
  registry: InteriorGlassRegistry,
  x: number,
  z: number,
  radius: number,
  bottom: number,
  height: number,
  body?: Footprint,
): Push | null {
  if (registry.panes.length === 0) return null;
  const reach = radius + 4;
  const minCx = Math.floor((x - reach) / INTERIOR_GLASS_SPEC.cellMetres);
  const maxCx = Math.floor((x + reach) / INTERIOR_GLASS_SPEC.cellMetres);
  const minCz = Math.floor((z - reach) / INTERIOR_GLASS_SPEC.cellMetres);
  const maxCz = Math.floor((z + reach) / INTERIOR_GLASS_SPEC.cellMetres);
  const extent = body ? Math.max(radius, body.halfWidth + body.halfLength) : radius;
  let best: Push | null = null;

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const list = registry.cells.get(cellKey(cx, cz));
      if (!list) continue;
      for (const id of list) {
        const pane = registry.panes[id];
        if (!pane || !withinReach(pane.solid, x, z, extent) || registry.broken[id] === 1) continue;
        const hit = pushOutOfSolid(pane.solid, x, z, radius, bottom, height, body);
        if (hit && (!best || hit.depth > best.depth)) best = hit;
      }
    }
  }
  return best;
}

export function rayHitInteriorGlass(
  registry: InteriorGlassRegistry,
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
): { readonly t: number; readonly pane: InteriorGlassPane } | null {
  if (registry.panes.length === 0 || maxDist <= 0) return null;
  const endX = origin.x + dir.x * maxDist;
  const endZ = origin.z + dir.z * maxDist;
  const minCx = Math.floor((Math.min(origin.x, endX) - 4) / INTERIOR_GLASS_SPEC.cellMetres);
  const maxCx = Math.floor((Math.max(origin.x, endX) + 4) / INTERIOR_GLASS_SPEC.cellMetres);
  const minCz = Math.floor((Math.min(origin.z, endZ) - 4) / INTERIOR_GLASS_SPEC.cellMetres);
  const maxCz = Math.floor((Math.max(origin.z, endZ) + 4) / INTERIOR_GLASS_SPEC.cellMetres);
  const single = minCx === maxCx && minCz === maxCz;
  let best = maxDist;
  let hitPane: InteriorGlassPane | null = null;

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const list = registry.cells.get(cellKey(cx, cz));
      if (!list) continue;
      for (const id of list) {
        if (!single) {
          if (seenGlass.has(id)) continue;
          seenGlass.add(id);
        }
        if (registry.broken[id] === 1) continue;
        const pane = registry.panes[id];
        if (!pane) continue;
        const t = rayHitsOrientedSolid(origin, dir, best, pane.solid);
        if (t !== null && t < best) {
          best = t;
          hitPane = pane;
        }
      }
    }
  }
  if (!single) seenGlass.clear();
  return hitPane ? { t: best, pane: hitPane } : null;
}

export function shatterGlassOnShot(
  world: { readonly doors: DoorRegistry; readonly interiorGlass: InteriorGlassRegistry },
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  events: SimEvent[],
  skipDoor?: (door: DoorDef) => boolean,
): boolean {
  const limit = maxDist + INTERIOR_GLASS_SPEC.shotSlack;
  const doorHit = rayHitsDoors(
    world.doors,
    origin,
    dir,
    limit,
    (d) => d.style !== 'glass' || d.storefrontId !== undefined || Boolean(skipDoor?.(d)),
  );
  const paneHit = rayHitInteriorGlass(world.interiorGlass, origin, dir, limit);
  if (!doorHit && !paneHit) return false;

  if (doorHit && (!paneHit || doorHit.t <= paneHit.t)) {
    const def = doorHit.door;
    const state = world.doors.states[def.id];
    const solid = state ? doorSolids(def, state)[0] : undefined;
    if (!shatterDoor(world.doors, def.id)) return false;
    const yaw = solid ? solid.yaw : def.yaw;
    events.push({
      kind: 'glass-shatter',
      x: origin.x + dir.x * doorHit.t,
      y: origin.y + dir.y * doorHit.t,
      z: origin.z + dir.z * doorHit.t,
      yaw,
      width: def.width,
      height: def.height,
      nx: M.sin(yaw),
      nz: M.cos(yaw),
    });
    return true;
  }

  if (paneHit) {
    const pane = paneHit.pane;
    if (!shatterInteriorGlass(world.interiorGlass, pane.id)) return false;
    events.push({
      kind: 'glass-shatter',
      x: origin.x + dir.x * paneHit.t,
      y: origin.y + dir.y * paneHit.t,
      z: origin.z + dir.z * paneHit.t,
      yaw: pane.yaw,
      width: pane.width,
      height: pane.height,
      nx: M.sin(pane.yaw),
      nz: M.cos(pane.yaw),
    });
    return true;
  }
  return false;
}

export function blastInteriorGlass(
  world: { readonly doors: DoorRegistry; readonly interiorGlass: InteriorGlassRegistry },
  x: number,
  y: number,
  z: number,
  radius: number,
  events: SimEvent[],
  skipDoor?: (door: DoorDef) => boolean,
): number {
  if (radius <= 0) return 0;
  let shattered = 0;

  if (world.interiorGlass.panes.length > 0) {
    const search = radius + 4;
    const minCx = Math.floor((x - search) / INTERIOR_GLASS_SPEC.cellMetres);
    const maxCx = Math.floor((x + search) / INTERIOR_GLASS_SPEC.cellMetres);
    const minCz = Math.floor((z - search) / INTERIOR_GLASS_SPEC.cellMetres);
    const maxCz = Math.floor((z + search) / INTERIOR_GLASS_SPEC.cellMetres);
    const single = minCx === maxCx && minCz === maxCz;
    const rSq = radius * radius;

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const list = world.interiorGlass.cells.get(cellKey(cx, cz));
        if (!list) continue;
        for (const id of list) {
          if (!single) {
            if (seenGlass.has(id)) continue;
            seenGlass.add(id);
          }
          if (world.interiorGlass.broken[id] === 1) continue;
          const pane = world.interiorGlass.panes[id];
          if (!pane) continue;
          const s = pane.solid;
          const dx = x - s.x;
          const dz = z - s.z;
          const lx = dx * s.cos - dz * s.sin;
          const lz = dx * s.sin + dz * s.cos;
          const ox = Math.max(0, Math.abs(lx) - s.halfX);
          const oz = Math.max(0, Math.abs(lz) - s.halfZ);
          const oy = y < s.minY ? s.minY - y : y > s.maxY ? y - s.maxY : 0;
          if (ox * ox + oy * oy + oz * oz > rSq) continue;
          if (shatterInteriorGlass(world.interiorGlass, id)) {
            shattered++;
            events.push({
              kind: 'glass-shatter',
              x: pane.x,
              y: pane.y + pane.height * 0.5,
              z: pane.z,
              yaw: pane.yaw,
              width: pane.width,
              height: pane.height,
              nx: M.sin(pane.yaw),
              nz: M.cos(pane.yaw),
            });
          }
        }
      }
    }
    if (!single) seenGlass.clear();
  }

  const shatteredDoors = shatterGlassDoorsNear(world.doors, x, y, z, radius, skipDoor);
  for (const def of shatteredDoors) {
    shattered++;
    events.push({
      kind: 'glass-shatter',
      x: def.x,
      y: def.y + def.height * 0.5,
      z: def.z,
      yaw: def.yaw,
      width: def.width,
      height: def.height,
      nx: M.sin(def.yaw),
      nz: M.cos(def.yaw),
    });
  }

  return shattered;
}
