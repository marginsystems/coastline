import { M } from '../dmath.ts';
import { clamp, smoothstep } from '../math.ts';
import type { Vec3 } from '../vec.ts';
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

export const DOOR_SPEC = {
  cellMetres: 32,
  defaultInteractRadius: 2.6,
  wideInteractRadius: 3.4,
  defaultOpenSeconds: 0.42,
  hingeOpenRadians: 1.56,
  slideShare: 0.94,
  rollupClearFraction: 0.92,
  verticalTolerance: 2.1,
  defaultThickness: 0.1,
  swingResetOpen: 0.25,
} as const;

export type DoorKind = 'hinged' | 'sliding' | 'rollup' | 'elevator';
export type DoorVisual = 'managed' | 'external';
export type DoorStyle = 'wood' | 'glass' | 'shutter' | 'elevator' | 'metal';

export interface ElevatorTarget {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export interface DoorDef {
  readonly id: number;
  readonly tag?: string;
  readonly kind: DoorKind;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly width: number;
  readonly height: number;
  readonly thickness: number;
  readonly hingeSide: -1 | 1;
  readonly swingDir: -1 | 1;
  readonly doubleLeaf: boolean;
  readonly openSeconds: number;
  readonly interactRadius: number;
  readonly visual: DoorVisual;
  readonly style: DoorStyle;
  readonly color: number;
  readonly trimColor: number;
  readonly storefrontId?: string;
  readonly ownerProp?: unknown;
  readonly elevatorTarget?: ElevatorTarget;
}

export interface DoorInput {
  readonly tag?: string;
  readonly kind: DoorKind;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly width: number;
  readonly height: number;
  readonly thickness?: number;
  readonly hingeSide?: -1 | 1;
  readonly swingDir?: -1 | 1;
  readonly doubleLeaf?: boolean;
  readonly openSeconds?: number;
  readonly interactRadius?: number;
  readonly visual?: DoorVisual;
  readonly style?: DoorStyle;
  readonly color?: number;
  readonly trimColor?: number;
  readonly storefrontId?: string;
  readonly ownerProp?: unknown;
  readonly elevatorTarget?: ElevatorTarget;
}

export interface DoorState {
  open: number;
  targetOpen: boolean;
  swingSign: -1 | 1;
  shattered: boolean;
  revision: number;
}

export interface DoorRegistry {
  readonly defs: readonly DoorDef[];
  readonly states: readonly DoorState[];
  readonly cells: ReadonlyMap<number, readonly number[]>;
  readonly byTag: ReadonlyMap<string, number>;
  readonly activeIds: Set<number>;
  readonly touchedIds: Set<number>;
  readonly listeners: Set<(doorId: number) => void>;
  version: number;
  revisionVersion: number;
}

export interface DoorHit {
  readonly door: DoorDef;
  readonly state: DoorState;
  readonly dist: number;
}

const cellKey = (cx: number, cz: number): number => (cx + 2048) * 4096 + (cz + 2048);

export function createDoorRegistry(entries: readonly DoorInput[]): DoorRegistry {
  const defs: DoorDef[] = [];
  const states: DoorState[] = [];
  const cells = new Map<number, number[]>();
  const byTag = new Map<string, number>();

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    const def: DoorDef = {
      id: i,
      tag: entry.tag,
      kind: entry.kind,
      label: entry.label,
      x: entry.x,
      y: entry.y,
      z: entry.z,
      yaw: entry.yaw,
      width: entry.width,
      height: entry.height,
      thickness: entry.thickness ?? DOOR_SPEC.defaultThickness,
      hingeSide: entry.hingeSide ?? -1,
      swingDir: entry.swingDir ?? -1,
      doubleLeaf: entry.doubleLeaf ?? false,
      openSeconds: entry.openSeconds ?? DOOR_SPEC.defaultOpenSeconds,
      interactRadius: entry.interactRadius ?? (entry.width > 2.4 ? DOOR_SPEC.wideInteractRadius : DOOR_SPEC.defaultInteractRadius),
      visual: entry.visual ?? 'managed',
      style: entry.style ?? (entry.kind === 'rollup' ? 'shutter' : entry.kind === 'elevator' ? 'elevator' : entry.kind === 'sliding' ? 'glass' : 'wood'),
      color: entry.color ?? 0x6b4c35,
      trimColor: entry.trimColor ?? 0x2c3236,
      storefrontId: entry.storefrontId,
      ownerProp: entry.ownerProp,
      elevatorTarget: entry.elevatorTarget,
    };
    defs.push(def);
    states.push({ open: 0, targetOpen: false, swingSign: def.swingDir, shattered: false, revision: 0 });
    if (def.tag) byTag.set(def.tag, def.id);

    const reach = Math.max(def.width, def.interactRadius) + 1;
    const x0 = Math.floor((def.x - reach) / DOOR_SPEC.cellMetres);
    const x1 = Math.floor((def.x + reach) / DOOR_SPEC.cellMetres);
    const z0 = Math.floor((def.z - reach) / DOOR_SPEC.cellMetres);
    const z1 = Math.floor((def.z + reach) / DOOR_SPEC.cellMetres);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = cellKey(cx, cz);
        const list = cells.get(key);
        if (list) list.push(def.id);
        else cells.set(key, [def.id]);
      }
    }
  }

  return { defs, states, cells, byTag, activeIds: new Set(), touchedIds: new Set(), listeners: new Set(), version: 0, revisionVersion: 0 };
}

