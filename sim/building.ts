import { M } from './dmath.ts';
import type { Vec3 } from './vec.ts';
import { pushOutOfBlocks } from './world/world.ts';
import type { BoxCollider, World } from './world.ts';

export type BuildKind = 'wall' | 'ramp' | 'floor';

export const BUILD_GRID = {
  cell: 3.2,
  height: 3.0,
  thickness: 0.22,
  maxPieces: 96,
  pieceHp: 150,
  hammerDamage: 55,
  hammerReach: 4.2,
  placeDistance: 4.0,
  materialCost: 10,
  startMaterials: 300,
  harvestReward: 15,
} as const;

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
  readonly hp: number;
  readonly car: { readonly x: number; readonly z: number };
  readonly air: { readonly y: number };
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
  const ground = world.groundAt(gx, gz);
  const level = Math.max(0, Math.round((py - ground) / h));
  const gy = ground + level * h;
  const snappedYaw = snapYaw90(yaw + extraRotSteps * M.PI * 0.5);

  const duplicate = state.pieces.some(
    (p) =>
      p.kind === kind &&
      Math.abs(p.x - gx) < 0.2 &&
      Math.abs(p.y - gy) < 0.2 &&
      Math.abs(p.z - gz) < 0.2 &&
      (kind === 'floor' || Math.abs(M.sin(p.yaw - snappedYaw)) < 0.1),
  );
  const half = cell * 0.5;
  const checkX = kind === 'wall' ? gx + M.sin(snappedYaw) * half : gx;
  const checkZ = kind === 'wall' ? gz + M.cos(snappedYaw) * half : gz;
  const checkR = kind === 'wall' ? 0.38 : 1.05;
  const blockedByWorld =
    world.isDeepWater(gx, gz) ||
    pushOutOfBlocks(world.malibu, checkX, checkZ, checkR, gy + 0.12, h * 0.85) !== null;
  const blockedByVehicle = vehicles
    ? vehicles.some((v) => v.hp > 0 && Math.abs(v.air.y - gy) < 2.2 && M.hypot(v.car.x - checkX, v.car.z - checkZ) < 2.35)
    : false;
  const valid = !duplicate && !blockedByWorld && !blockedByVehicle && state.pieces.length < BUILD_GRID.maxPieces;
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

export function damageBuildPiece(state: BuildState, pieceId: number, amount: number): boolean {
  const idx = state.pieces.findIndex((p) => p.id === pieceId);
  if (idx < 0) return false;
  const piece = state.pieces[idx];
  if (!piece) return false;
  piece.hp -= amount;
  if (piece.hp <= 0) {
    state.pieces.splice(idx, 1);
    state.version++;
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
  let tMin = 0.02;
  let tMax = maxDist;
  const axes: readonly (readonly [number, number, number, number])[] = [
    [origin.x, dir.x, b.minX, b.maxX],
    [origin.y, dir.y, b.minY, b.maxY],
    [origin.z, dir.z, b.minZ, b.maxZ],
  ];
  for (const [o, d, lo, hi] of axes) {
    if (Math.abs(d) < 1e-8) {
      if (o < lo || o > hi) return null;
      continue;
    }
    const inv = 1 / d;
    let t1 = (lo - o) * inv;
    let t2 = (hi - o) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }
  if (piece.kind !== 'ramp') return tMin >= 0.02 && tMin <= maxDist ? tMin : null;
  const half = BUILD_GRID.cell * 0.5;
  const s = M.sin(piece.yaw);
  const c = M.cos(piece.yaw);
  const slope = BUILD_GRID.height / BUILD_GRID.cell;
  const hitEntryX = origin.x + dir.x * tMin;
  const hitEntryY = origin.y + dir.y * tMin;
  const hitEntryZ = origin.z + dir.z * tMin;
  const entrySurf = rampPieceSurfaceY(piece, hitEntryX, hitEntryZ);
  if (entrySurf !== null && hitEntryY <= entrySurf + 0.14) return tMin;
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
