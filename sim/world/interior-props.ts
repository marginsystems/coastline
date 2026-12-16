import { M } from '../dmath.ts';
import type { SimEvent } from '../combat.ts';
import { clamp } from '../math.ts';
import type { Vec3 } from '../vec.ts';

export type InteriorPropKind =
  | 'fuel-drum'
  | 'propane-tank'
  | 'server-node'
  | 'monitor'
  | 'tv'
  | 'lamp'
  | 'vase'
  | 'bottle-crate'
  | 'office-chair'
  | 'barstool'
  | 'crate'
  | 'box'
  | 'plant-pot'
  | 'tire-stack'
  | 'toolbox'
  | 'trash-bin';

export type InteriorPropBehavior = 'explosive' | 'fragile' | 'movable';

export interface InteriorPropSpec {
  readonly behavior: InteriorPropBehavior;
  readonly halfX: number;
  readonly halfY: number;
  readonly halfZ: number;
  readonly radius: number;
  readonly mass: number;
  readonly integrity: number;
  readonly bounce: number;
  readonly drag: number;
  readonly blastRadius: number;
  readonly blastDamage: number;
  readonly blastImpulse: number;
}

export const INTERIOR_PROP_CELL = 24;

export const INTERIOR_PROP_BLAST = {
  vehicleDamage: 180,
  buildDamage: 220,
  copDamageDivisor: 55,
} as const;

export const INTERIOR_PROP_SPECS: Readonly<Record<InteriorPropKind, InteriorPropSpec>> = {
  'fuel-drum': { behavior: 'explosive', halfX: 0.3, halfY: 0.46, halfZ: 0.3, radius: 0.32, mass: 2.2, integrity: 30, bounce: 0.28, drag: 5.2, blastRadius: 6.5, blastDamage: 92, blastImpulse: 12.5 },
  'propane-tank': { behavior: 'explosive', halfX: 0.22, halfY: 0.42, halfZ: 0.22, radius: 0.24, mass: 1.5, integrity: 22, bounce: 0.34, drag: 4.8, blastRadius: 5.8, blastDamage: 84, blastImpulse: 11.2 },
  'server-node': { behavior: 'explosive', halfX: 0.28, halfY: 0.54, halfZ: 0.26, radius: 0.3, mass: 2.6, integrity: 34, bounce: 0.22, drag: 6.0, blastRadius: 6.2, blastDamage: 88, blastImpulse: 11.5 },
  monitor: { behavior: 'fragile', halfX: 0.26, halfY: 0.24, halfZ: 0.14, radius: 0.24, mass: 0.7, integrity: 14, bounce: 0.25, drag: 6.5, blastRadius: 0, blastDamage: 0, blastImpulse: 0 },
  tv: { behavior: 'fragile', halfX: 0.42, halfY: 0.3, halfZ: 0.14, radius: 0.36, mass: 1.1, integrity: 18, bounce: 0.22, drag: 6.2, blastRadius: 0, blastDamage: 0, blastImpulse: 0 },
  lamp: { behavior: 'fragile', halfX: 0.18, halfY: 0.68, halfZ: 0.18, radius: 0.2, mass: 0.6, integrity: 12, bounce: 0.28, drag: 5.6, blastRadius: 0, blastDamage: 0, blastImpulse: 0 },
  vase: { behavior: 'fragile', halfX: 0.17, halfY: 0.28, halfZ: 0.17, radius: 0.18, mass: 0.55, integrity: 10, bounce: 0.2, drag: 6.4, blastRadius: 0, blastDamage: 0, blastImpulse: 0 },
  'bottle-crate': { behavior: 'fragile', halfX: 0.24, halfY: 0.19, halfZ: 0.2, radius: 0.24, mass: 0.85, integrity: 14, bounce: 0.24, drag: 6.0, blastRadius: 0, blastDamage: 0, blastImpulse: 0 },
  'office-chair': { behavior: 'movable', halfX: 0.3, halfY: 0.46, halfZ: 0.3, radius: 0.32, mass: 0.9, integrity: 65, bounce: 0.36, drag: 3.2, blastRadius: 0, blastDamage: 0, blastImpulse: 0 },
  barstool: { behavior: 'movable', halfX: 0.22, halfY: 0.37, halfZ: 0.22, radius: 0.24, mass: 0.65, integrity: 50, bounce: 0.38, drag: 3.8, blastRadius: 0, blastDamage: 0, blastImpulse: 0 },
  crate: { behavior: 'movable', halfX: 0.34, halfY: 0.32, halfZ: 0.34, radius: 0.36, mass: 1.45, integrity: 75, bounce: 0.26, drag: 5.5, blastRadius: 0, blastDamage: 0, blastImpulse: 0 },
  box: { behavior: 'movable', halfX: 0.28, halfY: 0.24, halfZ: 0.26, radius: 0.28, mass: 0.6, integrity: 40, bounce: 0.34, drag: 4.5, blastRadius: 0, blastDamage: 0, blastImpulse: 0 },
  'plant-pot': { behavior: 'movable', halfX: 0.24, halfY: 0.42, halfZ: 0.24, radius: 0.25, mass: 1.2, integrity: 45, bounce: 0.22, drag: 5.8, blastRadius: 0, blastDamage: 0, blastImpulse: 0 },
  'tire-stack': { behavior: 'movable', halfX: 0.32, halfY: 0.36, halfZ: 0.32, radius: 0.34, mass: 1.65, integrity: 90, bounce: 0.46, drag: 4.4, blastRadius: 0, blastDamage: 0, blastImpulse: 0 },
  toolbox: { behavior: 'movable', halfX: 0.28, halfY: 0.19, halfZ: 0.18, radius: 0.26, mass: 1.0, integrity: 60, bounce: 0.28, drag: 5.4, blastRadius: 0, blastDamage: 0, blastImpulse: 0 },
  'trash-bin': { behavior: 'movable', halfX: 0.19, halfY: 0.25, halfZ: 0.19, radius: 0.2, mass: 0.55, integrity: 40, bounce: 0.38, drag: 4.2, blastRadius: 0, blastDamage: 0, blastImpulse: 0 },
};

