import * as THREE from 'three';
import { buildingFrontage, FACADE, isProceduralBuilding, loadingBays } from '../../../sim/world/building-facade.ts';
import type { World } from '../../../sim/world/world.ts';
import { seededRandom } from '../random.ts';
import type { AddPart } from './town-architecture.ts';

export const WAREHOUSE_FRONT = {
  belt: 0.61,
  flank: { share: 0.62, every: 2, conduit: -0.42, clear: 0.5 },
  strip: { at: 0.73, height: 0.9 },
  rib: { width: 0.52, reach: 0.16, foot: 0.72, overDoor: 2.62, clearTop: 0.3, edge: 0.4 },
  window: { floor: 4.95, clearBelt: 0.5, tallest: 2.6, share: 0.94, column: 1.25, rows: 3, bar: 0.05, frame: 0.12, glass: 0.06, face: 0.13, sill: 0.16 },
  lamp: { y: 5.55, arm: 0.62, shade: [0.4, 0.16, 0.4], bulb: [0.24, 0.05, 0.24] },
  glassTints: [0x456170, 0x526067, 0x3b586e],
  frameTint: 0x2f3a3c,
  ribTint: 0xc9c2b2,
  lampTint: 0x2c4a44,
  bulbTint: 0xf5d9a0,
} as const;

export const WAREHOUSE_SIGN = {
  names: ['Westline Cold Storage', 'Tidewater Packing Co.', 'Anchor Point Freight'],
  cell: [2048, 256],
  aspect: 8,
  clearance: 0.3,
  cornice: 0.34,
  tallest: 1.9,
  widthShare: 0.6,
  board: { depth: 0.1, margin: 0.22, frame: 0.09, tints: [0x24433f, 0x2d3f56, 0x54302a] },
  letterLift: 0.02,
  ink: '#efe3c6',
  font: 'bold 188px Rockwell, "Roboto Slab", Georgia, serif',
  wear: 5200,
  flake: [2, 15],
  seed: 4127,
} as const;

export function ribPositions(span: number, form: number): readonly number[] {
  const bays = loadingBays(span, form), { width, edge } = WAREHOUSE_FRONT.rib;
  const between = bays.slice(1).map((bay, i) => ((bays[i]?.u ?? bay.u) + bay.u) / 2);
  const end = span / 2 - edge - width / 2;
  return [-end, ...between, end];
}

export function factoryWindow(height: number): { readonly y: number; readonly height: number } | null {
  const { floor, clearBelt, tallest } = WAREHOUSE_FRONT.window;
  const room = height * WAREHOUSE_FRONT.belt - clearBelt - floor;
  if (room < 1) return null;
  const tall = Math.min(room, tallest);
  return { y: floor + room / 2, height: tall };
}

export type Opening = { readonly lo: number; readonly hi: number };

export function ribFoot(u: number, openings: readonly Opening[]): number {
  const { width, foot, overDoor } = WAREHOUSE_FRONT.rib;
  return openings.some(({ lo, hi }) => u + width / 2 > lo && u - width / 2 < hi) ? overDoor : foot;
}

export function warehouseFront(add: AddPart, near: AddPart, span: number, height: number, form: number, lit: number, openings: readonly Opening[]): void {
  const { rib, lamp, ribTint, lampTint, bulbTint } = WAREHOUSE_FRONT;
  const top = height - rib.clearTop;
  for (const u of ribPositions(span, form)) {
    const foot = ribFoot(u, openings);
    add('wall', u, (foot + top) / 2, rib.reach / 2, [rib.width, top - foot, rib.reach], ribTint);
    near('metal', u, lamp.y + 0.2, rib.reach + lamp.arm / 2, [0.06, 0.06, lamp.arm], lampTint);
    near('metal', u, lamp.y, rib.reach + lamp.arm, lamp.shade, lampTint);
    near('lit', u, lamp.y - lamp.shade[1] / 2 - lamp.bulb[1] / 2, rib.reach + lamp.arm, lamp.bulb, bulbTint);
  }
  nameBoard(add, span, height, WAREHOUSE_SIGN.board.tints[form % WAREHOUSE_SIGN.board.tints.length] ?? WAREHOUSE_SIGN.board.tints[0]);
  loadingBays(span, form).forEach((bay, i) => factoryPanes(add, bay.u, bay.width * WAREHOUSE_FRONT.window.share, height, i + form, (i + form) % 3 === 0 ? lit : null));
}

export function flankWindows(span: number): readonly { readonly u: number; readonly width: number }[] {
  const { share, every, conduit, clear } = WAREHOUSE_FRONT.flank;
  const panels = Math.max(2, Math.round(span / FACADE.warehousePier.interval)), panel = span / panels, width = panel * share;
  return Array.from({ length: panels }, (_, i) => ({ u: ((i + 0.5) / panels - 0.5) * span, width }))
    .filter(({ u }, i) => i % every === 0 && Math.abs(u - conduit * span) > width / 2 + clear);
}

export function warehouseFlank(add: AddPart, span: number, height: number, form: number): void {
  flankWindows(span).forEach(({ u, width }, i) => factoryPanes(add, u, width, height, i + form, null));
}

