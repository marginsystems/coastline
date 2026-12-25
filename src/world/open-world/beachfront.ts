import { ACCESS, CAFE_SIGN, type planBeachAccess } from '../../../sim/world/beach-access.ts';
import { coastalRosette } from './coastal-rosette.ts';
import { porchLayout, PORCH } from '../../../sim/world/porches.ts';
import { buildPierRails } from './pier-rails.ts';
import { propInstances } from './prop-instances.ts';
export { coveBeachAccess, publicBeachAccess, type BeachAccess } from '../../../sim/world/beach-access.ts';
import { onGround } from '../ground-layers.ts';
import * as THREE from 'three';
import { buildingSunSource } from '../../render/building-sun.ts';
import { duneScrubPosition } from '../../../sim/world/beach-profile.ts';
import { CAFE_PATIO } from '../../../sim/world/cafe-patio.ts';
import { beachHeightAt, sandStartAt, shoreAt, type World } from '../../../sim/world/world.ts';
import { BEACH_LOT, type BeachLotLayout } from '../../../sim/world/beach-lots.ts';
import { LOOSE_PROPS, type LooseProp } from '../../../sim/world/loose-props.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { between, seededRandom } from '../random.ts';
import type { BoxPlacement } from '../coast/ribbon.ts';
import { faceToWorld, planShopStreet } from '../../../sim/world/shopfronts.ts';
import { foldParasols, parasolGeometry } from './cafe-parasol.ts';
import { beachShrubGeometry, beachShrubMaterials } from './beach-shrubs.ts';
import { beachSignFace, beachTimber } from './beach-timber.ts';
import { matteGround } from '../ground-shine.ts';
import { surfaceMaps } from '../surfaces.ts';
import { rigidFixture } from './instance-views.ts';
import { sectors } from './visibility.ts';

const SECTOR = { wood: 320, agave: 240, shrub: 240 } as const;
const SEAT = { clearance: 0.012, samples: 6, boxHalfHeight: 0.5, pebbleHalfHeight: 0.4253 } as const;

const LOT = {
  ...BEACH_LOT,
  picketSpacing: 0.16, faceOffset: 0.056, picketDepth: 0.024, picketGap: 0.012, baseGap: 0.034, railFractions: [0.24, 0.7], railDepth: 0.092,
  driveway: [3.1, 4.05, 4.7],
  drivewayInset: 2.55,
  roadBuffer: -0.65,
  yardSink: -0.014,
  deckShare: 0.72,
  deckHeight: 0.14,
  plankEvery: 0.19,
  plankGap: 0.007,
  shrubSize: [1.35, 1.02, 1.35],
  gardenSize: [1.82, 1.17, 1.72],
  rearGardenOffsets: [2.9, 4.45],
  rearGardenSpread: 0.26,
  concrete: 0xb5aa98,
  cement: 0xaaa295,
  timber: [0x84715b, 0x9c8871, 0x6b5b50, 0xb6a58e],
  screens: [0x8a7964, 0xd2cabe, 0x7f8883],
  shrubs: [0xeef2dc, 0xe4f0dd, 0xf4edcf],
  bins: [0x404d43, 0x485358, 0x625e51],
  pathSlab: [1.31, 0.055, 0.79],
  pathGap: 0.87,
  entrySetback: 0.98,
  mulchDepth: 0.045,
  mulchWidth: 1.98,
  mulchTints: [0xcdb795, 0xd5c9aa, 0xbcb58a],
  frontBedShift: 1.36, spacing: 0.68, bladeHeight: 0.65, bladeWidth: 1.06,
  pavingJoint: 0.022, panelLength: 1.77, pavement: [0xbfb7ae, 0xc1b7a5, 0xc8bdae],
  plants: [0xfff6dd, 0xfffbff, 0xefddab], hardware: 0x282822, rim: 0x8b8a7f, stencil: 0xe5d5a2,
  frontBedLength: [3.9, 5.2],
  coastalTufts: [0.28, 0.73],
  coastalPebble: [0.21, 0.62],
  shoreDetailCount: 190,
  shoreDetailMargin: 9,
  shoreBuffer: 23,
  duneScatter: 7,
  duneMaxHeight: 1.3,
  scrubClusters: 16,
  scrubPerCluster: 6,
  scrubScatter: 4.2,
  scrubSize: [0.38, 1.18],
  towelReach: 1.02,
  campGap: 0.25,
  saltbush: [0xe9efdb, 0xf7eccb, 0xdfe7d6, 0xefe3c6],
} as const;