export interface InteriorPropDef {
  readonly id: number;
  readonly kind: InteriorPropKind;
  readonly behavior: InteriorPropBehavior;
  readonly spawnX: number;
  readonly spawnY: number;
  readonly spawnZ: number;
  readonly floorY: number;
  readonly yaw: number;
  readonly halfX: number;
  readonly halfY: number;
  readonly halfZ: number;
  readonly radius: number;
  readonly mass: number;
  readonly maxIntegrity: number;
}

export interface InteriorPropState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  roll: number;
  vYaw: number;
  vPitch: number;
  vRoll: number;
  integrity: number;
  broken: boolean;
  exploded: boolean;
  fuse: number;
  attackerId: number;
  cellKey: number;
  active: boolean;
}

export interface InteriorPropRegistry {
  readonly defs: readonly InteriorPropDef[];
  readonly states: InteriorPropState[];
  readonly cells: Map<number, number[]>;
  readonly activeIds: Set<number>;
  version: number;
}

export interface InteriorPropHit {
  readonly id: number;
  readonly t: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly def: InteriorPropDef;
}

export interface InteriorPropDamageResult {
  readonly hit: boolean;
  readonly shattered: boolean;
  readonly detonated: boolean;
  readonly kind: InteriorPropKind;
  readonly behavior: InteriorPropBehavior;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface InteriorPropBlastInfo {
  readonly propId: number;
  readonly propKind: InteriorPropKind;
  readonly attackerId: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly maxDamage: number;
}

export interface InteriorPropPlacement {
  readonly kind: InteriorPropKind;
  readonly x: number;
  readonly floorY: number;
  readonly z: number;
  readonly yaw: number;
}

export type PropWallPush = (
  x: number,
  z: number,
  radius: number,
  bottom: number,
  height: number,
) => { readonly x: number; readonly z: number; readonly nx: number; readonly nz: number } | null;

function cellCoord(v: number): number {
  return Math.floor(v / INTERIOR_PROP_CELL);
}

function cellKeyOf(cx: number, cz: number): number {
  return (cx + 1024) * 2048 + (cz + 1024);
}

function insertCell(cells: Map<number, number[]>, key: number, id: number): void {
  let bucket = cells.get(key);
  if (!bucket) {
    bucket = [];
    cells.set(key, bucket);
  }
  bucket.push(id);
}

function moveCell(registry: InteriorPropRegistry, id: number, state: InteriorPropState): void {
  const nextKey = cellKeyOf(cellCoord(state.x), cellCoord(state.z));
  if (nextKey === state.cellKey) return;
  const oldBucket = registry.cells.get(state.cellKey);
  if (oldBucket) {
    const idx = oldBucket.indexOf(id);
    if (idx >= 0) {
      oldBucket[idx] = oldBucket[oldBucket.length - 1] ?? id;
      oldBucket.pop();
    }
  }
  state.cellKey = nextKey;
  insertCell(registry.cells, nextKey, id);
}

function activateProp(registry: InteriorPropRegistry, id: number, state: InteriorPropState): void {
  if (!state.active) {
    state.active = true;
    registry.activeIds.add(id);
  }
}

function spinSign(id: number): number {
  return id % 2 === 0 ? 1 : -1;
}

export function propBlastSpec(kind: InteriorPropKind): { readonly radius: number; readonly damage: number; readonly impulse: number } {
  const s = INTERIOR_PROP_SPECS[kind];
  return { radius: s.blastRadius, damage: s.blastDamage, impulse: s.blastImpulse };
}

export function createInteriorPropRegistry(items: readonly InteriorPropPlacement[]): InteriorPropRegistry {
  const defs: InteriorPropDef[] = [];
  const states: InteriorPropState[] = [];
  const cells = new Map<number, number[]>();

  for (const item of items) {
    const spec = INTERIOR_PROP_SPECS[item.kind];
    const id = defs.length;
    const key = cellKeyOf(cellCoord(item.x), cellCoord(item.z));
    defs.push({
      id,
      kind: item.kind,
      behavior: spec.behavior,
      spawnX: item.x,
      spawnY: item.floorY,
      spawnZ: item.z,
      floorY: item.floorY,
      yaw: item.yaw,
      halfX: spec.halfX,
      halfY: spec.halfY,
      halfZ: spec.halfZ,
      radius: spec.radius,
      mass: spec.mass,
      maxIntegrity: spec.integrity,
    });
    states.push({
      x: item.x,
      y: item.floorY,
      z: item.z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: item.yaw,
      pitch: 0,
      roll: 0,
      vYaw: 0,
      vPitch: 0,
      vRoll: 0,
      integrity: spec.integrity,
      broken: false,
      exploded: false,
      fuse: 0,
      attackerId: 0,
      cellKey: key,
      active: false,
    });
    insertCell(cells, key, id);
  }

  return {
    defs,
    states,
    cells,
    activeIds: new Set<number>(),
    version: 1,
  };
}

function rayHitsPropOBB(
  o: Vec3,
  d: Vec3,
  maxDist: number,
  def: InteriorPropDef,
  st: InteriorPropState,
): number | null {
  const s = M.sin(st.yaw);
  const c = M.cos(st.yaw);
  const rx = o.x - st.x;
  const ry = o.y - (st.y + def.halfY);
  const rz = o.z - st.z;
  const lx = rx * c - rz * s;
  const lz = rx * s + rz * c;
  const ldx = d.x * c - d.z * s;
  const ldz = d.x * s + d.z * c;
  let tMin = 0.05;
  let tMax = maxDist;
  const axes: readonly (readonly [number, number, number])[] = [
    [lx, ldx, def.halfX],
    [ry, d.y, def.halfY],
    [lz, ldz, def.halfZ],
  ];
  for (const [pos, dir, half] of axes) {
    if (Math.abs(dir) < 1e-7) {
      if (pos < -half || pos > half) return null;
      continue;
    }
    const inv = 1 / dir;
    let t1 = (-half - pos) * inv;
    let t2 = (half - pos) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }
  return tMin >= 0.05 && tMin < maxDist ? tMin : null;
}

export function rayHitInteriorProp(
  registry: InteriorPropRegistry,
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
): InteriorPropHit | null {
  if (registry.defs.length === 0 || maxDist <= 0.05) return null;
  const stepDist = INTERIOR_PROP_CELL * 0.5;
  const steps = Math.min(32, Math.max(1, Math.ceil(maxDist / stepDist)));
  const seenCells = new Set<number>();
  let bestT = maxDist;
  let bestId = -1;

  for (let i = 0; i <= steps; i++) {
    const dist = Math.min(maxDist, i * stepDist);
    if (dist > bestT + INTERIOR_PROP_CELL) break;
    const sx = origin.x + dir.x * dist;
    const sz = origin.z + dir.z * dist;
    const cx = cellCoord(sx);
    const cz = cellCoord(sz);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const key = cellKeyOf(cx + dx, cz + dz);
        if (seenCells.has(key)) continue;
        seenCells.add(key);
        const bucket = registry.cells.get(key);
        if (!bucket) continue;
        for (const id of bucket) {
          const def = registry.defs[id];
          const st = registry.states[id];
          if (!def || !st || st.exploded) continue;
          if (st.broken && def.behavior === 'fragile') continue;
          const t = rayHitsPropOBB(origin, dir, bestT, def, st);
          if (t !== null && t < bestT) {
            bestT = t;
            bestId = id;
          }
        }
      }
    }
  }

  if (bestId < 0) return null;
  const def = registry.defs[bestId];
  if (!def) return null;
  return {
    id: bestId,
    t: bestT,
    x: origin.x + dir.x * bestT,
    y: origin.y + dir.y * bestT,
    z: origin.z + dir.z * bestT,
    def,
  };
}

