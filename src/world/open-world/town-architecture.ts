import type { Standing } from '../../render/contour.ts';
import * as THREE from 'three';
import type { FacadeWear } from './town-facade-wear.ts';

export type Roof = 'roof' | 'hip-roof' | 'shed-roof';
export type MaterialKey = 'relief' | 'condenser' | 'garden' | 'wall' | 'timber' | 'stucco' | 'brick' | 'sign' | 'metal' | 'glass' | 'lit' | 'paving' | 'window' | 'interior' | FacadeWear | Roof;
export interface ArchitecturePart {
  readonly kind: MaterialKey;
  readonly planted?: boolean;
  readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly pitch?: number;
  readonly size: readonly [number, number, number]; readonly tint: number;
}
export type AddPart = (kind: MaterialKey, x: number, y: number, depth: number, size: ArchitecturePart['size'], tint: number, pitch?: number, planted?: boolean) => void;

const COAST_HOMES = [
  { name: 'stucco', roof: 'hip-roof', rise: 1.95, eave: 0.62, walls: 0xf1dfd0, roofing: 0xb0634e, trim: 0xebe3d5, door: 0x5c4d45, shutters: false },
  { name: 'craftsman', roof: 'roof', rise: 2.52, eave: 0.86, walls: 0xc2d0c0, roofing: 0x5d5853, trim: 0xe6decb, door: 0x8b5b44, shutters: true },
  { name: 'beach duplex', roof: 'shed-roof', rise: 1.19, eave: 0.54, walls: 0xbdd0d4, roofing: 0x6f7673, trim: 0xe8eae0, door: 0x456b70, shutters: false },
  { name: 'cottage', roof: 'roof', rise: 2.8, eave: 0.52, walls: 0xf4e8d2, roofing: 0x76645e, trim: 0xf0ead8, door: 0x567b77, shutters: true },
] as const satisfies ReadonlyArray<{
  readonly name: string; readonly roof: Roof; readonly rise: number; readonly eave: number;
  readonly walls: number; readonly roofing: number; readonly trim: number; readonly door: number;
  readonly shutters: boolean;
}>;

const ARCHITECTURE = {
  eaveSpacing: 3.25, eaveInset: 0.83, beamDrop: 0.28, bracketDrop: 0.57,
  bracketWidth: 0.155, beamDimension: 0.22, eaveEnd: 0.12,
  ridgeHalf: 0.23,
  shedLowEdge: 0.24,
  doorHeight: 2.15,
  doorWidth: 1.02,
  frame: 0.116,
  casingDepth: 0.19,
  handle: 0x9a8766,
  glazing: 0x263441,
  stepHeight: 0.136,
  roofTrim: 0.155,
  houseFlue: [0.46, 0.86, 0.52],
} as const;

const ENTRANCE = {
  recess: 0.18,
  stoopDepth: 0.34,
  stoopWiden: 0.58,
  stoopProjection: 0.68,
  leafDepth: 0.085,
  casingProjection: 0.28,
  lintelProjection: 0.29,
  shopGlassInset: 0.18,
  shopGlassWidth: 0.7,
  shopGlassHeight: 0.57,
  glassWidth: 0.54,
  glassHeight: 0.36,
  glassLevel: 0.69,
  glassProjection: 0.235,
  glassThickness: 0.03,
  handleSide: 0.32,
  handleLevel: 0.49,
  handleProjection: 0.27,
  handleSize: [0.135, 0.054, 0.076],
  lampSide: 0.79,
  lampBoxLevel: 0.79,
  lampBoxProjection: 0.22,
  lampBoxSize: [0.1, 0.31, 0.18],
  lampLevel: 0.75,
  lampProjection: 0.3,
  lampSize: [0.091, 0.148, 0.108],
  lampColour: 0xd2bd93,
} as const;

const GUTTER = {
  span: 0.96,
  eaveInset: 0.34,
  outset: 0.34,
  depth: 0.27,
  height: 0.14,
  pipeWidth: 0.115,
  pipeOutset: 0.18,
  pipeSide: 0.46,
  elbowHeight: 0.29,
  elbowDepth: 0.48,
  strapLevels: [0.21, 0.48, 0.76],
  strapSize: [0.152, 0.075, 0.154],
} as const;

const COASTAL_ROOF = {
  alignedSine: 0.5,
  ridgeSink: 0.07,
  flueOffsetX: 0.2,
  flueSetback: 0.1,
  flueRise: 0.67,
} as const;

