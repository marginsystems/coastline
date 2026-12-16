import { onGround } from '../ground-layers.ts';
import * as THREE from 'three';
import { buildingSunSource } from '../../render/building-sun.ts';
import { interiorGlass, interiorLamp, interiorSurface } from './interior-materials.ts';
import { LATIGO_FRONTAGE, LATIGO_VISITORS, openingFrontPoint, type OpeningLot } from '../../../sim/world/latigo-opening.ts';
import { lerp } from '../../../sim/math.ts';
import { NPC_MOTION, smoothTurnPose } from '../../../sim/world/npc-motion.ts';
import { nearestRoad, roadPointAt, roadSample } from '../../../sim/world/roads.ts';
import type { World } from '../../../sim/world/world.ts';
import { boxes, type BoxPlacement } from '../coast/ribbon.ts';
import { sceneryModels } from '../scenery-models.ts';
import { latigoParking } from './latigo-parking.ts';
import { surfaceMaps } from '../surfaces.ts';
import type { CoastalPose, CoastalVisitor } from './coastal-people.ts';
import { COFFEE_LIGHT_LAYOUT, COFFEE_PARKING } from './latigo-coffee-layout.ts';
import { coffeeAmbientBake } from './latigo-coffee-light.ts';
import { roofGeometry, type Roof } from './town-architecture.ts';
import { townMasonry } from './town-masonry.ts';

const FRONTAGE = {
  reach: 240,
  roomReach: 56,
  roomShare: 0.43,
  nearVisitorReach: 80,
  lowVisitorReach: 53,
  roofEave: 0.48,
  access: { roadReach: 28, shoulder: 1.22, vergeY: 0.017, mouthFlare: 0.58 },
  sign: { width: 512, height: 128, title: 55, subhead: 20, baseline: 65, subheadAt: 105, maxText: 480 },
  colours: {
    cream: 0xe6d7b8, plaster: 0x9caa9a, olive: 0x52654d, lining: 0x927358,
    ink: 0x3f4a42, bark: 0x7b563b, deck: 0x99978c, roof: 0x656761,
    warm: 0xffdab2, glass: 0xabc1b7, red: 0x9e6752, white: 0xe0d5b6,
    patioChair: 0x385957, parking: 0xb4a58b,
  },
} as const;

const F = FRONTAGE.colours;
type Piece = readonly [x: number, y: number, z: number, width: number, height: number, depth: number];

function batch(material: THREE.Material, parts: readonly Piece[], castsShadow = false): THREE.InstancedMesh {
  const placements: BoxPlacement[] = parts.map(([x, y, z, width, height, depth]) => ({ x, y, z, yaw: 0, size: [width, height, depth] }));
  const mesh = boxes(placements, material);
  mesh.frustumCulled = true;
  mesh.receiveShadow = true;
  mesh.castShadow = castsShadow;
  mesh.computeBoundingSphere();
  return castsShadow ? buildingSunSource(mesh) : mesh;
}

function finish(colour: number, roughness = 0.8): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: colour, roughness });
}

function sign(name: string, detail: string, enamel: string, ink: string, width: number, height: number) {
  const spec = FRONTAGE.sign;
  const canvas = document.createElement('canvas');
  canvas.width = spec.width;
  canvas.height = spec.height;
  const paint = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  if (paint) {
    paint.fillStyle = enamel;
    paint.fillRect(0, 0, spec.width, spec.height);
    paint.textAlign = 'center';
    paint.fillStyle = ink;
    paint.font = `bold ${spec.title}px Georgia, serif`;
    paint.fillText(name, spec.width / 2, spec.baseline, spec.maxText);
    paint.font = `bold ${spec.subhead}px sans-serif`;
    paint.fillText(detail, spec.width / 2, spec.subheadAt, spec.maxText);
  }
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshStandardMaterial({ map: texture, roughness: 0.82 }));
  mesh.receiveShadow = true;
  return mesh;
}