export function damageInteriorProp(
  registry: InteriorPropRegistry,
  id: number,
  damage: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  attackerId: number,
): InteriorPropDamageResult {
  const def = registry.defs[id];
  const st = registry.states[id];
  if (!def || !st || st.exploded || (st.broken && def.behavior === 'fragile')) {
    return {
      hit: false,
      shattered: false,
      detonated: false,
      kind: def?.kind ?? 'crate',
      behavior: def?.behavior ?? 'movable',
      x: st?.x ?? 0,
      y: st?.y ?? 0,
      z: st?.z ?? 0,
    };
  }
  st.integrity = Math.max(0, st.integrity - damage);
  st.attackerId = attackerId;
  const centerY = st.y + def.halfY;

  if (def.behavior === 'explosive') {
    if (st.integrity <= 0) {
      st.exploded = true;
      st.broken = true;
      st.fuse = 0;
      st.vx = 0;
      st.vy = 0;
      st.vz = 0;
      st.active = false;
      registry.activeIds.delete(id);
      registry.version++;
      return { hit: true, shattered: true, detonated: true, kind: def.kind, behavior: def.behavior, x: st.x, y: centerY, z: st.z };
    }
    const push = clamp((damage * 0.08) / def.mass, 0.8, 3.2);
    st.vx += dirX * push;
    st.vy += Math.max(0.6, dirY * push + 0.8);
    st.vz += dirZ * push;
    st.vYaw += spinSign(id) * 2.2;
    if (st.integrity <= def.maxIntegrity * 0.55 && st.fuse <= 0) {
      st.fuse = 0.22;
    }
    activateProp(registry, id, st);
    registry.version++;
    return { hit: true, shattered: false, detonated: false, kind: def.kind, behavior: def.behavior, x: st.x, y: centerY, z: st.z };
  }

  if (def.behavior === 'fragile') {
    const shattered = st.integrity <= 0;
    const push = clamp((damage * 0.11) / def.mass, 1.0, 5.2);
    st.vx += dirX * push;
    st.vy += Math.max(1.0, dirY * push + 1.6);
    st.vz += dirZ * push;
    st.vYaw += spinSign(id) * 4.5;
    if (shattered) {
      st.broken = true;
      st.pitch = 0.45 * spinSign(id);
      st.roll = 0.35;
    }
    activateProp(registry, id, st);
    registry.version++;
    return { hit: true, shattered, detonated: false, kind: def.kind, behavior: def.behavior, x: st.x, y: centerY, z: st.z };
  }

  const push = clamp((damage * 0.14) / def.mass, 1.4, 9.2);
  st.vx += dirX * push;
  st.vy += Math.max(1.1, dirY * push + 1.8);
  st.vz += dirZ * push;
  st.vYaw += spinSign(id) * clamp(push * 0.9, 1.8, 7.5);
  st.vPitch += (dirZ * push) * 0.38;
  st.vRoll -= (dirX * push) * 0.38;
  activateProp(registry, id, st);
  registry.version++;
  return { hit: true, shattered: false, detonated: false, kind: def.kind, behavior: def.behavior, x: st.x, y: centerY, z: st.z };
}

