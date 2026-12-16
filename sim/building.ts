import { M } from './dmath.ts';
import type { Vec3 } from './vec.ts';
import { VEHICLES, obbOverlap, type Footprint, type VehicleKind } from './world/vehicle-contact.ts';
import { pushOutOfBlocks } from './world/world.ts';
import type { BoxCollider, World } from './world.ts';

export type BuildKind = 'wall' | 'ramp' | 'floor';

export const BUILD_GRID = {
  cell: 3.2,
  height: 3.0,
  stairCount: 18,
  thickness: 0.22,
  maxPieces: 96,
  pieceHp: 150,
  hammerDamage: 55,
  hammerReach: 4.2,
  hammerEyeHeight: 1.35,
  placeDistance: 4.0,
  besideCarDistance: 2.65,
  materialCost: 10,
  startMaterials: 300,
  harvestReward: 15,
  placeLift: 0.12,
  clearanceHeightShare: 0.85,
  vehicleGap: 2.2,
  vehicleClearancePad: 0.15,
  rayMinT: 0.02,
  rampHitTolerance: 0.14,
} as const;

export const BUILD_KIND_LABELS: Readonly<Record<BuildKind, string>> = {
  wall: 'Wall',
  ramp: 'Stairs',
  floor: 'Floor',
} as const;

export function formatBuildPiecePrompt(piece: Pick<BuildPiece, 'kind' | 'hp' | 'maxHp'>): string {
  const hp = Math.max(0, Math.ceil(piece.hp));
  return `${BUILD_KIND_LABELS[piece.kind]} · ${hp}/${piece.maxHp} HP · [RMB] Harvest (+${BUILD_GRID.harvestReward} Wood)`;
}

export interface BuildPiece {
  readonly id: number;
  readonly kind: BuildKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  hp: number;
  readonly maxHp: number;
  readonly ownerId: number;
}

export interface BuildPreview {
  readonly kind: BuildKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly valid: boolean;
}

export interface BuildState {
  readonly pieces: BuildPiece[];
  nextId: number;
  version: number;
}

export function createBuildState(): BuildState {
  return { pieces: [], nextId: 1, version: 0 };
}

export function snapYaw90(yaw: number): number {
  const step = M.PI * 0.5;
  return Math.round(yaw / step) * step;
}

export interface BuildVehicleBlocker {
  readonly kind?: VehicleKind;
  readonly hp: number;
  readonly car: { readonly x: number; readonly z: number; readonly yaw?: number };
  readonly air: { readonly y: number };
}

function buildOverlapsVehicle(
  checkX: number,
  gy: number,
  checkZ: number,
  body: Footprint,
  v: BuildVehicleBlocker,
): boolean {
  if (v.hp <= 0 || Math.abs(v.air.y - gy) >= BUILD_GRID.vehicleGap) return false;
  const spec = VEHICLES[v.kind ?? 'coupe'];
  const pad = BUILD_GRID.vehicleClearancePad;
  return (
    obbOverlap(
      checkX,
      checkZ,
      body.yaw,
      body.halfWidth,
      body.halfLength,
      v.car.x,
      v.car.z,
      v.car.yaw ?? 0,
      spec.halfWidth + pad,
      spec.halfLength + pad,
    ) !== null
  );
}

export function isBuildPlacementClear(
  kind: BuildKind,
  gx: number,
  gy: number,
  gz: number,
  snappedYaw: number,
  world: World,
  state: BuildState,
  vehicles?: readonly BuildVehicleBlocker[],
): boolean {
  const half = BUILD_GRID.cell * 0.5;
  const checkX = kind === 'wall' ? gx + M.sin(snappedYaw) * half : gx;
  const checkZ = kind === 'wall' ? gz + M.cos(snappedYaw) * half : gz;
  const duplicate = state.pieces.some((p) => {
    if (p.kind !== kind || Math.abs(p.y - gy) >= 0.2) return false;
    if (kind === 'wall') {
      if (Math.abs(M.sin(p.yaw - snappedYaw)) >= 0.1) return false;
      const pwx = p.x + M.sin(p.yaw) * half;
      const pwz = p.z + M.cos(p.yaw) * half;
      return Math.abs(pwx - checkX) < 0.2 && Math.abs(pwz - checkZ) < 0.2;
    }
    return Math.abs(p.x - gx) < 0.2 && Math.abs(p.z - gz) < 0.2;
  });
  if (duplicate || state.pieces.length >= BUILD_GRID.maxPieces) return false;
  const body: Footprint = kind === 'wall'
    ? { yaw: snappedYaw, halfWidth: half, halfLength: BUILD_GRID.thickness * 0.5 }
    : { yaw: 0, halfWidth: half, halfLength: half };
  const reach = M.hypot(half, half);
  if (world.isDeepWater(gx, gz) || world.isDeepWater(checkX, checkZ)) return false;
  if (pushOutOfBlocks(world.malibu, checkX, checkZ, reach, gy + BUILD_GRID.placeLift, BUILD_GRID.height * BUILD_GRID.clearanceHeightShare, body) !== null) return false;
  if (vehicles && vehicles.some((v) => buildOverlapsVehicle(checkX, gy, checkZ, body, v))) return false;
  return true;
}