function notifyDoor(registry: DoorRegistry, doorId: number): void {
  for (const listener of registry.listeners) listener(doorId);
}

export function doorStateByTag(registry: DoorRegistry, tag: string): DoorState | null {
  const id = registry.byTag.get(tag);
  return id === undefined ? null : (registry.states[id] ?? null);
}

export function swingAwaySign(door: DoorDef, fromX: number, fromZ: number): -1 | 1 {
  const nx = M.sin(door.yaw);
  const nz = M.cos(door.yaw);
  const side = (fromX - door.x) * nx + (fromZ - door.z) * nz;
  if (Math.abs(side) < 1e-4) return door.swingDir;
  return side >= 0 ? -1 : 1;
}

export function toggleDoor(registry: DoorRegistry, doorId: number, fromX?: number, fromZ?: number): boolean | null {
  const def = registry.defs[doorId];
  const state = registry.states[doorId];
  if (!def || !state || state.shattered) return null;
  state.targetOpen = !state.targetOpen;
  if (state.targetOpen && def.kind === 'hinged' && fromX !== undefined && fromZ !== undefined && state.open <= DOOR_SPEC.swingResetOpen) {
    state.swingSign = swingAwaySign(def, fromX, fromZ);
  }
  state.revision++;
  registry.touchedIds.add(doorId);
  const target = state.targetOpen ? 1 : 0;
  if (state.open !== target) registry.activeIds.add(doorId);
  else registry.activeIds.delete(doorId);
  registry.version++;
  registry.revisionVersion++;
  notifyDoor(registry, doorId);
  return state.targetOpen;
}

export function openDoorDirectional(
  registry: DoorRegistry,
  doorId: number,
  fromX: number,
  fromZ: number,
  kickOpen = 0,
): boolean {
  const def = registry.defs[doorId];
  const state = registry.states[doorId];
  if (!def || !state || def.kind === 'elevator' || state.shattered) return false;
  if (state.targetOpen && state.open >= Math.max(0.85, kickOpen)) return false;
  if (def.kind === 'hinged' && state.open <= DOOR_SPEC.swingResetOpen) {
    state.swingSign = swingAwaySign(def, fromX, fromZ);
  }
  const changed = setDoorOpen(registry, doorId, true, false);
  if (kickOpen > state.open) {
    state.open = clamp(kickOpen, 0, 1);
    if (state.open < 1) registry.activeIds.add(doorId);
    else registry.activeIds.delete(doorId);
    if (!changed) registry.version++;
    notifyDoor(registry, doorId);
    return true;
  }
  return changed;
}