export function nudgeInteriorProps(
  registry: InteriorPropRegistry,
  x: number,
  y: number,
  z: number,
  vx: number,
  vz: number,
  actorRadius: number,
  actorHeight: number,
): boolean {
  if (registry.defs.length === 0) return false;
  const speed = M.hypot(vx, vz);
  if (speed < 0.25) return false;
  const cx = cellCoord(x);
  const cz = cellCoord(z);
  const toMove: { readonly id: number; readonly st: InteriorPropState }[] = [];

  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const bucket = registry.cells.get(cellKeyOf(cx + dx, cz + dz));
      if (!bucket) continue;
      for (const id of bucket) {
        const def = registry.defs[id];
        const st = registry.states[id];
        if (!def || !st || st.exploded) continue;
        if (st.broken && def.behavior === 'fragile') continue;
        if (st.y + def.halfY * 2 <= y + 0.05 || st.y >= y + actorHeight) continue;
        const ox = st.x - x;
        const oz = st.z - z;
        const reach = actorRadius + def.radius;
        const distSq = ox * ox + oz * oz;
        if (distSq >= reach * reach) continue;
        const dist = Math.sqrt(distSq);
        const nx = dist > 1e-4 ? ox / dist : M.cos(id * 1.7);
        const nz = dist > 1e-4 ? oz / dist : M.sin(id * 1.7);
        const toward = vx * nx + vz * nz;
        if (toward <= 0.05) continue;
        const overlap = reach - dist;
        st.x += nx * overlap * 0.72;
        st.z += nz * overlap * 0.72;
        const kick = clamp((toward * 1.15 + overlap * 2.5) / Math.max(0.65, def.mass), 0.9, 6.2);
        st.vx = nx * kick + vx * 0.35;
        st.vz = nz * kick + vz * 0.35;
        st.vy = Math.max(st.vy, def.behavior === 'movable' ? Math.min(0.55, speed * 0.14) : 0.2);
        st.vYaw += spinSign(id) * clamp(kick * 0.85, 1.0, 5.4);
        activateProp(registry, id, st);
        toMove.push({ id, st });
      }
    }
  }
  for (const item of toMove) moveCell(registry, item.id, item.st);
  if (toMove.length > 0) registry.version++;
  return toMove.length > 0;
}

