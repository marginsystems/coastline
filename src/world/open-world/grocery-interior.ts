import * as THREE from 'three';
import { GROCERY_STORE, type Fixture, type StoreLayout } from '../../../sim/world/grocery-store.ts';
import { onGround } from '../ground-layers.ts';
import { GROCERY_ART, paintAisles, paintNames, paintVinyl } from './grocery-art.ts';
import { canvasTexture, flatRects, spanMesh, type Span } from './grocery-mesh.ts';
import type { MarketBodies } from './market-bodies.ts';

export const GROCERY_INTERIOR = {
  paint: { wall: 0xefe6d2, band: 0x2f5a4f, slat: 0xa3744a, skirting: 0x3a4540, duct: 0xb9bebb, beam: 0xd8d3c6, end: 0x3c6a5c, kick: 0x3a4540, ticket: 0xf0d9a0, wood: 0xa67a50, steel: 0xc4c8c5 },
  lining: 0.03,
  ceiling: 7.56,
  skirting: 0.14,
  band: { low: 4.5, high: 5.9, out: 0.06 },
  slats: { low: 0.14, high: 4.5, pitch: 0.34, width: 0.22, out: 0.09, from: 1.4, until: 42 },
  duct: { y: 6.7, radius: 0.36, zs: [29, 45], sides: 16, short: 4 },
  beams: { every: 6.1, width: 0.22, low: 7.2, clear: 1 },
  floor: { tile: 4.8, roughness: 0.38 },
  nameBoards: { height: 0.92, out: 0.075 },
  aisles: { y: 3.55, height: 0.95, width: 2.1, back: 0.35, rod: 0.018, rodAt: 0.8, thick: 0.016 },
  end: { thick: 0.05, rise: 0.12, proud: 0.015, nearby: 0.1 },
  kick: { height: 0.2, inset: 0.06 },
  ticket: { height: 0.045, out: 0.008 },
  counter: { top: 0.05, over: 0.04, kick: 0.12, kickIn: 0.06, stripe: [0.62, 0.74], stripeOut: 0.008 },
  light: { day: 0.1, night: 0.28 },
  finish: { wall: [0.85, 0], duct: [0.4, 0.35], timber: [0.7, 0], steel: [0.4, 0.3], print: [0.8, 0] },
} as const;

const I = GROCERY_INTERIOR, S = GROCERY_STORE;

export type RoomPaint = (colour: number, finish?: readonly [roughness: number, metalness: number]) => THREE.MeshStandardMaterial;

export function roomPaints(): { readonly lit: THREE.MeshStandardMaterial[]; readonly paint: RoomPaint } {
  const lit: THREE.MeshStandardMaterial[] = [];
  return {
    lit,
    paint(color, [roughness, metalness] = I.finish.wall) {
      const material = new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive: color, emissiveIntensity: I.light.day });
      lit.push(material);
      return material;
    },
  };
}

export function linings({ floor, glass }: StoreLayout): Span[] {
  const { minX, maxX, minZ, maxZ } = floor, t = I.lining, low = S.floorY, high = I.ceiling;
  return [
    [minX, maxX, low, high, minZ, minZ + t],
    [minX, minX + t, low, high, minZ + t, maxZ - t],
    [maxX - t, maxX, low, high, minZ + t, maxZ - t],
    [minX, glass.minX, low, high, maxZ - t, maxZ],
    [glass.maxX, maxX, low, high, maxZ - t, maxZ],
    [glass.minX, glass.maxX, S.glass.height, high, maxZ - t, maxZ],
  ];
}