export function computeBuildPreview(
  kind: BuildKind,
  px: number,
  py: number,
  pz: number,
  yaw: number,
  extraRotSteps: number,
  world: World,
  state: BuildState,
  vehicles?: readonly BuildVehicleBlocker[],
): BuildPreview {
  const cell = BUILD_GRID.cell;
  const h = BUILD_GRID.height;
  const fx = M.sin(yaw);
  const fz = M.cos(yaw);
  const rawX = px + fx * BUILD_GRID.placeDistance;
  const rawZ = pz + fz * BUILD_GRID.placeDistance;
  const gx = Math.round(rawX / cell) * cell;
  const gz = Math.round(rawZ / cell) * cell;
  const terrain = world.groundAt(gx, gz);
  const ground = py > terrain + 1.0 ? (world.groundBelow(gx, py + 1.0, gz, 200) ?? terrain) : terrain;
  const level = Math.max(0, Math.round((py - ground) / h));
  const gy = ground + level * h;
  const snappedYaw = snapYaw90(yaw + extraRotSteps * M.PI * 0.5);
  const valid = isBuildPlacementClear(kind, gx, gy, gz, snappedYaw, world, state, vehicles);
  if (!valid && kind !== 'wall' && vehicles && M.hypot(px - gx, pz - gz) < BUILD_GRID.placeDistance) {
    const body = { yaw: 0, halfWidth: cell / 2, halfLength: cell / 2 };
    const beside = vehicles.some((v) => M.hypot(px - v.car.x, pz - v.car.z) < BUILD_GRID.besideCarDistance
      && buildOverlapsVehicle(gx, gy, gz, body, v));
    if (beside && isBuildPlacementClear(kind, gx, gy, gz, snappedYaw, world, state)) {
      const x = gx + (Math.abs(fx) > Math.abs(fz) ? Math.sign(fx) * cell : 0);
      const z = gz + (Math.abs(fx) <= Math.abs(fz) ? Math.sign(fz) * cell : 0);
      const y = world.groundAt(x, z) + level * h;
      if (isBuildPlacementClear(kind, x, y, z, snappedYaw, world, state, vehicles)) {
        return { kind, x, y, z, yaw: snappedYaw, valid: true };
      }
    }
  }
  return { kind, x: gx, y: gy, z: gz, yaw: snappedYaw, valid };
}

export function placeBuildPiece(state: BuildState, preview: BuildPreview, ownerId: number): BuildPiece | null {
  if (!preview.valid) return null;
  const piece: BuildPiece = {
    id: state.nextId++,
    kind: preview.kind,
    x: preview.x,
    y: preview.y,
    z: preview.z,
    yaw: preview.yaw,
    hp: BUILD_GRID.pieceHp,
    maxHp: BUILD_GRID.pieceHp,
    ownerId,
  };
  state.pieces.push(piece);
  state.version++;
  return piece;
}

export function syncBuildCover(state: BuildState, world: World): void {
  world.fallCover = state.pieces.map(buildPieceBox);
  world.phys?.syncBuiltPieces(state.pieces, state.version);
}

export function damageBuildPiece(state: BuildState, pieceId: number, amount: number, world: World): boolean {
  const idx = state.pieces.findIndex((p) => p.id === pieceId);
  if (idx < 0) return false;
  const piece = state.pieces[idx];
  if (!piece) return false;
  piece.hp -= amount;
  if (piece.hp <= 0) {
    state.pieces.splice(idx, 1);
    state.version++;
    syncBuildCover(state, world);
    return true;
  }
  return false;
}

export function buildPieceBox(piece: BuildPiece): BoxCollider {
  const half = BUILD_GRID.cell * 0.5;
  const t = BUILD_GRID.thickness * 0.5;
  if (piece.kind === 'floor') {
    return {
      minX: piece.x - half,
      minY: piece.y - t,
      minZ: piece.z - half,
      maxX: piece.x + half,
      maxY: piece.y + t,
      maxZ: piece.z + half,
    };
  }
  if (piece.kind === 'wall') {
    const alongX = Math.abs(M.cos(piece.yaw)) >= Math.abs(M.sin(piece.yaw));
    const hx = alongX ? half : t;
    const hz = alongX ? t : half;
    const ox = M.sin(piece.yaw) * half;
    const oz = M.cos(piece.yaw) * half;
    return {
      minX: piece.x + ox - hx,
      minY: piece.y,
      minZ: piece.z + oz - hz,
      maxX: piece.x + ox + hx,
      maxY: piece.y + BUILD_GRID.height,
      maxZ: piece.z + oz + hz,
    };
  }
  return {
    minX: piece.x - half,
    minY: piece.y,
    minZ: piece.z - half,
    maxX: piece.x + half,
    maxY: piece.y + BUILD_GRID.height,
    maxZ: piece.z + half,
  };
}