export function nudgeInteriorPropsByVehicle(
  registry: InteriorPropRegistry,
  x: number,
  y: number,
  z: number,
  vx: number,
  vz: number,
  vehicleRadius: number,
  vehicleHeight: number,
  attackerId: number | null,
): boolean {
  if (registry.defs.length === 0) return false;
  const speed = M.hypot(vx, vz);
  if (speed < 0.4) return false;
  const cx = cellCoord(x);
  const cz = cellCoord(z);
  const toMove: { readonly id: number; readonly st: InteriorPropState }[] = [];

  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const bucket = registry.cells.get(cellKeyOf(cx + dx, cz + dz));
      if (!bucket) continue;
      for (const id of bucket) {
        const def = registry.defs[id];
        const st = registry.states[id];
        if (!def || !st || st.exploded) continue;
        if (st.broken && def.behavior === 'fragile') continue;
        if (st.y + def.halfY * 2 <= y + 0.05 || st.y >= y + vehicleHeight) continue;
        const ox = st.x - x;
        const oz = st.z - z;
        const reach = vehicleRadius + def.radius;
        const distSq = ox * ox + oz * oz;
        if (distSq >= reach * reach) continue;
        const dist = Math.sqrt(distSq);
        const nx = dist > 1e-4 ? ox / dist : M.cos(id * 1.7);
        const nz = dist > 1e-4 ? oz / dist : M.sin(id * 1.7);
        const toward = vx * nx + vz * nz;
        if (toward <= 0.1) continue;
        const overlap = reach - dist;
        st.x += nx * overlap * 0.85;
        st.z += nz * overlap * 0.85;
        const kick = clamp(
          (toward * 1.45 + overlap * Math.min(3.5, speed * 1.2)) / Math.max(0.6, def.mass),
          Math.min(1.8, toward * 0.9),
          13.5,
        );
        st.vx = nx * kick + vx * 0.55;
        st.vz = nz * kick + vz * 0.55;
        st.vy = Math.max(st.vy, clamp(speed * 0.28, 0.08, 4.2));
        st.vYaw += spinSign(id) * clamp(kick * 1.1, 0.6, 9.0);
        st.vPitch += nz * kick * 0.42;
        st.vRoll -= nx * kick * 0.42;
        if (def.behavior === 'fragile' && speed >= 2.8) {
          st.integrity = 0;
          st.broken = true;
        } else if (def.behavior === 'explosive' && attackerId !== null && speed >= 4.2) {
          st.integrity = Math.max(0, st.integrity - speed * 6.5);
          st.attackerId = attackerId;
          if (st.integrity <= 0 || speed >= 6.5) {
            st.fuse = st.fuse > 0 ? Math.min(st.fuse, 0.14) : 0.14;
          }
        }
        activateProp(registry, id, st);
        toMove.push({ id, st });
      }
    }
  }
  for (const item of toMove) moveCell(registry, item.id, item.st);
  if (toMove.length > 0) registry.version++;
  return toMove.length > 0;
}