const CAFE = {
  ...CAFE_SIGN,
  mast: 0xab7743, brass: 0xb5ab8b, cap: [0.105, 0.066, 0.105], tube: 0.048,
  boardWidth: 0.127, joint: 0.011, bolt: [0.023, 0.008, 0.023],
  seatTints: [0x99633f, 0x996e4a, 0xa37550, 0x915b3c, 0xad7b52],
  signs: ['#394d48', '#554237'],
  shadeTints: [0xc3b092, 0x80948c, 0xaf7964],
  deckColours: [0x998472, 0x98816d, 0x8c7a6a, 0x907963, 0x938271],
  umbrellaSize: [1.38, 1, 1.38],
  forecourtHeight: 0.035,
  forecourtSetback: 2,
  forecourtTint: 0x80796e,
  darkIron: 0x263236,
} as const;

type TintedBox = BoxPlacement & { readonly tint: number; readonly prop?: LooseProp };
type Size = BoxPlacement['size'];
type BoxList = TintedBox[];
function item(list: BoxList, x: number, y: number, z: number, size: Size, tint: number, yaw = 0, prop?: LooseProp): void {
  list.push({ x, y, z, size, yaw, tint, prop });
}

function seated(list: readonly TintedBox[], height: (x: number, z: number) => number, dropBuried = false, halfHeight: number = SEAT.boxHalfHeight, clearance: number = SEAT.clearance): TintedBox[] {
  return list.flatMap((box) => {
    const [width, tall, depth] = box.size;
    const cos = Math.cos(box.yaw), sin = Math.sin(box.yaw);
    let ground = Infinity;
    for (let i = 0; i <= SEAT.samples; i++) {
      for (let j = 0; j <= SEAT.samples; j++) {
        const along = (i / SEAT.samples - 0.5) * width, across = (j / SEAT.samples - 0.5) * depth;
        ground = Math.min(ground, height(box.x + along * cos + across * sin, box.z - along * sin + across * cos));
      }
    }
    if (dropBuried && ground > box.y + tall / 2) return [];
    if (box.prop) return [box];
    const need = ground + clearance - (box.y - tall * halfHeight);
    return [{ ...box, y: box.y + need }];
  });
}