function finishes(store: StoreLayout, paint: RoomPaint): THREE.Object3D[] {
  const { minX, maxX, minZ, maxZ } = store.floor, { band, slats, duct, beams } = I, t = I.lining;
  const bands: Span[] = [
    [minX, maxX, band.low, band.high, minZ + t, minZ + band.out], [minX + t, minX + band.out, band.low, band.high, minZ + band.out, maxZ - band.out],
    [maxX - band.out, maxX - t, band.low, band.high, minZ + band.out, maxZ - band.out], [minX, maxX, band.low, band.high, maxZ - band.out, maxZ - t],
  ];
  const foot = S.floorY + I.skirting;
  const skirts: Span[] = [
    [minX + t, minX + band.out, S.floorY, foot, minZ, maxZ], [maxX - band.out, maxX - t, S.floorY, foot, minZ, maxZ],
    [minX, store.glass.minX, S.floorY, foot, maxZ - band.out, maxZ - t], [store.glass.maxX, maxX, S.floorY, foot, maxZ - band.out, maxZ - t],
  ];
  const boards: Span[] = [];
  for (let z = minZ + slats.from; z < slats.until; z += slats.pitch) boards.push([minX + t, minX + slats.out, slats.low, slats.high, z, z + slats.width]);
  const joists: Span[] = [];
  for (let x = minX + beams.every; x < maxX - beams.clear; x += beams.every) joists.push([x - beams.width / 2, x + beams.width / 2, beams.low, I.ceiling, minZ + t, maxZ - t]);
  const pipe = new THREE.InstancedMesh(new THREE.CylinderGeometry(duct.radius, duct.radius, maxX - minX - duct.short, duct.sides).rotateZ(Math.PI / 2), paint(I.paint.duct, I.finish.duct), duct.zs.length);
  duct.zs.forEach((z, i) => pipe.setMatrixAt(i, new THREE.Matrix4().makeTranslation((minX + maxX) / 2, duct.y, z)));
  pipe.name = 'Saltgrass air ducts';
  pipe.receiveShadow = true;
  return [
    spanMesh(linings(store), paint(I.paint.wall), 'Saltgrass room walls'),
    spanMesh(bands, paint(I.paint.band), 'Saltgrass wall band'),
    onGround(spanMesh(skirts, paint(I.paint.skirting), 'Saltgrass skirting'), 'solid'),
    spanMesh(boards, paint(I.paint.slat, I.finish.timber), 'Saltgrass produce slats'),
    spanMesh(joists, paint(I.paint.beam), 'Saltgrass ceiling beams'),
    pipe,
  ];
}

interface Board {
  readonly centre: readonly [number, number, number];
  readonly right: readonly [number, number, number];
  readonly width: number;
  readonly height: number;
  readonly cell: number;
}

function lettered(boards: readonly Board[], cells: number, material: THREE.MeshStandardMaterial, name: string): THREE.Mesh {
  const positions: number[] = [], uvs: number[] = [], normals: number[] = [], indices: number[] = [];
  for (const { centre, right, width, height, cell } of boards) {
    const first = positions.length / 3;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
      const across = (u - 0.5) * width;
      positions.push(centre[0] + right[0] * across, centre[1] + (v - 0.5) * height, centre[2] + right[2] * across);
      normals.push(-right[2], 0, right[0]);
      uvs.push(u, 1 - (cell + 1 - v) / cells);
    }
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  return mesh;
}

const WALL_RIGHT = { back: [1, 0, 0], front: [-1, 0, 0], left: [0, 0, -1], right: [0, 0, 1] } as const;

function wallNames({ floor }: StoreLayout, printed: (map: THREE.Texture) => THREE.MeshStandardMaterial): THREE.Mesh {
  const { nameBoards, band } = I, { pixels: [w, h], names } = GROCERY_ART.names, y = (band.low + band.high) / 2;
  const map = canvasTexture(w, h * names.length, paintNames);
  const boards = names.map(({ wall, at, width }, cell): Board => {
    const centre = wall === 'back' ? [at, y, floor.minZ + nameBoards.out] as const : wall === 'front' ? [at, y, floor.maxZ - nameBoards.out] as const
      : wall === 'left' ? [floor.minX + nameBoards.out, y, at] as const : [floor.maxX - nameBoards.out, y, at] as const;
    return { centre, right: WALL_RIGHT[wall], width, height: nameBoards.height, cell };
  });
  const material = printed(map);
  Object.assign(material, { transparent: true, depthWrite: false });
  return lettered(boards, names.length, material, 'Saltgrass department names');
}

export function aisleCentres(): number[] {
  const { fromX, step, count } = S.shelving;
  return Array.from({ length: count - 1 }, (_, i) => fromX + (i + 0.5) * step);
}

function aisleSigns(printed: (map: THREE.Texture) => THREE.MeshStandardMaterial, paint: RoomPaint): THREE.Object3D[] {
  const { y, height, width, back, rod, rodAt, thick } = I.aisles, { pixels: [w, h], sharp, goods } = GROCERY_ART.aisles;
  const map = canvasTexture(w * sharp, h * sharp * goods.length, paintAisles);
  const boards: Board[] = [], rods: Span[] = [];
  aisleCentres().forEach((x, cell) => {
    for (const [z, facing] of [[S.shelving.maxZ - back, 1], [S.shelving.minZ + back, -1]] as const) {
      boards.push({ centre: [x, y, z + facing * thick], right: [facing, 0, 0], width, height, cell }, { centre: [x, y, z - facing * thick], right: [-facing, 0, 0], width, height, cell });
      for (const side of [-rodAt, rodAt]) rods.push([x + side - rod, x + side + rod, y + height / 2, I.ceiling, z - rod, z + rod]);
    }
  });
  return [lettered(boards, goods.length, printed(map), 'Saltgrass aisle signs'), spanMesh(rods, paint(I.paint.skirting), 'Saltgrass sign rods')];
}