export function shatterDoor(registry: DoorRegistry, doorId: number): boolean {
  const def = registry.defs[doorId];
  const state = registry.states[doorId];
  if (!def || !state || def.style !== 'glass' || state.shattered) return false;
  state.shattered = true;
  state.targetOpen = true;
  state.open = 1;
  state.revision++;
  registry.touchedIds.add(doorId);
  registry.activeIds.delete(doorId);
  registry.version++;
  registry.revisionVersion++;
  notifyDoor(registry, doorId);
  return true;
}

export function cloneDoorRegistry(registry: DoorRegistry): DoorRegistry {
  return {
    defs: registry.defs,
    states: registry.states.map((s) => ({ open: s.open, targetOpen: s.targetOpen, swingSign: s.swingSign, shattered: s.shattered, revision: s.revision })),
    cells: registry.cells,
    byTag: registry.byTag,
    activeIds: new Set(registry.activeIds),
    touchedIds: new Set(registry.touchedIds),
    listeners: new Set(),
    version: registry.version,
    revisionVersion: registry.revisionVersion,
  };
}

export function applyDoorSync(
  registry: DoorRegistry,
  doorId: number,
  targetOpen: boolean,
  revision: number,
  snap = false,
  shattered = false,
): boolean {
  const def = registry.defs[doorId];
  const state = registry.states[doorId];
  if (!def || !state || def.kind === 'elevator') return false;
  if (shattered && def.style !== 'glass') return false;
  if (state.shattered) return false;
  if (revision < state.revision) return false;
  if (revision === state.revision && !shattered && (!targetOpen || state.targetOpen)) return false;
  state.shattered = shattered;
  state.targetOpen = shattered ? true : targetOpen;
  state.revision = revision;
  if (shattered) state.open = 1;
  else if (snap) state.open = targetOpen ? 1 : 0;
  registry.touchedIds.add(doorId);
  const target = state.targetOpen ? 1 : 0;
  if (!state.shattered && state.open !== target) registry.activeIds.add(doorId);
  else registry.activeIds.delete(doorId);
  registry.version++;
  registry.revisionVersion++;
  notifyDoor(registry, doorId);
  return true;
}

export function setDoorOpen(registry: DoorRegistry, doorId: number, open: boolean, snap = false): boolean {
  const state = registry.states[doorId];
  if (!state || state.shattered) return false;
  const nextOpen = snap ? (open ? 1 : 0) : state.open;
  if (state.targetOpen === open && state.open === nextOpen) return false;
  state.targetOpen = open;
  state.open = nextOpen;
  state.revision++;
  registry.touchedIds.add(doorId);
  const target = state.targetOpen ? 1 : 0;
  if (state.open !== target) registry.activeIds.add(doorId);
  else registry.activeIds.delete(doorId);
  registry.version++;
  registry.revisionVersion++;
  notifyDoor(registry, doorId);
  return true;
}

export function stepDoors(registry: DoorRegistry, dt: number): boolean {
  if (registry.activeIds.size === 0) return false;
  let moved = false;
  for (const id of Array.from(registry.activeIds)) {
    const def = registry.defs[id];
    const state = registry.states[id];
    if (!def || !state) {
      registry.activeIds.delete(id);
      continue;
    }
    const target = state.targetOpen ? 1 : 0;
    if (state.open === target) {
      registry.activeIds.delete(id);
      continue;
    }
    const rate = dt / Math.max(0.05, def.openSeconds);
    const next = target > state.open ? Math.min(1, state.open + rate) : Math.max(0, state.open - rate);
    if (next !== state.open) {
      state.open = next;
      moved = true;
      notifyDoor(registry, id);
    }
    if (state.open === target) registry.activeIds.delete(id);
  }
  if (moved) registry.version++;
  return moved;
}

export function doorAngle(door: DoorDef, open: number, swingSign?: -1 | 1): number {
  return door.hingeSide * (swingSign ?? door.swingDir) * smoothstep(0, 1, clamp(open, 0, 1)) * DOOR_SPEC.hingeOpenRadians;
}