export function blastInteriorProps(
  registry: InteriorPropRegistry,
  x: number,
  y: number,
  z: number,
  radius: number,
  impulse: number,
  damage: number,
  attackerId: number,
  excludeId = -1,
): number {
  if (registry.defs.length === 0 || radius <= 0) return 0;
  const minCx = cellCoord(x - radius);
  const maxCx = cellCoord(x + radius);
  const minCz = cellCoord(z - radius);
  const maxCz = cellCoord(z + radius);
  let affected = 0;

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const bucket = registry.cells.get(cellKeyOf(cx, cz));
      if (!bucket) continue;
      for (const id of bucket) {
        if (id === excludeId) continue;
        const def = registry.defs[id];
        const st = registry.states[id];
        if (!def || !st || st.exploded) continue;
        const ox = st.x - x;
        const oy = st.y + def.halfY - y;
        const oz = st.z - z;
        const dist = M.hypot(M.hypot(ox, oz), oy);
        if (dist > radius) continue;
        const falloff = Math.max(0.12, 1 - dist / radius);
        const horiz = M.hypot(ox, oz);
        const nx = horiz > 0.04 ? ox / horiz : M.cos(id * 2.1);
        const nz = horiz > 0.04 ? oz / horiz : M.sin(id * 2.1);
        const launch = clamp((impulse * falloff) / Math.max(0.55, def.mass), 2.0, 14.5);

        if (def.behavior === 'explosive') {
          st.integrity = Math.max(0, st.integrity - damage * falloff);
          st.attackerId = attackerId;
          if (st.integrity <= 0 || falloff > 0.32) {
            const chainFuse = 0.09 + dist * 0.022;
            st.fuse = st.fuse > 0 ? Math.min(st.fuse, chainFuse) : chainFuse;
          }
          st.vx += nx * launch * 0.42;
          st.vy += (1.6 + launch * 0.25) * falloff;
          st.vz += nz * launch * 0.42;
          st.vYaw += spinSign(id) * 3.5;
          activateProp(registry, id, st);
          affected++;
          continue;
        }

        if (def.behavior === 'fragile') {
          st.integrity = 0;
          st.broken = true;
        }
        st.vx += nx * launch;
        st.vy += (2.8 + launch * 0.42) * falloff;
        st.vz += nz * launch;
        st.vYaw += spinSign(id) * (4.0 + launch * 0.6);
        st.vPitch += nz * launch * 0.55;
        st.vRoll -= nx * launch * 0.55;
        activateProp(registry, id, st);
        affected++;
      }
    }
  }
  if (affected > 0) registry.version++;
  return affected;
}