function shell(lot: OpeningLot): Piece[] {
  const wall = LATIGO_FRONTAGE.lots[lot.use].walls;
  const y = LATIGO_FRONTAGE.slabY + lot.wallHeight / 2;
  return [
    [0, y, -lot.depth + wall / 2, lot.width, lot.wallHeight, wall],
    ...[-1, 1].map((side): Piece => [side * (lot.width - wall) / 2, y, -lot.depth / 2, wall, lot.wallHeight, lot.depth]),
  ];
}

function top(lot: OpeningLot, kind: Roof, material: THREE.Material) {
  const roof = new THREE.Mesh(roofGeometry(kind), material);
  roof.scale.set(lot.width + FRONTAGE.roofEave, lot.roofRise, lot.depth + FRONTAGE.roofEave);
  roof.position.set(0, LATIGO_FRONTAGE.slabY + lot.wallHeight, -lot.depth / 2);
  roof.receiveShadow = true;
  roof.castShadow = true;
  return buildingSunSource(roof);
}

function coffee(lot: OpeningLot, group: THREE.Group, near: THREE.Group, far: THREE.Group, paving: THREE.MeshStandardMaterial, gravel: THREE.MeshStandardMaterial): readonly THREE.Object3D[] {
  const bake = coffeeAmbientBake();
  const stucco = townMasonry(3.8, 'stucco');
  stucco.color.setHex(F.cream);
  const trim = finish(F.ink), wood = finish(F.bark), olive = finish(F.olive);
  const wallTop = LATIGO_FRONTAGE.slabY + lot.wallHeight, belt = finish(F.white);
  group.add(batch(bake(stucco, 'wall'), [...shell(lot), ...COFFEE_LIGHT_LAYOUT.wall], true),
    batch(belt, [[0, wallTop + 0.38, -lot.depth / 2, lot.width + 0.33, 0.19, lot.depth + 0.32]], true),
    batch(olive, [[0, wallTop + 0.19, -lot.depth / 2, lot.width + 0.15, 0.29, lot.depth + 0.14]]));
  const awning = batch(olive, COFFEE_LIGHT_LAYOUT.canopy, true);
  awning.name = 'Latigo Coffee canopy';
  const patio = batch(bake(paving.clone(), 'apron'), [COFFEE_LIGHT_LAYOUT.slab]);
  group.add(awning, patio, batch(gravel, [COFFEE_PARKING.pad]));
  const plate = sign('LATIGO COFFEE', 'COFFEE  /  PIE  /  TO GO', '#e2cfa4', '#344337', 5.6, 0.66);
  plate.position.set(-0.62, 3.43, 0.165);
  const returnSign = sign('LATIGO COFFEE', 'ESPRESSO  /  BAKERY', '#657059', '#f5e3bc', 5.15, 1.13);
  returnSign.position.set(lot.width / 2 + 0.025, 2.49, -2.85);
  returnSign.rotation.y = Math.PI / 2;
  group.add(plate, returnSign);
  group.add(batch(trim, COFFEE_LIGHT_LAYOUT.frame, true));
  const glass = interiorGlass(F.glass, 0.2);
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(4.84, 1.94), glass);
  pane.position.set(-1.98, 1.77, 0.025);
  const lamp = interiorLamp(F.warm, 0.85);
  const lining = interiorSurface(F.lining, 0.88, 0, 0x563a27, 0.35);
  const innerFloor = interiorSurface(0xa4927a, 0.76, 0);
  const innerCeiling = interiorSurface(0xe4dbc8, 0.88, 0);
  const innerWood = interiorSurface(F.bark, 0.72, 0.04);
  const innerTrim = interiorSurface(F.ink, 0.56, 0.2);
  const innerW = lot.width - 0.56;
  const innerD = lot.depth - 0.56;
  near.add(pane, batch(lining, [
    [0, 1.82, -lot.depth + 0.32, innerW, 3.44, 0.12],
    [-lot.width * 0.5 + 0.32, 1.82, -lot.depth * 0.5, 0.12, 3.44, innerD],
    [lot.width * 0.5 - 0.32, 1.82, -lot.depth * 0.5, 0.12, 3.44, innerD],
  ]), batch(innerFloor, [
    [0, LATIGO_FRONTAGE.slabY + 0.02, -lot.depth * 0.5, innerW, 0.06, innerD],
  ]), batch(innerCeiling, [
    [0, 3.52, -lot.depth * 0.5, innerW, 0.08, innerD],
  ]), batch(innerWood, [
    [-2.02, 0.58, -1.32, 3.94, 1, 0.78], [-2.02, 1.09, -1.32, 4.08, 0.10, 0.89],
    [-3.29, 1.21, -3.42, 2.13, 0.10, 0.37], [-3.29, 1.84, -3.42, 2.13, 0.10, 0.37],
    [3.1, 0.76, -4.4, 1.15, 0.06, 0.9], [3.1, 0.38, -4.4, 0.14, 0.74, 0.14],
    [3.1, 0.76, -6.9, 1.15, 0.06, 0.9], [3.1, 0.38, -6.9, 0.14, 0.74, 0.14],
    [-2.4, 0.76, -6.2, 1.25, 0.06, 0.95], [-2.4, 0.38, -6.2, 0.14, 0.74, 0.14],
  ]), batch(innerTrim, [
    [-3.22, 1.35, -1.41, 0.73, 0.42, 0.41], [-3.21, 1.64, -1.46, 0.3, 0.21, 0.24],
    [-1.98, 1.79, 0.042, 0.075, 1.97, 0.16],
    [-6.11, 1.09, -0.025, 0.53, 1.22, 0.092],
  ]), batch(lamp, [
    [-2.9, 3.35, -1.5, 0.52, 0.08, 0.29], [-1.04, 3.35, -1.5, 0.52, 0.08, 0.29],
    [3.0, 3.35, -4.8, 0.58, 0.08, 0.34], [-2.2, 3.35, -5.8, 0.58, 0.08, 0.34],
    [-3.4, 1.33, -3.35, 1.2, 0.19, 0.23], [-3.38, 2.01, -3.35, 1.28, 0.26, 0.23],
  ]), sceneryModels([
    { model: 'register', x: -0.83, y: 1.14, z: -1.33, yaw: Math.PI, width: 0.5 },
  ]));
  far.add(batch(finish(0x625e4c, 0.43), [[-1.98, 1.76, -0.049, 4.85, 1.94, 0.09]]));
  return [pane];
}