export function doorSolids(door: DoorDef, state: DoorState): readonly OrientedSolid[] {
  if (door.kind === 'elevator' || state.shattered) return [];
  const eased = smoothstep(0, 1, clamp(state.open, 0, 1));
  const c = M.cos(door.yaw);
  const s = M.sin(door.yaw);
  const toWorld = (lx: number, lz: number): { readonly x: number; readonly z: number } => ({
    x: door.x + lx * c + lz * s,
    z: door.z - lx * s + lz * c,
  });

  if (door.kind === 'rollup') {
    if (eased >= DOOR_SPEC.rollupClearFraction) return [];
    const bottom = door.y + door.height * eased;
    const top = door.y + door.height;
    if (top - bottom <= 0.08) return [];
    return [orientedSolid(door.x, door.z, door.yaw, door.width, door.thickness, bottom, top)];
  }

  if (door.kind === 'sliding') {
    if (door.doubleLeaf) {
      const leafW = door.width * 0.5;
      const exposed = Math.max(0.06, leafW * (1 - eased * DOOR_SPEC.slideShare));
      const offset = leafW - exposed * 0.5;
      const left = toWorld(-offset, 0);
      const right = toWorld(offset, 0);
      return [
        orientedSolid(left.x, left.z, door.yaw, exposed, door.thickness, door.y, door.y + door.height),
        orientedSolid(right.x, right.z, door.yaw, exposed, door.thickness, door.y, door.y + door.height),
      ];
    }
    const exposed = Math.max(0.06, door.width * (1 - eased * DOOR_SPEC.slideShare));
    const offset = door.hingeSide * (door.width * 0.5 - exposed * 0.5);
    const center = toWorld(offset, 0);
    return [orientedSolid(center.x, center.z, door.yaw, exposed, door.thickness, door.y, door.y + door.height)];
  }

  const angle = doorAngle(door, state.open, state.swingSign);
  const hx = door.hingeSide * door.width * 0.5;
  const dx = -hx;
  const ca = M.cos(angle);
  const sa = M.sin(angle);
  const lx = hx + dx * ca;
  const lz = -dx * sa;
  const center = toWorld(lx, lz);
  return [orientedSolid(center.x, center.z, door.yaw + angle, door.width, door.thickness, door.y, door.y + door.height)];
}

export function doorPromptLabel(door: DoorDef, state: DoorState): string {
  if (door.kind === 'elevator') return `[F] ${door.label}`;
  return `[F] ${state.targetOpen ? 'Close' : 'Open'} ${door.label}`;
}

const seenDoor = new Set<number>();

export function nearestDoor(
  registry: DoorRegistry,
  x: number,
  y: number,
  z: number,
  maxDist = DOOR_SPEC.wideInteractRadius,
  skip?: (door: DoorDef) => boolean,
): DoorHit | null {
  if (registry.defs.length === 0) return null;
  const minCx = Math.floor((x - maxDist) / DOOR_SPEC.cellMetres);
  const maxCx = Math.floor((x + maxDist) / DOOR_SPEC.cellMetres);
  const minCz = Math.floor((z - maxDist) / DOOR_SPEC.cellMetres);
  const maxCz = Math.floor((z + maxDist) / DOOR_SPEC.cellMetres);
  const single = minCx === maxCx && minCz === maxCz;
  let best: DoorHit | null = null;

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const list = registry.cells.get(cellKey(cx, cz));
      if (!list) continue;
      for (const id of list) {
        if (!single) {
          if (seenDoor.has(id)) continue;
          seenDoor.add(id);
        }
        const door = registry.defs[id];
        const state = registry.states[id];
        if (!door || !state || state.shattered || skip?.(door)) continue;
        if (y + DOOR_SPEC.verticalTolerance < door.y || y > door.y + door.height + 0.6) continue;
        const dist = M.hypot(door.x - x, door.z - z);
        const reach = Math.min(maxDist, door.interactRadius);
        if (dist <= reach && (!best || dist < best.dist)) {
          best = { door, state, dist };
        }
      }
    }
  }
  if (!single) seenDoor.clear();
  return best;
}

function withinSwing(door: DoorDef, x: number, z: number, extent: number): boolean {
  const swing = extent + door.width * 2 + door.thickness;
  return Math.abs(x - door.x) <= swing && Math.abs(z - door.z) <= swing;
}