export function rampPieceSurfaceY(piece: BuildPiece, x: number, z: number): number | null {
  if (piece.kind !== 'ramp') return null;
  const half = BUILD_GRID.cell * 0.5;
  const s = M.sin(piece.yaw);
  const c = M.cos(piece.yaw);
  const dx = x - piece.x;
  const dz = z - piece.z;
  const along = dx * s + dz * c;
  const across = dx * c - dz * s;
  if (Math.abs(across) > half || along < -half || along > half) return null;
  const u = (along + half) / BUILD_GRID.cell;
  return piece.y + u * BUILD_GRID.height;
}

export function rayHitsBuildPiece(origin: Vec3, dir: Vec3, maxDist: number, piece: BuildPiece): number | null {
  const b = buildPieceBox(piece);
  let tMin: number = BUILD_GRID.rayMinT;
  let tMax = maxDist;
  if (Math.abs(dir.x) < 1e-8) {
    if (origin.x < b.minX || origin.x > b.maxX) return null;
  } else {
    const inv = 1 / dir.x;
    const a = (b.minX - origin.x) * inv;
    const c = (b.maxX - origin.x) * inv;
    const lo = a < c ? a : c;
    const hi = a < c ? c : a;
    if (lo > tMin) tMin = lo;
    if (hi < tMax) tMax = hi;
    if (tMin > tMax) return null;
  }
  if (Math.abs(dir.y) < 1e-8) {
    if (origin.y < b.minY || origin.y > b.maxY) return null;
  } else {
    const inv = 1 / dir.y;
    const a = (b.minY - origin.y) * inv;
    const c = (b.maxY - origin.y) * inv;
    const lo = a < c ? a : c;
    const hi = a < c ? c : a;
    if (lo > tMin) tMin = lo;
    if (hi < tMax) tMax = hi;
    if (tMin > tMax) return null;
  }
  if (Math.abs(dir.z) < 1e-8) {
    if (origin.z < b.minZ || origin.z > b.maxZ) return null;
  } else {
    const inv = 1 / dir.z;
    const a = (b.minZ - origin.z) * inv;
    const c = (b.maxZ - origin.z) * inv;
    const lo = a < c ? a : c;
    const hi = a < c ? c : a;
    if (lo > tMin) tMin = lo;
    if (hi < tMax) tMax = hi;
    if (tMin > tMax) return null;
  }
  if (piece.kind !== 'ramp') return tMin >= BUILD_GRID.rayMinT && tMin <= maxDist ? tMin : null;
  const half = BUILD_GRID.cell * 0.5;
  const s = M.sin(piece.yaw);
  const c = M.cos(piece.yaw);
  const slope = BUILD_GRID.height / BUILD_GRID.cell;
  const hitEntryX = origin.x + dir.x * tMin;
  const hitEntryY = origin.y + dir.y * tMin;
  const hitEntryZ = origin.z + dir.z * tMin;
  const entrySurf = rampPieceSurfaceY(piece, hitEntryX, hitEntryZ);
  if (entrySurf !== null && hitEntryY <= entrySurf + BUILD_GRID.rampHitTolerance) return tMin;
  const dAlong = dir.x * s + dir.z * c;
  const oAlong = (origin.x - piece.x) * s + (origin.z - piece.z) * c;
  const denom = dir.y - slope * dAlong;
  if (Math.abs(denom) < 1e-7) return null;
  const tPlane = (piece.y + (oAlong + half) * slope - origin.y) / denom;
  if (tPlane < tMin || tPlane > tMax) return null;
  const px = origin.x + dir.x * tPlane;
  const pz = origin.z + dir.z * tPlane;
  return rampPieceSurfaceY(piece, px, pz) !== null ? tPlane : null;
}

export function findBuildPieceInFront(state: BuildState, origin: Vec3, dir: Vec3, maxDist: number): BuildPiece | null {
  let rayBest: BuildPiece | null = null;
  let rayDist = maxDist;
  for (const piece of state.pieces) {
    const t = rayHitsBuildPiece(origin, dir, rayDist, piece);
    if (t !== null && t < rayDist) {
      rayDist = t;
      rayBest = piece;
    }
  }
  if (rayBest) return rayBest;
  let best: BuildPiece | null = null;
  let bestDist = maxDist;
  for (const piece of state.pieces) {
    const b = buildPieceBox(piece);
    const cx = (b.minX + b.maxX) * 0.5;
    const cy = (b.minY + b.maxY) * 0.5;
    const cz = (b.minZ + b.maxZ) * 0.5;
    const vx = cx - origin.x;
    const vy = cy - origin.y;
    const vz = cz - origin.z;
    const proj = vx * dir.x + vy * dir.y + vz * dir.z;
    if (proj < 0.2 || proj > bestDist) continue;
    const px = origin.x + dir.x * proj;
    const py = origin.y + dir.y * proj;
    const pz = origin.z + dir.z * proj;
    const margin = 0.65;
    if (
      px >= b.minX - margin && px <= b.maxX + margin &&
      py >= b.minY - margin && py <= b.maxY + margin &&
      pz >= b.minZ - margin && pz <= b.maxZ + margin
    ) {
      bestDist = proj;
      best = piece;
    }
  }
  return best;
}