function repair(lot: OpeningLot, group: THREE.Group, near: THREE.Group): void {
  const cladding = townMasonry(3.45);
  cladding.color.setHex(F.plaster);
  const trim = finish(F.ink), window = interiorGlass(0x73878c, 0.34), plinth = finish(F.deck);
  const slab = LATIGO_FRONTAGE.slabY;
  const wT = LATIGO_FRONTAGE.lots.repair.walls;
  const h = lot.wallHeight;
  const bayLo = 2.16 - 3.06;
  const bayHi = 2.16 + 3.06;
  const sideLo = -4.43 - 0.6;
  const sideHi = -4.43 + 0.6;
  const frontPieces: Piece[] = [
    [(-lot.width * 0.5 + sideLo) * 0.5, slab + h * 0.5, -wT * 0.5, sideLo + lot.width * 0.5, h, wT],
    [-4.43, slab + (2.34 + h) * 0.5, -wT * 0.5, 1.2, h - 2.34, wT],
    [(sideHi + bayLo) * 0.5, slab + h * 0.5, -wT * 0.5, bayLo - sideHi, h, wT],
    [2.16, slab + (2.84 + h) * 0.5, -wT * 0.5, 6.12, h - 2.84, wT],
    [(bayHi + lot.width * 0.5) * 0.5, slab + h * 0.5, -wT * 0.5, lot.width * 0.5 - bayHi, h, wT],
  ];
  group.add(batch(cladding, [...shell(lot), ...frontPieces], true),
    top(lot, 'shed-roof', new THREE.MeshStandardMaterial({ ...surfaceMaps('guardrail', 2), color: F.roof, roughness: 0.84 })),
    batch(plinth, [
      [(-lot.width * 0.5 + sideLo) * 0.5, 0.25, 0.05, sideLo + lot.width * 0.5, 0.35, 0.19],
      [(sideHi + bayLo) * 0.5, 0.25, 0.05, bayLo - sideHi, 0.35, 0.19],
      [(bayHi + lot.width * 0.5) * 0.5, 0.25, 0.05, lot.width * 0.5 - bayHi, 0.35, 0.19],
    ]),
    batch(window, [[-1.73, 2.06, 0.02, 1.53, 1.47, 0.05], [-5.76, 1.95, 0.02, 0.88, 1.16, 0.05]]));
  const innerFloor = interiorSurface(0x767a78, 0.82);
  const innerWall = interiorSurface(0xb8beb6, 0.88);
  const liftMat = interiorSurface(0xb2362c, 0.45, 0.4);
  const benchMat = interiorSurface(0x4b5357, 0.52, 0.45);
  const lamp = interiorLamp(0xf3f9ff, 0.9);
  near.add(
    batch(innerFloor, [[0, slab + 0.02, -lot.depth * 0.5, lot.width - wT * 2, 0.06, lot.depth - wT * 2]]),
    batch(innerWall, [[0, slab + h - 0.16, -lot.depth * 0.5, lot.width - wT * 2, 0.08, lot.depth - wT * 2]]),
    batch(liftMat, [[0.8, 1.55, -5.0, 0.3, 3.0, 0.3], [3.5, 1.55, -5.0, 0.3, 3.0, 0.3]]),
    batch(benchMat, [[-3.7, 0.5, -lot.depth + 0.75, 4.2, 0.95, 0.86]]),
    batch(lamp, [[2.1, slab + h - 0.28, -4.6, 1.8, 0.08, 0.3], [-3.2, slab + h - 0.28, -4.6, 1.6, 0.08, 0.3]]),
    batch(trim, [
      [-1.73, 2.06, 0.08, 0.12, 1.5, 0.08], [-1.73, 2.07, 0.08, 1.53, 0.14, 0.08],
      [5.81, 1.08, 0.24, 0.71, 0.46, 0.35],
      [-6.3, 0.27, 1.6, 0.87, 0.39, 0.38],
    ]));
  const plate = sign('LATIGO REPAIR', 'TIRES  /  ALIGNMENT', '#334a4c', '#e0d2b1', 5.91, 0.88);
  plate.position.set(1.64, 3.44, 0.04);
  group.add(plate);
}