export function pushOutOfDoors(
  registry: DoorRegistry,
  x: number,
  z: number,
  radius: number,
  bottom: number,
  height: number,
  body?: Footprint,
  skip?: (door: DoorDef) => boolean,
): Push | null {
  if (registry.defs.length === 0) return null;
  const minCx = Math.floor((x - radius) / DOOR_SPEC.cellMetres);
  const maxCx = Math.floor((x + radius) / DOOR_SPEC.cellMetres);
  const minCz = Math.floor((z - radius) / DOOR_SPEC.cellMetres);
  const maxCz = Math.floor((z + radius) / DOOR_SPEC.cellMetres);
  const single = minCx === maxCx && minCz === maxCz;
  const extent = body ? Math.max(radius, body.halfWidth + body.halfLength) : radius;
  let best: Push | null = null;

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const list = registry.cells.get(cellKey(cx, cz));
      if (!list) continue;
      for (const id of list) {
        const door = registry.defs[id];
        const state = registry.states[id];
        if (!door || !state || door.kind === 'elevator' || !withinSwing(door, x, z, extent)) continue;
        if (bottom >= door.y + door.height || bottom + height <= door.y) continue;
        if (!single) {
          if (seenDoor.has(id)) continue;
          seenDoor.add(id);
        }
        if (skip?.(door)) continue;
        for (const solid of doorSolids(door, state)) {
          const push = pushOutOfSolid(solid, x, z, radius, bottom, height, body);
          if (push && (!best || push.depth > best.depth)) best = push;
        }
      }
    }
  }
  if (!single) seenDoor.clear();
  return best;
}

export function blockedByDoors(
  registry: DoorRegistry,
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
  skip?: (door: DoorDef) => boolean,
): BuildingSolid | null {
  if (registry.defs.length === 0) return null;
  const minCx = Math.floor((x - radius) / DOOR_SPEC.cellMetres);
  const maxCx = Math.floor((x + radius) / DOOR_SPEC.cellMetres);
  const minCz = Math.floor((z - radius) / DOOR_SPEC.cellMetres);
  const maxCz = Math.floor((z + radius) / DOOR_SPEC.cellMetres);
  const single = minCx === maxCx && minCz === maxCz;
  let hit: BuildingSolid | null = null;

  for (let cx = minCx; cx <= maxCx && !hit; cx++) {
    for (let cz = minCz; cz <= maxCz && !hit; cz++) {
      const list = registry.cells.get(cellKey(cx, cz));
      if (!list) continue;
      for (const id of list) {
        const door = registry.defs[id];
        const state = registry.states[id];
        if (!door || !state || door.kind === 'elevator' || !withinSwing(door, x, z, radius)) continue;
        if (y >= door.y + door.height || y + height <= door.y) continue;
        if (!single) {
          if (seenDoor.has(id)) continue;
          seenDoor.add(id);
        }
        if (skip?.(door)) continue;
        for (const solid of doorSolids(door, state)) {
          if (solidContainsPoint(solid, x, y, z, radius, height)) {
            hit = { minX: solid.minX, maxX: solid.maxX, minZ: solid.minZ, maxZ: solid.maxZ, minY: solid.minY, maxY: solid.maxY };
            break;
          }
        }
        if (hit) break;
      }
    }
  }
  if (!single) seenDoor.clear();
  return hit;
}

export function rayHitsDoors(
  registry: DoorRegistry,
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  skip?: (door: DoorDef) => boolean,
): { readonly t: number; readonly door: DoorDef } | null {
  if (registry.defs.length === 0) return null;
  const cx = origin.x + dir.x * maxDist * 0.5;
  const cz = origin.z + dir.z * maxDist * 0.5;
  const reach = maxDist * 0.55 + 6;
  const minCx = Math.floor((cx - reach) / DOOR_SPEC.cellMetres);
  const maxCx = Math.floor((cx + reach) / DOOR_SPEC.cellMetres);
  const minCz = Math.floor((cz - reach) / DOOR_SPEC.cellMetres);
  const maxCz = Math.floor((cz + reach) / DOOR_SPEC.cellMetres);
  const single = minCx === maxCx && minCz === maxCz;
  let best = maxDist;
  let hitDoor: DoorDef | null = null;

  for (let gx = minCx; gx <= maxCx; gx++) {
    for (let gz = minCz; gz <= maxCz; gz++) {
      const list = registry.cells.get(cellKey(gx, gz));
      if (!list) continue;
      for (const id of list) {
        if (!single) {
          if (seenDoor.has(id)) continue;
          seenDoor.add(id);
        }
        const door = registry.defs[id];
        const state = registry.states[id];
        if (!door || !state || door.kind === 'elevator' || skip?.(door)) continue;
        for (const solid of doorSolids(door, state)) {
          const t = rayHitsOrientedSolid(origin, dir, best, solid);
          if (t !== null && t < best) {
            best = t;
            hitDoor = door;
          }
        }
      }
    }
  }
  if (!single) seenDoor.clear();
  return hitDoor ? { t: best, door: hitDoor } : null;
}

