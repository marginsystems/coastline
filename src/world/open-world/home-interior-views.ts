import * as THREE from 'three';
import { HOME, type HomeLayout } from '../../../sim/world/home-layout.ts';
import { HOME_ROOMS, type HomeRoomName } from '../../../sim/world/home-rooms.ts';
import type { World } from '../../../sim/world/world.ts';
import { homeArt, homePrints } from './home-art.ts';
import { dressHome, homeLampSpots, homeSheetPrints, homeViews } from './home-decor.ts';
import { drawPiece, type HomeStyle } from './home-pieces.ts';
import { buildRoomBatches } from './interior-batches.ts';
import type { InteriorLampAnchor } from './interior-lights.ts';
import { interiorGlass, interiorSurface, markInteriorMaterial } from './interior-materials.ts';
import type { FittingPut } from './interior-put.ts';
import { buildRoomWindowPanes, paneYaw, ROOM_WINDOWS, type RoomWindow, type WindowPane } from './residence-windows.ts';
import { furnishedRoom, structureMeshes, type BoxItem } from './standalone-interior-views.ts';

export const HOME_LOOK = {
  floor: 0.047,
  boards: { thick: 0.045, tints: [0xa48e73, 0xab9d86, 0x867d6f, 0xa99989] },
  tiles: { raise: 0.006, thick: 0.04, tint: 0xc9c4b6, rooms: ['kitchen', 'laundry', 'bath'] },
  ceiling: { thick: 0.08, tint: 0xeae5da },
  plaster: [0xe0d8c9, 0xd6dbd0, 0xe3dccb, 0xd5d9d8],
  feature: { thick: 0.012, tints: [0x7f9c96, 0xb98a68, 0x8a9a7c, 0x73879a], walls: [['living', 'right'], ['dining', 'right'], ['master', 'rear'], ['guest', 'rear']] },
  splash: { height: 1.25, thick: 0.014, tint: 0xdfe5e0, cap: 0.03 },
  skirting: { height: 0.11, proud: 0.018, tint: 0xfffcf5 },
  casing: { width: 0.085, proud: 0.028, tint: 0xfffcf5 },
  glass: { tint: 0x98b7bd, opacity: 0.24, inset: 0.08, thick: 0.04 },
  styles: [
    { textile: 0x5f8580, accent: 0xb8694a, wood: 0x8f6a47, cabinet: 0x5f7268, bedding: 0xd9d0bd },
    { textile: 0x8a7a62, accent: 0x3f6f78, wood: 0xb08a5e, cabinet: 0xd9d3c5, bedding: 0xc9d3d2 },
    { textile: 0x64778a, accent: 0xc08a3e, wood: 0x6b4a34, cabinet: 0x44586a, bedding: 0xe0d6c4 },
    { textile: 0x9a6a55, accent: 0x5f7f5c, wood: 0xa27b52, cabinet: 0xb8bcae, bedding: 0xdccdb6 },
  ],
  finish: { boards: 0.6, tiles: 0.42, wall: 0.88, trim: 0.55, print: 0.74 },
  print: { glow: 0.06, paper: 0xb9b4aa },
  lampTint: 0xffe4bc,
  lampPower: 0.95,
  outlooks: [{ place: 'beach', name: 'Beachfront windows to the sea', back: true }, { place: 'garden', name: 'Beachfront windows to the side', back: false }],
  reach: 44,
  seen: 60,
  refresh: 6,
  capacity: { matte: 260, tile: 12, metal: 900, glass: 4, lamps: 420, fabric: 1300, joinery: 3000, round: 900, cone: 90, ring: 60, ball: 160, spines: 90, goods: 24 },
} as const;

const L = HOME_LOOK;

export interface HomeInteriorViews {
  readonly group: THREE.Group;
  readonly lamps: readonly InteriorLampAnchor[];
  update(x: number, z: number): void;
  dispose(): void;
}

export function homeStyle(form: number, pick: number): HomeStyle {
  return { ...(L.styles[form] ?? L.styles[0]), pick };
}

export function furnishHome(put: FittingPut, plan: HomeLayout, form: number, pick: number): void {
  const style = homeStyle(form, pick);
  for (const piece of plan.inside.pieces) drawPiece(put, piece, L.floor, style);
  dressHome(put, plan.inside, plan.window, plan.depth / 2 - HOME.wall - HOME_ROOMS.lining, L.floor, style);
}

type Slab = (x: number, y: number, z: number, width: number, height: number, depth: number, tint: number) => void;
interface Structure { readonly boards: BoxItem[]; readonly tiles: BoxItem[]; readonly plaster: BoxItem[]; readonly trim: BoxItem[] }