function cottage(lot: OpeningLot, group: THREE.Group, near: THREE.Group): void {
  const stucco = townMasonry(3.45, 'stucco');
  stucco.color.setHex(F.cream);
  const wood = finish(F.bark), trim = finish(F.white), window = interiorGlass(0x7c9899, 0.28);
  const slab = LATIGO_FRONTAGE.slabY;
  const wT = LATIGO_FRONTAGE.lots.cottage.walls;
  const h = lot.wallHeight;
  const dLo = 2.27 - 0.62;
  const dHi = 2.27 + 0.62;
  const frontPieces: Piece[] = [
    [(-lot.width * 0.5 + dLo) * 0.5, slab + h * 0.5, -wT * 0.5, dLo + lot.width * 0.5, h, wT],
    [2.27, slab + (2.22 + h) * 0.5, -wT * 0.5, 1.24, h - 2.22, wT],
    [(dHi + lot.width * 0.5) * 0.5, slab + h * 0.5, -wT * 0.5, lot.width * 0.5 - dHi, h, wT],
  ];
  group.add(batch(stucco, [...shell(lot), ...frontPieces], true),
    top(lot, 'hip-roof', new THREE.MeshStandardMaterial({ ...surfaceMaps('tiles', 4, 2), color: F.red, roughness: 0.94 })),
    batch(wood, [[2.29, 2.55, 0.79, 4.67, 0.22, 1.58], [4.49, 1.3, 1.48, 0.17, 2.46, 0.18]], true),
    batch(trim, [[-2.15, 1.54, 0.037, 2.57, 1.55, 0.12], [-4.82, 1.48, 0.044, 1.15, 1.26, 0.14]]),
    batch(window, [[-2.15, 1.54, 0.04, 2.38, 1.34, 0.04], [-4.82, 1.48, 0.04, 0.96, 1.07, 0.04]]));
  const innerFloor = interiorSurface(0x9e8365, 0.74);
  const innerWall = interiorSurface(0xd6cbb8, 0.88);
  const sofaMat = interiorSurface(0x6c7c72, 0.9);
  const lamp = interiorLamp(F.warm, 0.92);
  near.add(
    batch(innerFloor, [[0, slab + 0.02, -lot.depth * 0.5, lot.width - wT * 2, 0.06, lot.depth - wT * 2]]),
    batch(innerWall, [
      [0, slab + h - 0.14, -lot.depth * 0.5, lot.width - wT * 2, 0.08, lot.depth - wT * 2],
      [-0.25, slab + h * 0.5, -4.8, 0.18, h - 0.2, 4.4],
    ]),
    batch(sofaMat, [[-3.4, 0.45, -5.3, 2.4, 0.85, 0.96], [3.2, 0.42, -5.6, 2.0, 0.55, 1.5]]),
    batch(lamp, [[-2.4, slab + h - 0.24, -3.5, 0.8, 0.08, 0.28], [2.4, slab + h - 0.24, -3.5, 0.8, 0.08, 0.28]]),
    batch(trim, [[-2.15, 1.54, 0.12, 0.11, 1.35, 0.07], [-4.98, 0.52, 1.88, 0.14, 0.9, 0.15]]),
    batch(finish(F.olive), [[-4.98, 1.0, 1.87, 0.47, 0.34, 0.5], [4.53, 0.31, 1.92, 0.45, 0.49, 0.52]]));
}