function factoryPanes(add: AddPart, u: number, width: number, height: number, variant: number, lit: number | null): void {
  const { window, glassTints, frameTint, ribTint } = WAREHOUSE_FRONT, opening = factoryWindow(height);
  if (!opening) return;
  const { y } = opening, tall = opening.height;
  add(lit === null ? 'glass' : 'lit', u, y, window.glass, [width, tall, 0.06], lit ?? glassTints[variant % glassTints.length] ?? glassTints[0]);
  for (const side of [-1, 1]) {
    add('metal', u + side * width / 2, y, window.face, [window.frame, tall + window.frame, 0.12], frameTint);
    add('metal', u, y + side * tall / 2, window.face, [width + window.frame, window.frame, 0.12], frameTint);
  }
  add('wall', u, y - tall / 2 - window.sill, 0.15, [width + 0.4, window.sill, 0.3], ribTint);
  const columns = Math.max(3, Math.round(width / window.column));
  for (let column = 1; column < columns; column++) {
    add('metal', u + (column / columns - 0.5) * width, y, window.face, [window.bar, tall, 0.05], frameTint);
  }
  for (let row = 1; row < window.rows; row++) {
    add('metal', u, y + (row / window.rows - 0.5) * tall, window.face, [width, window.bar, 0.05], frameTint);
  }
}

export interface PaintedName {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly width: number;
  readonly height: number;
  readonly cell: number;
}

export function boardFace(): number {
  return WAREHOUSE_FRONT.rib.reach + WAREHOUSE_SIGN.board.depth;
}

export function nameHeight(span: number, height: number): { readonly y: number; readonly tall: number } | null {
  const { strip } = WAREHOUSE_FRONT, { aspect, board, clearance, cornice, tallest, widthShare } = WAREHOUSE_SIGN;
  const low = height * strip.at + strip.height / 2 + clearance, high = height - cornice - clearance;
  const tall = Math.min(tallest, high - low - board.margin * 2, span * widthShare / aspect);
  return tall > 0 ? { y: (low + high) / 2, tall } : null;
}

export function nameBoard(add: AddPart, span: number, height: number, tint: number): void {
  const place = nameHeight(span, height), { aspect, board } = WAREHOUSE_SIGN, back = WAREHOUSE_FRONT.rib.reach;
  if (!place) return;
  const width = place.tall * aspect + board.margin * 2, tall = place.tall + board.margin * 2;
  add('metal', 0, place.y, back + board.depth / 2, [width, tall, board.depth], tint);
  for (const side of [-1, 1]) {
    add('metal', side * width / 2, place.y, back + board.depth / 2, [board.frame, tall + board.frame, board.depth + 0.05], WAREHOUSE_FRONT.ribTint);
    add('metal', 0, place.y + side * tall / 2, back + board.depth / 2, [width + board.frame, board.frame, board.depth + 0.05], WAREHOUSE_FRONT.ribTint);
  }
}

export function paintedNames(world: World): readonly PaintedName[] {
  const names: PaintedName[] = [];
  const { aspect, letterLift } = WAREHOUSE_SIGN;
  for (const block of world.blocks) {
    if (block.kind !== 'warehouse' || !isProceduralBuilding(block)) continue;
    const { x, z, width: w, depth: d, height, yaw } = buildingFrontage(world, block);
    const sine = Math.sin(yaw), cosine = Math.cos(yaw), turned = Math.abs(sine) > 0.5;
    const span = turned ? d : w, depth = (turned ? w : d) / 2 + boardFace() + letterLift;
    const place = nameHeight(span, height);
    if (!place) continue;
    names.push({ x: x + depth * sine, y: place.y, z: z + depth * cosine, yaw, width: place.tall * aspect, height: place.tall, cell: names.length % WAREHOUSE_SIGN.names.length });
  }
  return names;
}

function paintName(paint: CanvasRenderingContext2D, name: string, cell: number): void {
  const { cell: [width, height], ink, font, wear, flake, seed } = WAREHOUSE_SIGN;
  const random = seededRandom(seed + cell);
  paint.save();
  paint.translate(0, cell * height);
  paint.beginPath();
  paint.rect(0, 0, width, height);
  paint.clip();
  paint.fillStyle = ink;
  paint.font = font;
  paint.textAlign = 'center';
  paint.textBaseline = 'middle';
  paint.fillText(name.toUpperCase(), width / 2, height / 2, width * 0.97);
  paint.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < wear; i++) {
    paint.globalAlpha = 0.1 + random() * 0.5;
    paint.fillRect(random() * width, random() * height, flake[0] + random() * flake[1], 1 + random() * 4);
  }
  paint.restore();
}

export function buildWarehouseNames(world: World): THREE.Mesh {
  const { names, cell: [width, height] } = WAREHOUSE_SIGN;
  const sheet = document.createElement('canvas');
  sheet.width = width;
  sheet.height = height * names.length;
  const paint = sheet.getContext('2d');
  if (paint) names.forEach((name, i) => paintName(paint, name, i));
  const map = new THREE.CanvasTexture(sheet);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [];
  for (const name of paintedNames(world)) {
    const sine = Math.sin(name.yaw), cosine = Math.cos(name.yaw), first = position.length / 3;
    for (const [side, rise] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const along = side * name.width / 2;
      position.push(name.x + along * cosine, name.y + rise * name.height / 2, name.z - along * sine);
      normal.push(sine, 0, cosine);
      uv.push((side + 1) / 2, 1 - (name.cell + (1 - rise) / 2) / names.length);
    }
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  const material = new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.92 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Warehouse painted names';
  mesh.receiveShadow = true;
  return mesh;
}