export function stepInteriorProps(
  registry: InteriorPropRegistry,
  pushCircle: PropWallPush,
  dt: number,
  events: SimEvent[],
  onExplode?: (blast: InteriorPropBlastInfo) => void,
): void {
  if (registry.activeIds.size === 0) return;
  let changed = false;
  const activeSnapshot = Array.from(registry.activeIds);

  for (const id of activeSnapshot) {
    const def = registry.defs[id];
    const st = registry.states[id];
    if (!def || !st || st.exploded) {
      registry.activeIds.delete(id);
      if (st) st.active = false;
      continue;
    }
    const spec = INTERIOR_PROP_SPECS[def.kind];

    if (st.fuse > 0) {
      st.fuse -= dt;
      if (st.fuse <= 0) {
        st.exploded = true;
        st.broken = true;
        st.fuse = 0;
        st.vx = 0;
        st.vy = 0;
        st.vz = 0;
        st.active = false;
        registry.activeIds.delete(id);
        const cy = st.y + def.halfY;
        events.push({
          kind: 'interior-prop-explode',
          propId: id,
          propKind: def.kind,
          attackerId: st.attackerId,
          x: st.x,
          y: cy,
          z: st.z,
          radius: spec.blastRadius,
        });
        blastInteriorProps(registry, st.x, cy, st.z, spec.blastRadius, spec.blastImpulse, spec.blastDamage, st.attackerId, id);
        onExplode?.({
          propId: id,
          propKind: def.kind,
          attackerId: st.attackerId,
          x: st.x,
          y: cy,
          z: st.z,
          radius: spec.blastRadius,
          maxDamage: spec.blastDamage,
        });
        changed = true;
        continue;
      }
    }

    st.vy -= 18 * dt;
    st.x += st.vx * dt;
    st.y += st.vy * dt;
    st.z += st.vz * dt;
    st.yaw += st.vYaw * dt;
    st.pitch += st.vPitch * dt;
    st.roll += st.vRoll * dt;

    const maxCeilY = def.floorY + 2.75 - def.halfY * 2;
    if (st.y > maxCeilY) {
      st.y = maxCeilY;
      if (st.vy > 0) st.vy = -st.vy * 0.3;
    }

    if (st.y <= def.floorY) {
      st.y = def.floorY;
      if (st.vy < -1.1) {
        st.vy = -st.vy * spec.bounce;
      } else {
        st.vy = 0;
      }
      const damp = Math.max(0, 1 - spec.drag * dt);
      st.vx *= damp;
      st.vz *= damp;
      st.vYaw *= damp;
      st.vPitch *= damp;
      st.vRoll *= damp;
      const targetTilt = st.broken ? 0.45 * spinSign(id) : 0;
      st.pitch += (targetTilt - st.pitch) * Math.min(1, 7 * dt);
      st.roll += ((st.broken ? 0.35 : 0) - st.roll) * Math.min(1, 7 * dt);
    }

    const push = pushCircle(st.x, st.z, def.radius, st.y + 0.08, Math.max(0.2, def.halfY * 2 - 0.08));
    if (push) {
      st.x += push.x;
      st.z += push.z;
      const dot = st.vx * push.nx + st.vz * push.nz;
      if (dot < 0) {
        st.vx -= 1.45 * dot * push.nx;
        st.vz -= 1.45 * dot * push.nz;
        st.vYaw += spinSign(id) * Math.min(4.0, Math.abs(dot) * 0.7);
      }
    }

    moveCell(registry, id, st);
    changed = true;

    const speed = M.hypot(st.vx, st.vz);
    const spin = Math.abs(st.vYaw) + Math.abs(st.vPitch) + Math.abs(st.vRoll);
    if (st.fuse <= 0 && st.y <= def.floorY + 0.005 && speed < 0.06 && Math.abs(st.vy) < 0.06 && spin < 0.12) {
      st.vx = 0;
      st.vy = 0;
      st.vz = 0;
      st.vYaw = 0;
      st.vPitch = 0;
      st.vRoll = 0;
      st.active = false;
      registry.activeIds.delete(id);
    }
  }

  if (changed) registry.version++;
}

export function interiorPropsNear(
  registry: InteriorPropRegistry,
  x: number,
  z: number,
  reach: number,
): number[] {
  const out: number[] = [];
  if (registry.defs.length === 0) return out;
  const minCx = cellCoord(x - reach);
  const maxCx = cellCoord(x + reach);
  const minCz = cellCoord(z - reach);
  const maxCz = cellCoord(z + reach);
  const rSq = reach * reach;
  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const bucket = registry.cells.get(cellKeyOf(cx, cz));
      if (!bucket) continue;
      for (const id of bucket) {
        const st = registry.states[id];
        if (!st) continue;
        const dx = st.x - x;
        const dz = st.z - z;
        if (dx * dx + dz * dz <= rSq) out.push(id);
      }
    }
  }
  return out;
}