function accessPath(
  world: World, lot: OpeningLot, material: THREE.Material,
  { apron, entry, accessWidth, startY = LATIGO_FRONTAGE.slabY }:
    { readonly apron: number; readonly entry: number; readonly accessWidth: number; readonly startY?: number } = LATIGO_FRONTAGE.lots[lot.use],
): THREE.Mesh | null {
  const { roadReach, shoulder, vergeY, mouthFlare } = FRONTAGE.access;
  const start = openingFrontPoint(lot, entry, apron);
  const hit = nearestRoad(world.index, start.x, start.z, roadReach);
  if (!hit) return null;
  const { road, index, lateral } = hit;
  const sample = roadSample(road, index);
  const along = Math.sign(sample.tz);
  const offset = Math.sign(lateral) * (road.halfWidth + shoulder);
  const corners = [-1, 1].flatMap((side) => {
    const edge = roadPointAt(road, sample.s + side * (accessWidth / 2 + mouthFlare));
    const threshold = openingFrontPoint(lot, entry - side * along * accessWidth / 2, apron);
    return [threshold.x, startY, threshold.z,
      edge.x + offset * edge.nx, vergeY, edge.z + offset * edge.nz];
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 0, 1, 1], 2));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material.clone());
  mesh.name = 'Latigo access path';
  onGround(mesh, 'lot');
  mesh.receiveShadow = true;
  return mesh;
}