export function shelfTrim(shelves: readonly Fixture[], levels: readonly number[], paint: RoomPaint, moving: MarketBodies): THREE.Object3D[] {
  const { end, kick, ticket } = I, { minZ, maxZ } = S.shelving;
  const ends: Span[] = [], endOwners: Fixture[] = [], kicks: Span[] = [], tickets: Span[] = [];
  for (const shelf of shelves) {
    const { x, y, width } = shelf, from = shelf.z - shelf.depth / 2, to = shelf.z + shelf.depth / 2, half = width / 2;
    kicks.push([x - half + kick.inset, x + half - kick.inset, y, y + kick.height, from, to]);
    for (const level of levels) for (const side of [-1, 1]) {
      const face = x + side * half, outer = face + side * ticket.out;
      tickets.push([Math.min(face, outer), Math.max(face, outer), y + level - ticket.height, y + level, from, to]);
    }
    for (const [near, z] of [[from - minZ < end.nearby, from - end.proud], [maxZ - to < end.nearby, to + end.proud - end.thick]] as const) if (near) {
      ends.push([x - half - end.proud, x + half + end.proud, y, y + shelf.height + end.rise, z, z + end.thick]);
      endOwners.push(shelf);
    }
  }
  return [
    moving.batch(onGround(spanMesh(ends, paint(I.paint.end), 'Saltgrass shelf ends'), 'solid'), endOwners),
    moving.batch(onGround(spanMesh(kicks, paint(I.paint.kick), 'Saltgrass shelf bases'), 'solid'), shelves),
    moving.batch(onGround(spanMesh(tickets, paint(I.paint.ticket), 'Saltgrass price strips'), 'solid'), shelves),
  ];
}

export function checkoutTrim(counters: readonly Fixture[], paint: RoomPaint, moving: MarketBodies): THREE.Object3D[] {
  const { top, over, kick, kickIn, stripe, stripeOut } = I.counter;
  const box = (f: Fixture, grow: number, low: number, high: number): Span => [f.x - f.width / 2 - grow, f.x + f.width / 2 + grow, f.y + low, f.y + high, f.z - f.depth / 2 - grow, f.z + f.depth / 2 + grow];
  return [
    moving.batch(onGround(spanMesh(counters.map((f) => box(f, 0, kick, f.height - top)), paint(I.paint.wood, I.finish.timber), 'Saltgrass checkouts'), 'solid'), counters),
    moving.batch(onGround(spanMesh(counters.map((f) => box(f, -kickIn, 0, kick)), paint(I.paint.kick), 'Saltgrass checkout bases'), 'solid'), counters),
    moving.batch(spanMesh(counters.map((f) => box(f, over, f.height - top, f.height)), paint(I.paint.steel, I.finish.steel), 'Saltgrass checkout tops'), counters),
    moving.batch(spanMesh(counters.map((f) => box(f, stripeOut, stripe[0], stripe[1])), paint(I.paint.band), 'Saltgrass checkout stripes'), counters),
  ];
}

function vinyl(): THREE.CanvasTexture {
  const { pixels } = GROCERY_ART.vinyl, map = canvasTexture(pixels, pixels, paintVinyl);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

export function salesFloor({ floor, door, frontZ }: StoreLayout, lit: THREE.MeshStandardMaterial[]): THREE.Mesh {
  const map = vinyl();
  const material = new THREE.MeshStandardMaterial({ map, roughness: I.floor.roughness, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: I.light.day });
  lit.push(material);
  const doorway = { minX: door.x - door.halfWidth, maxX: door.x + door.halfWidth, minZ: floor.maxZ, maxZ: frontZ };
  const mesh = onGround(new THREE.Mesh(flatRects([floor, doorway], S.floorY, I.floor.tile), material), 'pavement');
  mesh.name = 'Saltgrass sales floor';
  mesh.receiveShadow = true;
  return mesh;
}

export function roomDetails(store: StoreLayout, lit: THREE.MeshStandardMaterial[], paint: RoomPaint): THREE.Object3D[] {
  const printed = (map: THREE.Texture): THREE.MeshStandardMaterial => {
    const material = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: I.light.day, roughness: I.finish.print[0] });
    lit.push(material);
    return material;
  };
  return [...finishes(store, paint), wallNames(store, printed), ...aisleSigns(printed, paint)];
}