export function homeStructure(plan: HomeLayout, form: number): Structure {
  const parts: Structure = { boards: [], tiles: [], plaster: [], trim: [] };
  const turn = new THREE.Matrix4().makeRotationY(plan.yaw).setPosition(plan.x, 0, plan.z);
  const into = (list: BoxItem[]): Slab => (x, y, z, width, height, depth, tint) => {
    list.push({ matrix: turn.clone().multiply(new THREE.Matrix4().makeScale(width, height, depth).setPosition(x, y, z)), color: tint });
  };
  const boards = into(parts.boards), tiles = into(parts.tiles), plaster = into(parts.plaster), trim = into(parts.trim);
  const { rooms, partitions, openings, mirror } = plan.inside, { lining } = HOME_ROOMS, { proud, height: skirt, tint: skirtTint } = L.skirting;
  const width = plan.width - HOME.wall * 2, depth = plan.depth - HOME.wall * 2, middle = HOME.ceiling / 2, low = L.floor + skirt / 2;
  const paint = L.plaster[form] ?? L.plaster[0], feature = L.feature.tints[form] ?? L.feature.tints[0];

  boards(0, L.floor - L.boards.thick / 2, 0, width, L.boards.thick, depth, L.boards.tints[form] ?? L.boards.tints[0]);
  const tiled: ReadonlySet<HomeRoomName> = new Set(L.tiles.rooms);
  for (const room of rooms) if (tiled.has(room.name)) tiles(room.x, L.floor + L.tiles.raise - L.tiles.thick / 2, room.z, room.width + HOME_ROOMS.wall, L.tiles.thick, room.depth + HOME_ROOMS.wall, L.tiles.tint);
  plaster(0, HOME.ceiling - L.ceiling.thick / 2, 0, width, L.ceiling.thick, depth, L.ceiling.tint);

  plaster(0, middle, -(depth - lining) / 2, width, HOME.ceiling, lining, paint);
  trim(0, low, -(depth - lining - proud) / 2, width, skirt, lining + proud, skirtTint);
  for (const side of [-1, 1]) {
    plaster(side * (width - lining) / 2, middle, 0, lining, HOME.ceiling, depth, paint);
    trim(side * (width - lining - proud) / 2, low, 0, lining + proud, skirt, depth, skirtTint);
  }
  for (const wall of plan.shell) {
    if (wall.z < plan.depth / 2 - HOME.wall || wall.top > HOME.ceiling) continue;
    const from = Math.max(wall.x - wall.width / 2, -width / 2), to = Math.min(wall.x + wall.width / 2, width / 2), along = (from + to) / 2;
    plaster(along, (wall.top + wall.bottom) / 2, (depth - lining) / 2, to - from, wall.top - wall.bottom, lining, paint);
    if (wall.bottom === 0) trim(along, low, (depth - lining - proud) / 2, to - from, skirt, lining + proud, skirtTint);
  }
  for (const wall of partitions) {
    plaster(wall.x, (wall.top + wall.bottom) / 2, wall.z, wall.width, wall.top - wall.bottom, wall.depth, paint);
    if (wall.bottom > 0) continue;
    const alongX = wall.width > wall.depth;
    trim(wall.x, low, wall.z, wall.width + (alongX ? 0 : proud * 2), skirt, wall.depth + (alongX ? proud * 2 : 0), skirtTint);
  }
  for (const { x, z, width: wide, top, across } of openings) {
    const { width: board, proud: out, tint } = L.casing, thick = HOME_ROOMS.wall + out * 2;
    const piece = (along: number, y: number, run: number, tall: number): void => across === 'x' ? trim(x + along, y, z, run, tall, thick, tint) : trim(x, y, z + along, thick, tall, run, tint);
    for (const side of [-1, 1]) piece(side * (wide + board) / 2, top / 2, board, top);
    piece(0, top + board / 2, wide + board * 2, board);
  }
  const panel = (list: Slab, name: HomeRoomName, side: 'rear' | 'left' | 'right', y: number, tall: number, thick: number, tint: number): void => {
    for (const room of rooms) if (room.name === name) {
      const way = side === 'right' ? mirror : -mirror;
      if (side === 'rear') list(room.x, y, room.z - (room.depth - thick) / 2, room.width, tall, thick, tint);
      else list(room.x + way * (room.width - thick) / 2, y, room.z, thick, tall, room.depth, tint);
    }
  };
  for (const [name, side] of L.feature.walls) panel(plaster, name, side, middle, HOME.ceiling, L.feature.thick, feature);
  for (const side of ['rear', 'left', 'right'] as const) {
    const { height, thick, tint, cap } = L.splash;
    panel(tiles, 'bath', side, height / 2, height, thick, tint);
    panel(trim, 'bath', side, height + cap / 2, cap, thick * 2, skirtTint);
  }
  return parts;
}

function windowPane(plan: HomeLayout, { wall, along, y, width, height, grid }: RoomWindow, seed: number): WindowPane {
  const side = wall.face === 'left' || wall.face === 'right', plane = wall.surface + (wall.face === 'front' || wall.face === 'right' ? -1 : 1) * ROOM_WINDOWS.proud;
  const local = new THREE.Matrix4().makeRotationY(paneYaw(wall.face)).scale(new THREE.Vector3(width, height, 1)).setPosition(side ? plane : along, y, side ? along : plane);
  return { matrix: new THREE.Matrix4().makeRotationY(plan.yaw).setPosition(plan.x, 0, plan.z).multiply(local), grid, seed };
}

