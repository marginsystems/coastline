import * as THREE from 'three';
import { interiorOutlook, type OutlookPlace } from './interior-materials.ts';
import type { DraftWindow, Face } from './residence-draft.ts';
import type { ResPut } from './residence-interior-kits.ts';

export const ROOM_WINDOWS = {
  wallReach: 0.5,
  kept: 0.9,
  margin: { side: 0.03, floor: 0.04, ceiling: 0.08, door: 0.12 },
  cover: { depth: 0.95, share: 0.3, samples: 7 },
  proud: 0.014,
  casing: { width: 0.075, depth: 0.045, tint: 0xf3eee3, garageTint: 0x8f8c84 },
  sill: { height: 0.05, depth: 0.12, over: 0.06 },
  curtain: { width: 0.3, depth: 0.06, out: 0.1, above: 0.16, below: 0.14, room: 0.46, tints: [0xe6dccb, 0xc3ced2, 0xd8c3ae, 0xb7c0aa] },
  rod: { size: 0.024, tint: 0x4a4138 },
  capacity: 420,
} as const;

export interface RoomWall {
  readonly face: Face;
  readonly surface: number;
  readonly from: number;
  readonly to: number;
  readonly floor: number;
  readonly ceiling: number;
  readonly opening: { readonly lo: number; readonly hi: number; readonly top: number } | null;
  readonly garage: boolean;
}

export interface RoomPiece {
  readonly u: number;
  readonly y: number;
  readonly w: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
}

export interface RoomWindow {
  readonly wall: RoomWall;
  readonly along: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly grid: readonly [columns: number, rows: number];
  readonly curtains: boolean;
}

export interface WindowPane {
  readonly matrix: THREE.Matrix4;
  readonly grid: readonly [columns: number, rows: number];
  readonly seed: number;
}

const sideways = (face: Face): boolean => face === 'left' || face === 'right';
const inward = (face: Face): 1 | -1 => face === 'front' || face === 'right' ? -1 : 1;
export const paneYaw = (face: Face): number => face === 'front' ? Math.PI : face === 'back' ? 0 : face === 'left' ? Math.PI / 2 : -Math.PI / 2;

function onWall(wall: RoomWall, piece: RoomPiece, depth: number): { readonly from: number; readonly to: number; readonly low: number; readonly high: number } | null {
  const side = sideways(wall.face), centre = side ? piece.u : piece.w, half = (side ? piece.sx : piece.sz) / 2;
  const near = (centre - wall.surface) * inward(wall.face) - half;
  if (near > depth || near + half * 2 < -0.05) return null;
  const along = side ? piece.w : piece.u, run = (side ? piece.sz : piece.sx) / 2;
  return { from: along - run, to: along + run, low: piece.y - piece.sy / 2, high: piece.y + piece.sy / 2 };
}

export function coversWindow({ wall, along, y, width, height }: RoomWindow, piece: RoomPiece, depth: number = ROOM_WINDOWS.cover.depth): boolean {
  const shadow = onWall(wall, piece, depth);
  return !!shadow && shadow.from < along + width / 2 && shadow.to > along - width / 2 && shadow.low < y + height / 2 && shadow.high > y - height / 2;
}

function hiddenShare({ wall, along, y, width, height }: RoomWindow, furniture: readonly RoomPiece[]): number {
  const { depth, samples } = ROOM_WINDOWS.cover, shadows = furniture.flatMap((piece) => onWall(wall, piece, depth) ?? []);
  let hidden = 0;
  for (let i = 0; i < samples; i++) for (let k = 0; k < samples; k++) {
    const a = along + width * ((i + 0.5) / samples - 0.5), b = y + height * ((k + 0.5) / samples - 0.5);
    if (shadows.some(({ from, to, low, high }) => a > from && a < to && b > low && b < high)) hidden++;
  }
  return hidden / samples ** 2;
}

function insideOf(window: DraftWindow, walls: readonly RoomWall[]): RoomWindow | null {
  const { side, floor, ceiling, door } = ROOM_WINDOWS.margin, across = sideways(window.face), plane = across ? window.u : window.w, centre = across ? window.w : window.u;
  for (const wall of walls) {
    if (wall.face !== window.face || Math.abs(plane - wall.surface) > ROOM_WINDOWS.wallReach) continue;
    const from = Math.max(centre - window.width / 2, wall.from + side), to = Math.min(centre + window.width / 2, wall.to - side);
    const low = Math.max(window.y - window.height / 2, wall.floor + floor), high = Math.min(window.y + window.height / 2, wall.ceiling - ceiling);
    if (to - from < window.width * ROOM_WINDOWS.kept || high - low < window.height * ROOM_WINDOWS.kept) continue;
    if (wall.opening && to > wall.opening.lo - door && from < wall.opening.hi + door && low < wall.opening.top + door) continue;
    return { wall, along: (from + to) / 2, y: (low + high) / 2, width: to - from, height: high - low, grid: window.grid, curtains: false };
  }
  return null;
}