function batch(name: string, placements: readonly TintedBox[], material: THREE.Material, geometry: THREE.BufferGeometry = new THREE.BoxGeometry()): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
  mesh.name = name;
  const tint = new THREE.Color(), transform = new THREE.Object3D();
  placements.forEach((p, i) => {
    transform.position.set(p.x, p.y, p.z);
    transform.scale.set(...p.size);
    transform.rotation.y = p.yaw;
    transform.updateMatrix();
    mesh.setMatrixAt(i, transform.matrix);
    mesh.setColorAt(i, tint.setHex(p.tint));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.receiveShadow = true;
  return rigidFixture(mesh);
}

function shrubBatches(plants: readonly TintedBox[], moving: ReturnType<typeof propInstances>): THREE.InstancedMesh[] {
  const { leaf, shadow } = beachShrubMaterials();
  const geometry = beachShrubGeometry();
  return sectors(plants, SECTOR.shrub).map((cell) => {
    const mesh = batch('Beachfront shrubs', cell, leaf, geometry);
    mesh.layers.set(UNREFLECTED_LAYER);
    mesh.castShadow = true;
    mesh.customDepthMaterial = shadow;
    bindPieces(moving, cell, mesh);
    if (cell.some((piece) => piece.prop !== undefined) && mesh.boundingSphere) mesh.boundingSphere.radius += LOOSE_PROPS.reach;
    return mesh;
  });
}

function signFrame(list: BoxList, prop: LooseProp, color: number) {
  for (const part of prop.parts ?? []) {
    item(list, prop.x + part.x, prop.y + prop.height / 2 + part.y, prop.z + part.z, part.size, color, 0, prop);
  }
}

function buildAccessWays(moving: ReturnType<typeof propInstances>, group: THREE.Group, access: ReturnType<typeof planBeachAccess>, pavers: BoxList, hardware: BoxList, plants: BoxList, height: (x: number, z: number) => number): void {
  if (access.length === 0) return;
  const face = beachSignFace('PUBLIC BEACH', 'SHORELINE ACCESS', '#135464', true);
  const panel = new THREE.PlaneGeometry(ACCESS.signWidth, ACCESS.signHeight);
  const gravel: BoxList = [];
  for (const route of access) {
    const { x, from, to, width } = route;
    const length = to - from;
    const slabs = Math.ceil(length / ACCESS.slabLength);
    const bay = length / slabs;
    for (let i = 0; i < slabs; i++) {
      item(gravel, x, ACCESS.gravelHeight / 2, from + (i + 0.5) * bay,
        [width + ACCESS.gravelExtra, ACCESS.gravelHeight, bay], ACCESS.sandTint);
      item(pavers, x, ACCESS.slabHeight / 2, from + (i + 0.5) * bay,
        [width, ACCESS.slabHeight, bay - ACCESS.joint], ACCESS.slabTint);
    }
    for (const [index, fraction] of ACCESS.grassesAt.entries()) {
      const side = index % 2 === 0 ? 1 : -1;
      item(plants, x + side * (width / 2 + ACCESS.grassAside), ACCESS.grassSize[1] / 2, from + length * fraction,
        ACCESS.grassSize, LOT.shrubs[index] ?? LOT.shrubs[0], fraction * Math.PI);
    }
    const { sign: prop } = route;
    const { x: sx, y: sy, z: sz } = prop;
    signFrame(hardware, prop, ACCESS.panelColour);
    const sign = new THREE.Mesh(panel, face);
    sign.position.set(sx, sy + ACCESS.signCentre, sz - prop.halfLength - ACCESS.signFaceProud);
    sign.rotation.y = Math.PI;
    mountSign(group, moving, prop, sign);
  }
  group.add(onGround(batch('Beach access gravel verges', seated(gravel, height, true), new THREE.MeshStandardMaterial({ ...surfaceMaps('gravel', 2, 7), roughness: 0.94 })), 'lot'));
}

interface LotBin { readonly prop: LooseProp; readonly pieces: BoxList }

function mountSign(group: THREE.Group, moving: ReturnType<typeof propInstances>, prop: LooseProp, sign: THREE.Mesh) {
  sign.updateMatrix();
  const rest = sign.matrix.clone();
  sign.matrixAutoUpdate = false;
  moving.link(prop, (delta) => {
    sign.matrix.multiplyMatrices(delta, rest);
    sign.updateMatrixWorld(true);
  });
  group.add(sign);
}

function bindPieces(moving: ReturnType<typeof propInstances>, placements: readonly TintedBox[], mesh: THREE.InstancedMesh) {
  placements.forEach(({ prop }, i) => {
    if (prop) moving.bind(prop, mesh, i);
  });
  return mesh;
}

function fence(pieces: BoxList, prop: LooseProp, tint: number, end: boolean) {
  const { x, y, z, height, halfLength } = prop;
  const post = LOT.postSize, length = halfLength * 2;
  const start = z - halfLength + post / 2;
  item(pieces, x, y + height / 2, start, [post, height, post], tint, 0, prop);
  if (end) item(pieces, x, y + height / 2, z + halfLength - post / 2, [post, height, post], tint, 0, prop);
  const run = length - post * (end ? 2 : 1), centre = z + (end ? 0 : post / 2);
  for (const h of LOT.railFractions) item(pieces, x, y + h * height, centre, [LOT.fenceThickness, LOT.railDepth, run], tint, 0, prop);
  const count = Math.round(run / LOT.picketSpacing);
  for (let i = 0; i < count; i++) {
    const at = start + post / 2 + run * (i + 0.5) / count;
    const top = height * (0.88 + 0.018 * Math.sin(i * 17.4 + z));
    item(pieces, x + LOT.faceOffset, y + top / 2 + LOT.baseGap, at, [LOT.picketDepth, top, run / count - LOT.picketGap], tint, 0, prop);
  }
}

function furnishLot(world: World, lot: BeachLotLayout, index: number, pavers: BoxList, timber: BoxList, bins: LotBin[], plants: BoxList, yard: BoxList, agaves: BoxList, sandHeight: (x: number, z: number) => number): void {
  const { block, style, side, panels, planter, bin } = lot;
  const drivewayWidth = LOT.driveway[style] ?? LOT.driveway[0];
  const deckDepth = LOT.rearDepth[style] ?? LOT.rearDepth[0];
  const paint = LOT.screens[style] ?? LOT.screens[0];
  const x = (block.minX + block.maxX) / 2, span = block.maxX - block.minX;
  const laneX = side > 0 ? block.maxX - LOT.drivewayInset : block.minX + LOT.drivewayInset;
  const driveFrom = Math.max(sandStartAt(world, laneX - drivewayWidth / 2), sandStartAt(world, laneX + drivewayWidth / 2)) + LOT.roadBuffer;
  const home = world.homes.get(block);
  const porch = home && porchLayout(home, world.facades.get(block)?.form ?? 0);
  const entryX = home ? home.x + home.entry.x * Math.cos(home.yaw) + home.depth / 2 * Math.sin(home.yaw) : x;
  const approach = block.minZ - (porch?.depth ?? LOT.entrySetback) - PORCH.tread - LOT.pavingJoint;
  const crosses = porch && Math.abs(laneX - entryX) < (drivewayWidth + porch.width) / 2;
  const driveTo = crosses ? approach : block.minZ;
  const count = Math.ceil((driveTo - driveFrom) / LOT.panelLength);
  for (let i = 0; i < count; i++) {
    const length = (driveTo - driveFrom) / count;
    if (length > LOT.pavingJoint) item(pavers, laneX, 0.043, driveTo - length * (i + 0.5),
      [drivewayWidth, 0.086, length - LOT.pavingJoint], LOT.pavement[(i + style) % LOT.pavement.length] ?? LOT.concrete);
  }
  const shared = (drivewayWidth + LOT.pathSlab[0]) / 2 - Math.abs(entryX - laneX);
  if (home && shared < LOT.pathSlab[0]) {
    const width = LOT.pathSlab[0] - Math.max(0, shared + LOT.pavingJoint);
    for (let z = approach - LOT.pathSlab[2] / 2; z > driveFrom && width > LOT.pavingJoint; z -= LOT.pathGap) {
      item(pavers, entryX - side * (LOT.pathSlab[0] - width) / 2, LOT.pathSlab[1] / 2, z, [width, LOT.pathSlab[1], LOT.pathSlab[2]], LOT.concrete);
    }
  }
  const bedX = x - Math.sign(entryX - x) * LOT.frontBedShift;
  const bedLength = Math.min(block.minZ - LOT.entrySetback - driveFrom, LOT.frontBedLength[style % LOT.frontBedLength.length] ?? LOT.frontBedLength[0]);
  const bedZ = block.minZ - bedLength / 2 - LOT.entrySetback;
  const random = seededRandom(index + world.map.seed);
  if (bedLength > LOT.spacing) {
    const surface: BoxList = [];
    item(surface, bedX, LOT.mulchDepth / 2, bedZ, [LOT.mulchWidth, LOT.mulchDepth, bedLength], LOT.mulchTints[style] ?? LOT.mulchTints[0]);
    const [bed] = seated(surface, sandHeight, false, SEAT.boxHalfHeight, LOT.yardSink);
    if (!bed) throw new Error('Missing planting bed');
    yard.push(bed);
    const root = bed.y + LOT.mulchDepth / 2 + LOT.yardSink;
    const rows = Math.floor(bedLength / LOT.spacing);
    for (let i = 0; i < rows; i++) {
      const size = 0.62 + random() * 0.68;
      const px = bedX + (i % 2 ? 1 : -1) * (0.23 + random() * 0.26);
      const pz = bedZ + bedLength * ((i + 0.5) / rows - 0.5);
      const w = size * LOT.bladeWidth;
      item(agaves, px, root, pz, [w, size * LOT.bladeHeight, w], LOT.plants[(i + index) % LOT.plants.length] ?? LOT.plants[0], random() * Math.PI);
      if (i % 3 !== style) {
        const h = (0.39 + random() * 0.31) * size;
        item(plants, 2 * bedX - px, root + h * 0.48, pz, [h * 1.47, h, h * 1.24], LOT.shrubs[i % LOT.shrubs.length] ?? LOT.shrubs[0], random() * Math.PI);
      }
    }
  }
  const planks = Math.round(deckDepth / LOT.plankEvery), plankWidth = deckDepth / planks;
  for (let p = 0; p < planks; p++) {
    const tint = LOT.timber[(index + p) % LOT.timber.length] ?? LOT.timber[0];
    item(timber, x, LOT.deckHeight / 2, block.maxZ + (p + 0.5) * plankWidth, [span * LOT.deckShare, LOT.deckHeight, plankWidth - LOT.plankGap], tint);
  }
  panels.forEach((prop, i) => fence(timber, prop, paint, i === panels.length - 1));
  const plantX = planter.x, plantZ = planter.z;
  item(pavers, plantX, planter.y + LOT.planterSize[1] / 2, plantZ, LOT.planterSize, LOT.cement, 0, planter);
  item(plants, plantX, planter.y + LOT.planterSize[1] + LOT.shrubSize[1] / 2, plantZ, LOT.shrubSize, LOT.shrubs[style] ?? LOT.shrubs[0], block.tone * Math.PI, planter);
  for (const [i, offset] of LOT.rearGardenOffsets.entries()) {
    const gardenX = x + (i === 0 ? side : -side) * span * LOT.rearGardenSpread;
    const size = i === style ? LOT.shrubSize : LOT.gardenSize;
    item(plants, gardenX, size[1] / 2, plantZ + offset * (1 + block.tone * 0.35), size,
      LOT.shrubs[(style + i) % LOT.shrubs.length] ?? LOT.shrubs[0], block.tone * Math.PI + i);
  }
  if (bin) {
    const pieces: BoxList = [];
    item(pieces, bin.x, LOT.binSize[1] / 2, bin.z, LOT.binSize, LOT.bins[style] ?? LOT.bins[0]);
    item(pieces, bin.x, LOT.binSize[1] + LOT.binLid[1] / 2, bin.z, LOT.binLid, LOT.bins[0]);
    for (const side of [-1, 1]) {
      item(pieces, bin.x + side * 0.273, 0.129, bin.z + 0.272, [0.11, 0.21, 0.133], LOT.hardware);
      item(pieces, bin.x + side * 0.269, 0.522, bin.z - 0.335, [0.029, 0.872, 0.034], LOT.bins[0]);
      item(pieces, bin.x + side * 0.234, 1.042, bin.z - 0.365, [0.141, 0.083, 0.029], LOT.hardware);
    }
    item(pieces, bin.x, 0.931, bin.z - 0.343, [0.66, 0.057, 0.044], LOT.hardware);
    item(pieces, bin.x, 0.73, bin.z - 0.339, [0.255, 0.182, 0.012], LOT.stencil);
    for (let line = 0; line < 3; line++) item(pieces, bin.x, 0.773 - line * 0.042, bin.z - 0.347, [0.183 - line * 0.022, 0.016, 0.006], LOT.rim);
    bins.push({ prop: bin, pieces });
  }
}

function furnishCafes(world: World, moving: ReturnType<typeof propInstances>, group: THREE.Group, timber: BoxList, hardware: BoxList, plants: BoxList): void {
  const patios = world.scenery.cafePatios;
  if (patios.length === 0) return;
  const parasols: BoxList = [], forecourts: BoxList = [];
  const signGeometry = new THREE.PlaneGeometry(CAFE.signSize[0], CAFE.signSize[1]);
  for (const { cafe, index, deck, parts, umbrellas } of patios) {
    const { umbrellaHeight } = CAFE_PATIO;
    const { darkIron } = CAFE;
    const x = (cafe.minX + cafe.maxX) / 2, width = cafe.maxX - cafe.minX;
    const deckRun = deck.maxZ - deck.minZ;
    const deckY = (deck.minY + deck.maxY) / 2;
    const deckHeight = deck.maxY - deck.minY;
    const plankCount = Math.ceil(deckRun / LOT.plankEvery), plank = deckRun / plankCount;
    for (let p = 0; p < plankCount; p++) {
      const tint = CAFE.deckColours[(p + index) % CAFE.deckColours.length] ?? CAFE.deckColours[0];
      item(timber, x, deckY, deck.minZ + (p + 0.5) * plank, [deck.maxX - deck.minX, deckHeight, plank - LOT.plankGap], tint);
    }
    const wood = CAFE.deckColours[index % CAFE.deckColours.length] ?? CAFE.deckColours[0];
    for (const part of parts) {
      const { x: px, y, z, size: [w, h, d], prop } = part;
      if (part.material === 'iron' && d === CAFE_PATIO.umbrellaMast) {
        item(hardware, px, y, z, part.size, CAFE.mast, 0, prop);
        item(hardware, px, y + h / 2, z, CAFE.cap, CAFE.brass, 0, prop);
      } else if (part.material === 'iron') {
        for (const side of [-1, 1]) {
          item(hardware, px, y + side * (h - CAFE.tube) / 2, z, [w, CAFE.tube, d], darkIron, 0, prop);
          item(hardware, px, y, z + side * (d - CAFE.tube) / 2, [w, h - 2 * CAFE.tube, CAFE.tube], darkIron, 0, prop);
        }
      } else if (part.material === 'wood') {
        const boards = Math.round(d / CAFE.boardWidth);
        for (let i = 0; i < boards; i++) {
          const at = z + d * ((i + 0.5) / boards - 0.5);
          const color = CAFE.seatTints[(i + index + Math.abs(Math.floor(px))) % CAFE.seatTints.length] ?? wood;
          item(timber, px, y, at, [w, h, d / boards - CAFE.joint], color, 0, prop);
          for (const offset of CAFE_PATIO.legs) item(hardware, px + offset, y + h / 2, at, CAFE.bolt, CAFE.brass, 0, prop);
        }
      } else {
        for (let i = 0; i < 3; i++) item(timber, px, y + (i - 1) * h / 3, z, [w, h / 3 - CAFE.joint, d], wood, 0, prop);
        for (const side of [-1, 1]) item(hardware, px + side * (w - CAFE.tube) / 2, y, z, [CAFE.tube, h, d + CAFE.joint], darkIron, 0, prop);
      }
      if (part.material === 'planter') {
        item(plants, part.x, part.y + (part.size[1] + LOT.shrubSize[1]) / 2, part.z, LOT.shrubSize, LOT.shrubs[index] ?? LOT.shrubs[0], 0, part.prop);
      }
    }
    for (const canopy of umbrellas) {
      item(parasols, canopy.x, deck.maxY + umbrellaHeight, canopy.z, CAFE.umbrellaSize, CAFE.shadeTints[(index + canopy.column) % CAFE.shadeTints.length] ?? CAFE.shadeTints[0], 0, canopy.prop);
    }
    const from = Math.max(sandStartAt(world, cafe.minX), sandStartAt(world, cafe.maxX)) + CAFE.forecourtSetback;
    const run = cafe.minZ - from;
    if (run > 0) item(forecourts, x, CAFE.forecourtHeight / 2, from + run / 2, [width, CAFE.forecourtHeight, run], CAFE.forecourtTint);
    const prop = world.scenery.cafePanels[index];
    if (!prop) throw new Error('Missing beach cafe sign');
    const { x: sx, y: sy, z: sz } = prop;
    signFrame(hardware, prop, darkIron);
    const shops = planShopStreet(world).units.filter((unit) => unit.face.block === cafe && unit.face.z < cafe.minZ + 0.1);
    const street = shops.sort((a, b) => Math.abs(faceToWorld(a.face, a.u, 0).x - sx) - Math.abs(faceToWorld(b.face, b.u, 0).x - sx))[0];
    const sign = new THREE.Mesh(signGeometry, beachSignFace(street?.name ?? 'Malibu Pier', 'BEACHSIDE DINING', CAFE.signs[index] ?? CAFE.signs[0]));
    sign.position.set(sx, sy + CAFE.signHeight, sz - prop.halfLength - CAFE.signFaceProud);
    sign.rotation.y = Math.PI;
    mountSign(group, moving, prop, sign);
  }
  group.add(
    buildingSunSource(foldParasols(patios.flatMap((p) => p.umbrellas), moving,
      batch('Cafe outdoor parasols', parasols, new THREE.MeshStandardMaterial({ roughness: 0.94, vertexColors: true, side: THREE.DoubleSide }), parasolGeometry()))),
    onGround(batch('Cafe gravel forecourts', forecourts, new THREE.MeshStandardMaterial({ ...surfaceMaps('gravel', 4, 3), roughness: 0.95 })), 'lot'),
  );
}

export interface DuneScrub {
  readonly x: number;
  readonly z: number;
  readonly spread: number;
  readonly colour: number;
  readonly yaw: number;
}

export function planDuneScrub(world: World, random: () => number): DuneScrub[] {
  const { access, camps } = world.scenery, scrub: DuneScrub[] = [];
  const settled = [
    ...camps.items.map(({ x, z, prop }) => ({ x, z, reach: Math.hypot(prop.halfWidth, prop.halfLength) })),
    ...camps.towels.map(({ x, z }) => ({ x, z, reach: LOT.towelReach })),
  ];
  for (const [centre, reach] of world.map.shoreBays ?? []) {
    for (let i = 0; i < LOT.scrubClusters; i++) {
      const x = centre + (random() * 2 - 1) * reach * 0.91;
      const { z } = duneScrubPosition(x, shoreAt(world.map, x), sandStartAt(world, x), random());
      if (access.some((route) => Math.abs(x - route.x) < route.width / 2 + LOT.scrubScatter && z > route.from && z < route.to)) continue;
      if (world.blocks.some((block) => x + LOT.scrubScatter > block.minX && x - LOT.scrubScatter < block.maxX
        && z + LOT.scrubScatter > block.minZ && z - LOT.scrubScatter < block.maxZ)) continue;
      for (let j = 0; j < LOT.scrubPerCluster; j++) {
        const px = x + (random() - 0.5) * LOT.scrubScatter, pz = z + (random() - 0.5) * LOT.scrubScatter * 0.72;
        const spread = between(random, ...LOT.scrubSize), yaw = random() * Math.PI;
        if (settled.some((spot) => Math.hypot(spot.x - px, spot.z - pz) < spot.reach + spread + LOT.campGap)) continue;
        scrub.push({ x: px, z: pz, spread, colour: LOT.saltbush[(i + j) % LOT.saltbush.length] ?? LOT.saltbush[0], yaw });
      }
    }
  }
  return scrub;
}

export function buildBeachfront(world: World, sandHeight: (x: number, z: number) => number = (x, z) => beachHeightAt(world, x, z)): { group: THREE.Group; overlays: THREE.Object3D[]; update(): void } {
  const group = new THREE.Group();
  group.name = 'Malibu beachfront parcels';
  const pavers: BoxList = [], timber: BoxList = [], hardware: BoxList = [], plants: BoxList = [], yard: BoxList = [], stones: BoxList = [];
  const bins: LotBin[] = [], agaves: BoxList = [];
  world.scenery.beachLots.forEach((lot, index) => furnishLot(world, lot, index, pavers, timber, bins, plants, yard, agaves, sandHeight));
  const access = world.scenery.access;
  const moving = propInstances(world);
  buildAccessWays(moving, group, access, pavers, hardware, plants, sandHeight);
  const random = seededRandom(world.map.seed ^ 0x478b);
  for (let i = 0; i < LOT.shoreDetailCount; i++) {
    const x = between(random, world.map.bounds.minX, world.map.bounds.maxX);
    const edge = shoreAt(world.map, x);
    const z = edge - between(random, LOT.shoreDetailMargin, LOT.shoreBuffer);
    if (access.some((route) => Math.abs(x - route.x) < route.width / 2 && z > route.from && z < route.to)) continue;
    if (world.blocks.some((block) => x > block.minX && x < block.maxX && z > block.minZ && z < block.maxZ)) continue;
    const shade = LOT.mulchTints[i % LOT.mulchTints.length] ?? LOT.mulchTints[0];
    const size = between(random, ...LOT.coastalPebble);
    item(stones, x, size * 0.12, z, [size * 1.92, size * 0.62, size], shade, random() * Math.PI);

  }
  furnishCafes(world, moving, group, timber, hardware, plants);
  for (const { x, z, spread, colour, yaw } of planDuneScrub(world, random)) {
    item(plants, x, beachHeightAt(world, x, z) + spread * 0.24, z, [spread * 1.83, spread * 0.59, spread * 1.27], colour, yaw);
  }
  for (const dune of world.mounds) {
    if (dune.height > LOT.duneMaxHeight || dune.z < sandStartAt(world, dune.x)) continue;
    for (let i = 0; i < LOT.duneScatter; i++) {
      const theta = i / LOT.duneScatter * Math.PI * 2;
      const side = 0.82 + random() * 0.25;
      const x = dune.x + Math.cos(theta) * dune.rx * side;
      const z = dune.z + Math.sin(theta) * dune.rz * side;
      const tuft = between(random, ...LOT.coastalTufts);
      item(plants, x, tuft * 0.36, z, [tuft * 2.1, tuft, tuft * 1.22], LOT.shrubs[i % LOT.shrubs.length] ?? LOT.shrubs[0], theta);
    }
  }
  const slabs = seated(pavers, sandHeight, false, SEAT.boxHalfHeight, LOT.yardSink);
  const ground = batch('Beachfront pavers and planters', slabs, matteGround(new THREE.MeshStandardMaterial({ ...surfaceMaps('concrete'), roughness: 0.91 })));
  const cedar = beachTimber();
  const deckGeo = new THREE.BoxGeometry();
  const woodMeshes = sectors(timber, SECTOR.wood).map((cell) => {
    const mesh = batch('Weathered decks and privacy screens', cell, cedar, deckGeo);
    bindPieces(moving, cell, mesh);
    if (cell.some((piece) => piece.prop !== undefined) && mesh.boundingSphere) mesh.boundingSphere.radius += LOOSE_PROPS.reach;
    return mesh;
  });
  group.add(buildPierRails(world.scenery.pier, moving, cedar));
  const fittings = batch('Beachfront utility fittings', hardware, new THREE.MeshStandardMaterial({ roughness: 0.76 }));
  const shrubs = shrubBatches(plants, moving);
  bindPieces(moving, slabs, ground);
  bindPieces(moving, hardware, fittings);
  const agaveMat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85 });
  const agaveGeo = coastalRosette();
  for (const cell of sectors(agaves, SECTOR.agave)) {
    const verge = batch('Garden agaves', cell, agaveMat, agaveGeo);
    verge.castShadow = true;
    group.add(verge);
  }
  const yardBeds = batch('Coastal planting beds', yard, new THREE.MeshStandardMaterial({ ...surfaceMaps('gravel', 1, 2), roughness: 0.97, normalScale: new THREE.Vector2(0.45, 0.45) }));
  const cobbles = batch('Shingle above high water', seated(stones, sandHeight, false, SEAT.pebbleHalfHeight), new THREE.MeshStandardMaterial({ ...surfaceMaps('rock'), roughness: 0.93 }),
    new THREE.IcosahedronGeometry(0.5, 0));
  for (const surface of [ground, cobbles]) onGround(surface, 'lot');
  onGround(yardBeds, 'verge');
  const binMesh = batch('Beachfront refuse bins', bins.flatMap(({ pieces }) => pieces), new THREE.MeshStandardMaterial({ roughness: 0.76 }));
  binMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (binMesh.boundingSphere) binMesh.boundingSphere.radius += LOOSE_PROPS.reach;
  group.add(ground, ...woodMeshes, fittings, binMesh, ...shrubs, yardBeds, cobbles);
  let first = 0;
  for (const { prop, pieces } of bins) {
    for (let i = 0; i < pieces.length; i++) moving.bind(prop, binMesh, first + i);
    first += pieces.length;
  }
  return { group, overlays: shrubs, update: moving.update };
}