export function triggerNearestDoor(
  registry: DoorRegistry,
  x: number,
  y: number,
  z: number,
  skip?: (door: DoorDef) => boolean,
): { readonly door: DoorDef; readonly open: boolean } | null {
  const hit = nearestDoor(registry, x, y, z, DOOR_SPEC.wideInteractRadius, skip);
  if (!hit) return null;
  if (hit.door.kind === 'elevator') {
    return { door: hit.door, open: true };
  }
  const open = toggleDoor(registry, hit.door.id, x, z);
  return open === null ? null : { door: hit.door, open };
}

export function openRollupsNearVehicle(
  registry: DoorRegistry,
  x: number,
  y: number,
  z: number,
  yaw: number,
  speed: number,
  honking: boolean,
  skip?: (door: DoorDef) => boolean,
): DoorDef[] {
  if (registry.defs.length === 0) return [];
  if (!honking && (Math.abs(speed) < 0.6 || Math.abs(speed) > 14)) return [];
  const reach = honking ? 9.5 : 6.2;
  const fx = M.sin(yaw);
  const fz = M.cos(yaw);
  const minCx = Math.floor((x - reach) / DOOR_SPEC.cellMetres);
  const maxCx = Math.floor((x + reach) / DOOR_SPEC.cellMetres);
  const minCz = Math.floor((z - reach) / DOOR_SPEC.cellMetres);
  const maxCz = Math.floor((z + reach) / DOOR_SPEC.cellMetres);
  const single = minCx === maxCx && minCz === maxCz;
  const opened: DoorDef[] = [];

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const list = registry.cells.get(cellKey(cx, cz));
      if (!list) continue;
      for (const id of list) {
        if (!single) {
          if (seenDoor.has(id)) continue;
          seenDoor.add(id);
        }
        const door = registry.defs[id];
        const state = registry.states[id];
        if (!door || !state || door.kind !== 'rollup' || state.targetOpen || skip?.(door)) continue;
        if (Math.abs(door.y - y) > 2.2) continue;
        const dx = door.x - x;
        const dz = door.z - z;
        const dist = M.hypot(dx, dz);
        if (dist > reach) continue;
        if (!honking && dist > 2.4) {
          const toDot = (dx * fx + dz * fz) / Math.max(0.01, dist);
          if (speed < -0.5 ? toDot > -0.25 : toDot < 0.25) continue;
        }
        if (openDoorDirectional(registry, id, x, z)) opened.push(door);
      }
    }
  }
  if (!single) seenDoor.clear();
  return opened;
}

