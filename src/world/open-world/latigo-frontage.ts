import { onGround } from '../ground-layers.ts';
import * as THREE from 'three';
import { buildingSunSource } from '../../render/building-sun.ts';
import { LATIGO_FRONTAGE, LATIGO_VISITORS, openingFrontPoint, type OpeningLot } from '../../../sim/world/latigo-opening.ts';
import { lerp } from '../../../sim/math.ts';
import { nearestRoad, roadPointAt, roadSample } from '../../../sim/world/roads.ts';
import type { World } from '../../../sim/world/world.ts';
import { boxes, type BoxPlacement } from '../coast/ribbon.ts';
import { sceneryModels } from '../scenery-models.ts';
import { LOOSE_PROPS, looseTilt } from '../../../sim/world/loose-props.ts';
import type { CoffeeFurniture } from '../../../sim/world/street-furniture.ts';
import { looseDelta } from './loose-prop-pose.ts';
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

interface CoffeeMover { readonly item: CoffeeFurniture; readonly mesh: THREE.InstancedMesh; readonly from: number; readonly building: THREE.Group; pose: string }

function furnitureBatch(material: THREE.Material, items: readonly CoffeeFurniture[], building: THREE.Group, movers: CoffeeMover[]): THREE.InstancedMesh {
  const mesh = batch(material, items.flatMap(({ pieces }) => pieces), true);
  if (mesh.boundingSphere) mesh.boundingSphere.radius += LOOSE_PROPS.reach;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  let from = 0;
  for (const item of items) {
    movers.push({ item, mesh, from, building, pose: '' });
    from += item.pieces.length;
  }
  return mesh;
}

