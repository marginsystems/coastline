import { M } from './dmath.ts';
import type { Vec3 } from './vec.ts';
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

export function computeBuildPreview(
  kind: BuildKind,
  px: number,
  py: number,
  pz: number,
  yaw: number,
  extraRotSteps: number,
  world: World,
  state: BuildState,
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
  const valid = !duplicate && state.pieces.length < BUILD_GRID.maxPieces;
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