export function buildLatigoFrontage(world: World) {
  const group = new THREE.Group();
  const overlays: THREE.Object3D[] = [];
  const lots = world.blocks.flatMap(({ openingLot }) => openingLot ? [openingLot] : []);
  const paved = new THREE.MeshStandardMaterial({ ...surfaceMaps('sidewalk', 3, 1), color: F.deck, roughness: 0.91, side: THREE.DoubleSide });
  const gravel = new THREE.MeshStandardMaterial({ ...surfaceMaps('gravel', 2, 2), color: F.parking, roughness: 0.98, side: THREE.DoubleSide });
  const parking = latigoParking(world);
  group.add(parking.group);
  const entries = lots.map((lot) => {
    const building = new THREE.Group(), near = new THREE.Group(), far = new THREE.Group();
    const edge = LATIGO_FRONTAGE.lots[lot.use];
    const front = openingFrontPoint(lot, 0, 0);
    building.name = `Latigo ${lot.use}`;
    building.position.set(front.x, 0, front.z);
    building.rotation.y = LATIGO_FRONTAGE.yaw;
    building.add(near, far);
    if (lot.use === 'coffee') {
      building.updateMatrix();
      overlays.push(...coffee(lot, building, near, far, paved, gravel));
    }
    else {
      building.add(onGround(batch(paved, [[0, LATIGO_FRONTAGE.slabY / 2, edge.apron / 2 - 0.04, lot.width, LATIGO_FRONTAGE.slabY, edge.apron + 0.08]]), 'pavement'));
      if (lot.use === 'repair') repair(lot, building, near);
      else cottage(lot, building, near);
    }
    const path = accessPath(world, lot, paved);
    const parkingMouth = lot.use === 'coffee' ? accessPath(world, lot, gravel, COFFEE_PARKING.access) : null;
    group.add(building);
    if (path) group.add(path);
    if (parkingMouth) group.add(parkingMouth);
    return { lot, building, near, far, path, parkingMouth };
  });
  const customers = entries.flatMap(({ lot }) => LATIGO_VISITORS.filter(({ use }) => use === lot.use).map((visitor) => ({ lot, visitor })));
  const pose: CoastalPose = { x: 0, y: LATIGO_FRONTAGE.slabY, z: 0, yaw: 0, stride: 0, walking: false, waiting: false };
  return {
    group, overlays, maxVisitors: customers.length,
    update(x: number, z: number, detail: number) {
      parking.update();
      for (const { lot, building, near, far, path, parkingMouth } of entries) {
        const distance = Math.hypot(lot.x - x, lot.z - z);
        building.visible = distance < FRONTAGE.reach;
        if (path) path.visible = building.visible;
        if (parkingMouth) parkingMouth.visible = building.visible;
        near.visible = distance < Math.min(FRONTAGE.roomReach, detail * FRONTAGE.roomShare);
        far.visible = !near.visible;
      }
    },
    visit(x: number, z: number, seconds: number, detail: number, offer: CoastalVisitor, offset: number) {
      const reach = detail >= 70 ? FRONTAGE.nearVisitorReach : FRONTAGE.lowVisitorReach;
      for (const [key, { lot, visitor }] of customers.entries()) {
        if ((lot.x - x) ** 2 + (lot.z - z) ** 2 > reach ** 2) continue;
        const [u, depth] = visitor.from, [toU, toDepth] = visitor.to;
        const stride = Math.hypot(toU - u, toDepth - depth);
        const walk = stride / visitor.pace;
        const turn = Math.min(NPC_MOTION.defaultTurnSeconds, visitor.dwell * 0.45);
        const wait = Math.max(0.2, visitor.dwell - turn);
        const leg = walk + wait + turn;
        const time = (seconds + visitor.phase) % (2 * leg);
        const returning = time >= leg;
        const phase = time % leg;
        const baseYaw = Math.atan2(toDepth - depth, u - toU) + (returning ? Math.PI : 0);
        const fraction = Math.min(phase / walk, 1);
        const t = returning ? 1 - fraction : fraction;
        const point = openingFrontPoint(lot, lerp(u, toU, t), lerp(depth, toDepth, t));
        pose.x = point.x;
        pose.z = point.z;
        if (phase < walk) {
          pose.yaw = baseYaw;
          pose.turnRate = 0;
          pose.speed = visitor.pace;
          pose.stride = fraction * stride;
          pose.walking = true;
          pose.waiting = false;
        } else if (phase < walk + wait) {
          pose.yaw = baseYaw;
          pose.turnRate = 0;
          pose.speed = 0;
          pose.stride = stride;
          pose.walking = false;
          pose.waiting = true;
        } else {
          const sample = smoothTurnPose(baseYaw, Math.PI, phase - walk - wait, turn);
          pose.yaw = sample.yaw;
          pose.turnRate = sample.turnRate;
          pose.speed = 0;
          pose.stride = stride + sample.pivotStride;
          pose.walking = sample.pivoting;
          pose.waiting = !sample.pivoting;
        }
        offer(pose, visitor.seed, 'street', key + offset);
      }
    },
  };
}