function coffee(lot: OpeningLot, group: THREE.Group, near: THREE.Group, far: THREE.Group, paving: THREE.MeshStandardMaterial, gravel: THREE.MeshStandardMaterial, furniture: readonly CoffeeFurniture[], movers: CoffeeMover[]): readonly THREE.Object3D[] {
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
  const { x, y, z, yaw, length } = COFFEE_PARKING.car;
  group.add(awning, patio, batch(gravel, [COFFEE_PARKING.pad]), batch(paving, COFFEE_PARKING.stops),
    sceneryModels([{ model: 'parked-sedan', x, y, z, yaw, width: length }], true));
  near.add(furnitureBatch(wood, furniture.filter(({ prop }) => prop.model === 'cafe-table'), group, movers), furnitureBatch(finish(F.patioChair), furniture.filter(({ prop }) => prop.model === 'cafe-chair'), group, movers));
  const plate = sign('LATIGO COFFEE', 'COFFEE  /  PIE  /  TO GO', '#e2cfa4', '#344337', 5.6, 0.66);
  plate.position.set(-0.62, 3.43, 0.165);
  const returnSign = sign('LATIGO COFFEE', 'ESPRESSO  /  BAKERY', '#657059', '#f5e3bc', 5.15, 1.13);
  returnSign.position.set(lot.width / 2 + 0.025, 2.49, -2.85);
  returnSign.rotation.y = Math.PI / 2;
  group.add(plate, returnSign);
  group.add(batch(trim, COFFEE_LIGHT_LAYOUT.frame, true), batch(wood, [[3.75, 1.82, -0.6, 1.26, 1.32, 0.08]]));
  const glass = new THREE.MeshStandardMaterial({
    color: F.glass, roughness: 0.28, metalness: 0.1, transparent: true, opacity: 0.20,
    depthWrite: false, forceSinglePass: true, side: THREE.DoubleSide,
  });
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(4.84, 1.94), glass);
  pane.position.set(-1.98, 1.77, 0.025);
  const lamp = new THREE.MeshStandardMaterial({ color: F.warm, emissive: F.warm, emissiveIntensity: 0.64, roughness: 0.6 });
  const lining = new THREE.MeshStandardMaterial({ color: F.lining, emissive: 0x563a27, emissiveIntensity: 0.47, roughness: 0.9 });
  near.add(pane, batch(lining, [
    [-1.98, 1.55, -3.65, 4.96, 2.91, 0.13], [-1.98, 0.06, -1.84, 4.96, 0.12, 3.64],
    [-4.4, 1.5, -1.82, 0.11, 2.84, 3.63], [0.47, 1.5, -1.82, 0.11, 2.84, 3.63],
  ]), batch(wood, [
    [-2.02, 0.58, -1.32, 3.94, 1, 0.78], [-2.02, 1.09, -1.32, 4.08, 0.10, 0.89],
    [-3.29, 1.21, -3.42, 2.13, 0.10, 0.37], [-3.29, 1.84, -3.42, 2.13, 0.10, 0.37],
  ]), batch(trim, [
    [-3.22, 1.35, -1.41, 0.73, 0.42, 0.41], [-3.21, 1.64, -1.46, 0.3, 0.21, 0.24],
    [-1.98, 1.79, 0.042, 0.075, 1.97, 0.16], [3.31, 1.16, -0.56, 0.073, 0.39, 0.14],
    [-6.11, 1.09, -0.025, 0.53, 1.22, 0.092],
  ]), batch(lamp, [
    [-2.9, 2.59, -0.93, 0.52, 0.065, 0.29], [-1.04, 2.59, -0.93, 0.52, 0.065, 0.29],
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
  const trim = finish(F.ink), window = finish(0x73878c, 0.46), plinth = finish(F.deck);
  group.add(batch(cladding, [...shell(lot), [0, 1.97, -0.145, lot.width, 3.78, 0.29]], true),
    top(lot, 'shed-roof', new THREE.MeshStandardMaterial({ ...surfaceMaps('guardrail', 2), color: F.roof, roughness: 0.84 })),
    batch(plinth, [[0, 0.25, 0.05, 13.96, 0.35, 0.19]]),
    batch(trim, [[2.16, 1.57, 0.091, 6.44, 2.88, 0.23], [-4.43, 1.26, 0.084, 1.23, 2.37, 0.22]]),
    batch(window, [[-1.73, 2.06, 0.11, 1.53, 1.47, 0.15], [-5.76, 1.95, 0.103, 0.88, 1.16, 0.13]]));
  const shingle = finish(0x607071, 0.68);
  near.add(batch(shingle, Array.from({ length: 11 }, (_, i): Piece => [2.16, 0.35 + 0.222 * i, 0.222, 6.12, 0.15, 0.06])),
    batch(trim, [
      [-1.73, 2.06, 0.214, 0.12, 1.5, 0.08], [-1.73, 2.07, 0.214, 1.53, 0.14, 0.08],
      [5.81, 1.08, 0.24, 0.71, 0.46, 0.35], [-4.1, 1.17, 0.227, 0.09, 0.36, 0.11],
      [-6.3, 0.27, 1.6, 0.87, 0.39, 0.38],
    ]));
  const plate = sign('LATIGO REPAIR', 'TIRES  /  ALIGNMENT', '#334a4c', '#e0d2b1', 5.91, 0.88);
  plate.position.set(1.64, 3.44, 0.04);
  group.add(plate);
}

function cottage(lot: OpeningLot, group: THREE.Group, near: THREE.Group): void {
  const stucco = townMasonry(3.45, 'stucco');
  stucco.color.setHex(F.cream);
  const wood = finish(F.bark), trim = finish(F.white), window = finish(0x4e6263, 0.33);
  const wallY = LATIGO_FRONTAGE.slabY + lot.wallHeight / 2;
  group.add(batch(stucco, [...shell(lot), [0, wallY, -0.11, lot.width, lot.wallHeight, 0.22]], true),
    top(lot, 'hip-roof', new THREE.MeshStandardMaterial({ ...surfaceMaps('tiles', 4, 2), color: F.red, roughness: 0.94 })),
    batch(wood, [[2.27, 1.19, 0.07, 1.24, 2.19, 0.15], [2.29, 2.55, 0.79, 4.67, 0.22, 1.58], [4.49, 1.3, 1.48, 0.17, 2.46, 0.18]], true),
    batch(trim, [[-2.15, 1.54, 0.037, 2.57, 1.55, 0.12], [-4.82, 1.48, 0.044, 1.15, 1.26, 0.14]]),
    batch(window, [[-2.15, 1.54, 0.108, 2.38, 1.34, 0.064], [-4.82, 1.48, 0.126, 0.96, 1.07, 0.06]]));
  near.add(batch(trim, [[-2.15, 1.54, 0.17, 0.11, 1.35, 0.07], [2.28, 1.23, 0.16, 0.88, 0.09, 0.084],
    [-4.98, 0.52, 1.88, 0.14, 0.9, 0.15]]),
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
  const movers: CoffeeMover[] = [];
  const moved = new THREE.Matrix4(), delta = new THREE.Matrix4(), toLot = new THREE.Matrix4(), piece = new THREE.Matrix4();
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
      const furniture = world.scenery.furniture.coffee.filter(({ prop }) => Math.hypot(prop.x - lot.x, prop.z - lot.z) < lot.width + lot.depth);
      overlays.push(...coffee(lot, building, near, far, paved, gravel, furniture, movers));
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
      for (const mover of movers) {
        const motion = world.looseMotions.get(mover.item.prop);
        if (!motion) continue;
        const pose = `${motion.x},${motion.z},${motion.yaw},${looseTilt(motion)}`;
        if (mover.pose === pose) continue;
        mover.pose = pose;
        looseDelta(mover.item.prop, motion, delta);
        toLot.copy(mover.building.matrix).invert().multiply(delta).multiply(mover.building.matrix);
        mover.item.pieces.forEach(([px, py, pz, width, height, depth], index) => {
          piece.makeScale(width, height, depth).setPosition(px, py, pz);
          mover.mesh.setMatrixAt(mover.from + index, moved.multiplyMatrices(toLot, piece));
        });
        mover.mesh.instanceMatrix.needsUpdate = true;
      }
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
        const leg = walk + visitor.dwell;
        const time = (seconds + visitor.phase) % (2 * leg);
        const returning = time >= leg;
        const phase = time % leg;
        const fraction = Math.min(phase / walk, 1);
        const t = returning ? 1 - fraction : fraction;
        const point = openingFrontPoint(lot, lerp(u, toU, t), lerp(depth, toDepth, t));
        pose.x = point.x;
        pose.z = point.z;
        pose.yaw = Math.atan2(toDepth - depth, u - toU) + (returning ? Math.PI : 0);
        pose.stride = fraction * stride;
        pose.walking = phase < walk;
        pose.waiting = !pose.walking;
        offer(pose, visitor.seed, 'street', key + offset);
      }
    },
  };
}