export function buildHomeInteriorViews(world: Pick<World, 'homes' | 'facades'>): HomeInteriorViews {
  const group = new THREE.Group(), owned: THREE.Material[] = [];
  group.name = 'Beachfront home interiors';
  const homes = [...world.homes].map(([block, plan], pick) => ({ plan, pick, form: world.facades.get(block)?.form ?? 0 }));
  const own = <T extends THREE.Material>(material: T): T => {
    owned.push(material);
    return material;
  };
  const built = homes.map(({ plan, form }) => homeStructure(plan, form)), all = (part: keyof Structure): BoxItem[] => built.flatMap((home) => home[part]);
  const panes = homes.map(({ plan }): BoxItem => {
    const { x, width, bottom, top } = plan.window, { inset, thick, tint } = L.glass;
    const local = new THREE.Matrix4().makeScale(width - inset, top - bottom - inset, thick).setPosition(x, (bottom + top) / 2, (plan.depth - HOME.wall) / 2);
    return { matrix: new THREE.Matrix4().makeRotationY(plan.yaw).setPosition(plan.x, 0, plan.z).multiply(local), color: tint };
  });
  group.add(
    ...structureMeshes(all('boards'), own(interiorSurface(0xffffff, L.finish.boards, 0.02)), 'Beachfront home floors'),
    ...structureMeshes(all('tiles'), own(interiorSurface(0xffffff, L.finish.tiles, 0, undefined, undefined, 'cool-wall')), 'Beachfront home tiles'),
    ...structureMeshes(all('plaster'), own(interiorSurface(0xffffff, L.finish.wall)), 'Beachfront home walls'),
    ...structureMeshes(all('trim'), own(interiorSurface(0xffffff, L.finish.trim, 0, undefined, undefined, 'furniture')), 'Beachfront home trim'),
    ...structureMeshes(panes, own(interiorGlass(L.glass.tint, L.glass.opacity)), 'Beachfront home picture glass'),
  );
  const art = homeArt();
  const print = own(markInteriorMaterial(new THREE.MeshStandardMaterial({ color: L.print.paper, map: art, emissiveMap: art, emissive: 0xffffff, emissiveIntensity: L.print.glow, roughness: L.finish.print, alphaTest: 0.5 })));
  const hung = homes.map(({ plan, form, pick }) => {
    const mesh = new THREE.Mesh(homePrints(homeSheetPrints(plan.inside, L.floor, form, pick)), print);
    mesh.name = 'Beachfront home pictures and rugs';
    mesh.position.set(plan.x, 0, plan.z);
    mesh.rotation.y = plan.yaw;
    mesh.visible = false;
    group.add(mesh);
    return mesh;
  });
  const views = L.outlooks.map(({ place, name, back }) => {
    const panes = buildRoomWindowPanes(place);
    panes.mesh.name = name;
    panes.show(homes.flatMap(({ plan, pick }) => homeViews(plan.inside, L.floor).filter(({ wall }) => (wall.face === 'back') === back).map((view) => windowPane(plan, view, pick))));
    group.add(panes.mesh);
    return panes;
  });
  const batches = buildRoomBatches('Beachfront home', homes.map(({ plan, form, pick }) => furnishedRoom(plan, 0, (put) => furnishHome(put, plan, form, pick))), L.capacity);
  group.add(...batches.meshes);
  let lastX = Number.POSITIVE_INFINITY, lastZ = Number.POSITIVE_INFINITY;
  return {
    group,
    lamps: homes.flatMap(({ plan }) => homeLampSpots(plan.inside).map(({ x, z }) => ({
      x: plan.x + x * Math.cos(plan.yaw) + z * Math.sin(plan.yaw), y: HOME.ceiling - L.ceiling.thick, z: plan.z - x * Math.sin(plan.yaw) + z * Math.cos(plan.yaw), floorY: L.floor, color: L.lampTint, intensity: L.lampPower,
    }))),
    update(x, z) {
      if ((x - lastX) ** 2 + (z - lastZ) ** 2 < L.refresh ** 2) return;
      lastX = x;
      lastZ = z;
      batches.fill(x, z, L.reach);
      homes.forEach(({ plan }, i) => {
        const mesh = hung[i];
        if (mesh) mesh.visible = (plan.x - x) ** 2 + (plan.z - z) ** 2 < L.seen ** 2;
      });
    },
    dispose() {
      batches.dispose();
      for (const view of views) view.dispose();
      art.dispose();
      group.traverse((object) => { if (object instanceof THREE.Mesh) object.geometry.dispose(); });
      for (const material of owned) material.dispose();
    },
  };
}