export type CoastalHome = typeof COAST_HOMES[number];

export function coastalHomeByForm(form: number): CoastalHome {
  return COAST_HOMES[form] ?? COAST_HOMES[0];
}

export function timberEaves(add: AddPart, home: CoastalHome, span: number, wallTop: number): void {
  if (home.name !== 'craftsman' && home.name !== 'cottage') return;
  const { eaveSpacing, eaveInset, beamDrop, bracketDrop, bracketWidth, beamDimension, eaveEnd } = ARCHITECTURE;
  const reach = home.eave - eaveEnd, level = wallTop - beamDrop;
  const run = Math.max(0, span - eaveInset * 2), bays = Math.max(1, Math.round(run / eaveSpacing));
  add('metal', 0, level, reach, [span, beamDimension, beamDimension], home.door);
  for (let i = 0; i <= bays; i++) {
    const u = run * (i / bays - 0.5);
    add('wall', u, level - bracketDrop / 2, reach / 2, [bracketWidth, bracketWidth, Math.hypot(reach, bracketDrop)], home.trim, -Math.atan2(bracketDrop, reach));
    add('metal', u, level + beamDimension / 2, reach / 2, [beamDimension, beamDimension, home.eave + eaveEnd], home.door);
  }
}

export function roofGeometry(kind: Roof): THREE.BufferGeometry {
  const line = new THREE.Shape();
  if (kind !== 'hip-roof') {
    line.moveTo(-0.5, 0).lineTo(0.5, 0);
    if (kind === 'shed-roof') line.lineTo(0.5, 1).lineTo(-0.5, ARCHITECTURE.shedLowEdge);
    else line.lineTo(0, 1);
    line.lineTo(-0.5, 0);
    return new THREE.ExtrudeGeometry(line, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
  }
  const ridge = ARCHITECTURE.ridgeHalf;
  const vertices = [
    [-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 0, 0.5], [-0.5, 0, 0.5], [-ridge, 1, 0], [ridge, 1, 0],
  ] as const;
  const face = [0, 5, 1, 0, 4, 5, 1, 5, 2, 2, 4, 3, 2, 5, 4, 3, 4, 0, 3, 1, 2, 3, 0, 1];
  const geometry = new THREE.BufferGeometry(), position: number[] = [], uv: number[] = [];
  for (const index of face) {
    const vertex = vertices[index];
    if (vertex) {
      position.push(...vertex);
      uv.push(vertex[0] + vertex[2] * 0.7 + 0.5, vertex[1] * 0.6 + vertex[2] + 0.5);
    }
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return geometry;
}

export function entrance(add: AddPart, u: number, base: number, width: number, colour: number, surround: number, shop: boolean): void {
  const { frame, casingDepth, doorHeight, stepHeight } = ARCHITECTURE;
  const lintel = base + doorHeight;
  add('wall', u, base + stepHeight / 2, ENTRANCE.stoopDepth, [width + ENTRANCE.stoopWiden, stepHeight, ENTRANCE.stoopProjection], surround);
  add('metal', u, base + doorHeight / 2 + stepHeight, ENTRANCE.recess, [width, doorHeight, ENTRANCE.leafDepth], colour);
  for (const side of [-1, 1]) add('wall', u + side * (width / 2 + frame / 2), base + doorHeight / 2, ENTRANCE.casingProjection, [frame, doorHeight + frame, casingDepth], surround);
  add('wall', u, lintel + frame, ENTRANCE.lintelProjection, [width + 2 * frame, frame, casingDepth], surround);
  add('glass', u - (shop ? width * ENTRANCE.shopGlassInset : 0), base + doorHeight * ENTRANCE.glassLevel, ENTRANCE.glassProjection, [width * (shop ? ENTRANCE.shopGlassWidth : ENTRANCE.glassWidth), shop ? doorHeight * ENTRANCE.shopGlassHeight : ENTRANCE.glassHeight, ENTRANCE.glassThickness], ARCHITECTURE.glazing);
  add('metal', u + width * ENTRANCE.handleSide, base + doorHeight * ENTRANCE.handleLevel, ENTRANCE.handleProjection, ENTRANCE.handleSize, ARCHITECTURE.handle);
  if (!shop) {
    add('wall', u + width * ENTRANCE.lampSide, base + doorHeight * ENTRANCE.lampBoxLevel, ENTRANCE.lampBoxProjection, ENTRANCE.lampBoxSize, surround);
    add('lit', u + width * ENTRANCE.lampSide, base + doorHeight * ENTRANCE.lampLevel, ENTRANCE.lampProjection, ENTRANCE.lampSize, ENTRANCE.lampColour);
  }
}

export function rainGutter(add: AddPart, span: number, wallTop: number, colour: number, side: -1 | 1): void {
  const { eaveInset, outset, height, depth, pipeWidth, pipeOutset, pipeSide, elbowHeight, elbowDepth } = GUTTER;
  const eave = wallTop - eaveInset;
  const u = side * span * pipeSide;
  add('metal', 0, eave, outset, [span * GUTTER.span, height, depth], colour);
  add('metal', u, (eave + elbowHeight) / 2, pipeOutset, [pipeWidth, eave - elbowHeight, pipeWidth], colour);
  add('metal', u, eave - height / 2, (pipeOutset + outset) / 2, [pipeWidth, pipeWidth, outset - pipeOutset + pipeWidth], colour);
  add('metal', u, elbowHeight, pipeOutset + elbowDepth / 2 - pipeWidth / 2, [pipeWidth, pipeWidth, elbowDepth], colour);
  for (const level of GUTTER.strapLevels) add('metal', u, eave * level, pipeOutset, GUTTER.strapSize, colour);
}

export function coastalRoof(
  out: ArchitecturePart[], style: CoastalHome, x: number, z: number, height: number, front: number, width: number, depth: number,
): void {
  const roofWidth = width + style.eave * 2, roofDepth = depth + style.eave * 2;
  const slopeYaw = style.name === 'craftsman' || style.name === 'beach duplex' ? front + Math.PI / 2 : front;
  const alongX = Math.abs(Math.sin(slopeYaw)) < COASTAL_ROOF.alignedSine;
  out.push({ kind: style.roof, x, z, y: height - COASTAL_ROOF.ridgeSink, yaw: slopeYaw, size: alongX ? [roofWidth, style.rise, roofDepth] : [roofDepth, style.rise, roofWidth], tint: style.roofing });
  out.push({ kind: 'metal', x, z, y: height, yaw: 0, size: [roofWidth, ARCHITECTURE.roofTrim, roofDepth], tint: style.trim });
  if (style.name === 'craftsman' || style.name === 'cottage') {
    out.push({ kind: 'wall', x: x + width * COASTAL_ROOF.flueOffsetX, z: z - depth * COASTAL_ROOF.flueSetback, y: height + style.rise * COASTAL_ROOF.flueRise, yaw: 0, size: ARCHITECTURE.houseFlue, tint: style.walls });
  }
}

export const pieceStanding = ({ x, z, yaw, size }: ArchitecturePart): Standing => ({ x, z, yaw, width: size[0], depth: size[2] });

export function pieceWriter() {
  const mat = new THREE.Matrix4(), point = new THREE.Vector3(), scale = new THREE.Vector3();
  const orientation = new THREE.Euler(0, 0, 0, 'YXZ'), turn = new THREE.Quaternion(), tint = new THREE.Color();
  const cache = new WeakMap<ArchitecturePart, Float32Array>();
  return (mesh: THREE.InstancedMesh, index: number, piece: ArchitecturePart): void => {
    let packed = cache.get(piece);
    if (!packed) {
      mat.compose(point.set(piece.x, piece.y, piece.z), turn.setFromEuler(orientation.set(piece.pitch ?? 0, piece.yaw, 0)), scale.set(...piece.size));
      tint.setHex(piece.tint);
      packed = new Float32Array(19);
      packed.set(mat.elements, 0);
      packed[16] = tint.r;
      packed[17] = tint.g;
      packed[18] = tint.b;
      cache.set(piece, packed);
    }
    const mArr = mesh.instanceMatrix.array;
    const base = index * 16;
    for (let k = 0; k < 16; k++) mArr[base + k] = packed[k] ?? 0;
    if (mesh.instanceColor === null) {
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count * 3), 3);
    }
    const colorArray = mesh.instanceColor.array;
    const c = index * 3;
    colorArray[c] = packed[16] ?? 1;
    colorArray[c + 1] = packed[17] ?? 1;
    colorArray[c + 2] = packed[18] ?? 1;
  };
}