export function roomWindows(drawn: readonly DraftWindow[], walls: readonly RoomWall[], furniture: readonly RoomPiece[], partitions: readonly RoomPiece[]): RoomWindow[] {
  const placed = drawn.flatMap((window) => insideOf(window, walls) ?? [])
    .filter((window) => !partitions.some((piece) => coversWindow(window, piece)) && hiddenShare(window, furniture) <= ROOM_WINDOWS.cover.share);
  const obstacles = [...furniture, ...partitions];
  return placed.map((window) => {
    const { wall, along, width } = window, { room } = ROOM_WINDOWS.curtain, from = along - width / 2 - room, to = along + width / 2 + room;
    const curtain = { ...window, width: width + room * 2, height: window.height + 0.3 };
    const free = !wall.garage && from > wall.from && to < wall.to
      && !(wall.opening && to > wall.opening.lo && from < wall.opening.hi)
      && !placed.some((other) => other !== window && other.wall === wall && Math.abs(other.y - window.y) < (other.height + window.height) / 2 && Math.abs(other.along - along) < (other.width + width) / 2 + room * 2)
      && !obstacles.some((piece) => coversWindow(curtain, piece, 0.2));
    return { ...window, curtains: free };
  });
}

export function dressWindow(put: ResPut, { wall, along, y, width, height, curtains }: RoomWindow, pick: number): void {
  const { casing, sill, curtain, rod } = ROOM_WINDOWS, side = sideways(wall.face), way = inward(wall.face), tint = wall.garage ? casing.garageTint : casing.tint;
  const piece = (bucket: 'matte' | 'fabric' | 'metal', at: number, height0: number, out: number, run: number, tall: number, deep: number, colour: number): void => {
    const plane = wall.surface + way * out;
    if (side) put(bucket, plane, height0, at, deep, tall, run, colour);
    else put(bucket, at, height0, plane, run, tall, deep, colour);
  };
  for (const end of [-1, 1]) piece('matte', along + end * (width + casing.width) / 2, y, casing.depth / 2, casing.width, height, casing.depth, tint);
  piece('matte', along, y + (height + casing.width) / 2, casing.depth / 2, width + casing.width * 2, casing.width, casing.depth, tint);
  piece('matte', along, y - (height + sill.height) / 2, sill.depth / 2, width + (casing.width + sill.over) * 2, sill.height, sill.depth, tint);
  if (!curtains) return;
  const top = Math.min(y + height / 2 + curtain.above, wall.ceiling - 0.12), bottom = Math.max(y - height / 2 - curtain.below, wall.floor + 0.05), colour = curtain.tints[pick % curtain.tints.length] ?? curtain.tints[0];
  for (const end of [-1, 1]) piece('fabric', along + end * (width / 2 + curtain.width / 2 - 0.02), (top + bottom) / 2, curtain.out + sill.depth / 2, curtain.width, top - bottom, curtain.depth, colour);
  piece('metal', along, top + rod.size, curtain.out + sill.depth / 2, width + curtain.room * 2 - 0.08, rod.size, rod.size, rod.tint);
}

export interface RoomWindowPanes {
  readonly mesh: THREE.InstancedMesh;
  show(panes: Iterable<WindowPane>): void;
  dispose(): void;
}

export function buildRoomWindowPanes(place: OutlookPlace = 'garden'): RoomWindowPanes {
  const { capacity } = ROOM_WINDOWS, geometry = new THREE.PlaneGeometry(1, 1), material = interiorOutlook(place);
  const grids = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aPane', grids);
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.name = 'Residence interior windows';
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.visible = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return {
    mesh,
    show(panes) {
      let count = 0;
      for (const { matrix, grid, seed } of panes) {
        if (count >= capacity) break;
        mesh.setMatrixAt(count, matrix);
        grids.setXYZ(count, grid[0], grid[1], seed);
        count++;
      }
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      grids.needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      mesh.dispose();
    },
  };
}