export function bargeDoorIfSprinting(
  registry: DoorRegistry,
  x: number,
  y: number,
  z: number,
  vx: number,
  vz: number,
  sprinting: boolean,
  skip?: (door: DoorDef) => boolean,
): DoorDef | null {
  if (!sprinting || registry.defs.length === 0) return null;
  const speed = M.hypot(vx, vz);
  if (speed < 3.2) return null;
  const reach = 1.18;
  const dirX = vx / speed;
  const dirZ = vz / speed;
  const minCx = Math.floor((x - reach) / DOOR_SPEC.cellMetres);
  const maxCx = Math.floor((x + reach) / DOOR_SPEC.cellMetres);
  const minCz = Math.floor((z - reach) / DOOR_SPEC.cellMetres);
  const maxCz = Math.floor((z + reach) / DOOR_SPEC.cellMetres);
  const single = minCx === maxCx && minCz === maxCz;
  let best: DoorDef | null = null;
  let bestDist = reach;

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const list = registry.cells.get(cellKey(cx, cz));
      if (!list) continue;
      for (const id of list) {
        if (!single) {
          if (seenDoor.has(id)) continue;
          seenDoor.add(id);
        }
        const door = registry.defs[id];
        const state = registry.states[id];
        if (!door || !state || door.kind !== 'hinged' || state.shattered || state.targetOpen || state.open > DOOR_SPEC.swingResetOpen || skip?.(door)) continue;
        if (y + DOOR_SPEC.verticalTolerance < door.y || y > door.y + door.height + 0.4) continue;
        const dx = door.x - x;
        const dz = door.z - z;
        const dist = M.hypot(dx, dz);
        if (dist > bestDist) continue;
        if (dist > 0.2 && (dx * dirX + dz * dirZ) / dist < 0.25) continue;
        best = door;
        bestDist = dist;
      }
    }
  }
  if (!single) seenDoor.clear();
  if (!best) return null;
  return openDoorDirectional(registry, best.id, x, z, 0.24) ? best : null;
}

export function blastDoorsNear(
  registry: DoorRegistry,
  x: number,
  y: number,
  z: number,
  radius: number,
  skip?: (door: DoorDef) => boolean,
): DoorDef[] {
  if (registry.defs.length === 0 || radius <= 0) return [];
  const minCx = Math.floor((x - radius) / DOOR_SPEC.cellMetres);
  const maxCx = Math.floor((x + radius) / DOOR_SPEC.cellMetres);
  const minCz = Math.floor((z - radius) / DOOR_SPEC.cellMetres);
  const maxCz = Math.floor((z + radius) / DOOR_SPEC.cellMetres);
  const single = minCx === maxCx && minCz === maxCz;
  const affected: DoorDef[] = [];

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const list = registry.cells.get(cellKey(cx, cz));
      if (!list) continue;
      for (const id of list) {
        if (!single) {
          if (seenDoor.has(id)) continue;
          seenDoor.add(id);
        }
        const door = registry.defs[id];
        const state = registry.states[id];
        if (!door || !state || door.kind === 'elevator' || state.shattered || skip?.(door)) continue;
        const dist = M.hypot(M.hypot(door.x - x, door.z - z), door.y + door.height * 0.5 - y);
        if (dist > radius) continue;
        if (openDoorDirectional(registry, id, x, z, 0.48)) affected.push(door);
      }
    }
  }
  if (!single) seenDoor.clear();
  return affected;
}

export function shatterGlassDoorsNear(
  registry: DoorRegistry,
  x: number,
  y: number,
  z: number,
  radius: number,
  skip?: (door: DoorDef) => boolean,
): DoorDef[] {
  if (registry.defs.length === 0 || radius <= 0) return [];
  const minCx = Math.floor((x - radius) / DOOR_SPEC.cellMetres);
  const maxCx = Math.floor((x + radius) / DOOR_SPEC.cellMetres);
  const minCz = Math.floor((z - radius) / DOOR_SPEC.cellMetres);
  const maxCz = Math.floor((z + radius) / DOOR_SPEC.cellMetres);
  const single = minCx === maxCx && minCz === maxCz;
  const shattered: DoorDef[] = [];

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const list = registry.cells.get(cellKey(cx, cz));
      if (!list) continue;
      for (const id of list) {
        if (!single) {
          if (seenDoor.has(id)) continue;
          seenDoor.add(id);
        }
        const door = registry.defs[id];
        const state = registry.states[id];
        if (!door || !state || door.style !== 'glass' || door.storefrontId !== undefined || state.shattered || skip?.(door)) continue;
        const dist = M.hypot(M.hypot(door.x - x, door.z - z), door.y + door.height * 0.5 - y);
        if (dist > radius) continue;
        if (shatterDoor(registry, id)) shattered.push(door);
      }
    }
  }
  if (!single) seenDoor.clear();
  return shattered;
}

