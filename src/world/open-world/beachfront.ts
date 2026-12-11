import { onGround } from '../ground-layers.ts';
import * as THREE from 'three';
import { buildingSunSource } from '../../render/building-sun.ts';
import { duneScrubPosition } from '../../../sim/world/beach-profile.ts';
import { BENCH_FALL, CAFE_PATIO, tippedBenchPart, type CafeBench, type PatioPart } from '../../../sim/world/cafe-patio.ts';
import { beachHeightAt, sandStartAt, shoreAt, type Block, type World } from '../../../sim/world/world.ts';
import { BEACH_LOT, type BeachLotLayout } from '../../../sim/world/beach-lots.ts';
import { LOOSE_PROPS, looseTilt, type LooseProp } from '../../../sim/world/loose-props.ts';
import { looseDelta } from './loose-prop-pose.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { between, seededRandom } from '../random.ts';
import type { BoxPlacement } from '../coast/ribbon.ts';
import { surfaceMaps, surfaceUrl, tiledTexture } from '../surfaces.ts';
import { shrubGeometry, shrubMaterial } from '../shrubs.ts';

const SEAT = { clearance: 0.012, samples: 6, boxHalfHeight: 0.5, pebbleHalfHeight: 0.4253 } as const;

const LOT = {
  ...BEACH_LOT,
  driveway: [3.1, 4.05, 4.7],
  drivewayInset: 2.55,
  roadBuffer: 1.7,
  deckShare: 0.72,
  deckHeight: 0.14,
  plankEvery: 0.43,
  plankGap: 0.024,
  shrubSize: [1.35, 1.02, 1.35],
  gardenSize: [1.82, 1.17, 1.72],
  rearGardenOffsets: [2.9, 4.45],
  rearGardenSpread: 0.26,
  concrete: 0xb5aa98,
  cement: 0xaaa295,
  timber: [0x84715b, 0x9c8871, 0x6b5b50, 0xb6a58e],
  screens: [0x8a7964, 0xd2cabe, 0x7f8883],
  shrubs: [0xa7af8a, 0xa1b396, 0xb1aa81],
  bins: [0x404d43, 0x485358, 0x625e51],
  shrubCutout: 0.38,
  pathSlab: [1.31, 0.055, 0.79],
  pathGap: 0.87,
  entrySetback: 0.98,
  mulchDepth: 0.045,
  mulchWidth: 1.98,
  mulchTints: [0x8e8069, 0x9b947c, 0x78855f],
  frontBedShare: 0.31,
  frontBedLength: [3.9, 5.2],
  coastalPebble: [0.21, 0.62],
  coastalTufts: [0.28, 0.73],
  shoreDetailCount: 190,
  shoreDetailMargin: 9,
  shoreBuffer: 23,
  duneScatter: 7,
  duneMaxHeight: 1.3,
  scrubClusters: 16,
  scrubPerCluster: 6,
  scrubScatter: 4.2,
  scrubSize: [0.38, 1.18],
  saltbush: [0x929d77, 0xb2a878, 0x858e73, 0x998e6e],
} as const;

const ACCESS = {
  gapEvery: 8,
  firstGap: 3,
  minimumGap: 8,
  width: 2.6,
  coveOffset: 0.15,
  coveSetback: 11,
  dryShoreBuffer: 8,
  vergeBuffer: 1.1,
  slabLength: 1,
  joint: 0.04,
  slabHeight: 0.085,
  gravelHeight: 0.035,
  gravelExtra: 0.38,
  signWidth: 1.9,
  signHeight: 0.96,
  signCentre: 1.66,
  signAside: 2.28,
  signAhead: 1.9,
  signPost: 0.105,
  signPostInset: 0.55,
  signThickness: 0.07,
  signFaceProud: 0.006,
  panelColour: 0x39646a,
  slabTint: 0xbfb9a9,
  sandTint: 0x918577,
  grassesAt: [0.26, 0.51, 0.77],
  grassSize: [1.3, 0.58, 1.14],
  grassAside: 0.93,
} as const;

const CAFE = {
  names: ['TIDELINE CAFE', 'SALTWATER GRILL'],
  signs: ['#394d48', '#554237'],
  shadeTints: [0xc3b092, 0x80948c, 0xaf7964],
  deckColours: [0x7f6a53, 0x9e876c],
  umbrellaSize: [2.63, 0.47, 2.63],
  signGap: 2.3,
  signHeight: 1.7,
  signSize: [3.75, 1.76, 0.08],
  signFaceProud: 0.006,
  mountSize: [0.12, 1.75, 0.12],
  mountOffset: 1.2,
  forecourtHeight: 0.035,
  forecourtSetback: 2,
  forecourtTint: 0x80796e,
  darkIron: 0x5f6259,
} as const;

export interface BeachAccess {
  readonly x: number;
  readonly from: number;
  readonly to: number;
  readonly width: number;
}

type TintedBox = BoxPlacement & { readonly tint: number };
type Size = BoxPlacement['size'];
type BoxList = TintedBox[];
interface BenchInstance {
  readonly part: PatioPart;
  readonly index: number;
}

function item(list: BoxList, x: number, y: number, z: number, size: Size, tint: number, yaw = 0): void {
  list.push({ x, y, z, size, yaw, tint });
}

function seated(list: readonly TintedBox[], height: (x: number, z: number) => number, dropBuried = false, halfHeight: number = SEAT.boxHalfHeight): TintedBox[] {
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
    const need = ground + SEAT.clearance - (box.y - tall * halfHeight);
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
  return mesh;
}

function shrubBatch(plants: readonly TintedBox[]): THREE.InstancedMesh {
  const mesh = batch('Beachfront shrubs', plants, shrubMaterial(LOT.shrubCutout), shrubGeometry());
  mesh.layers.set(UNREFLECTED_LAYER);
  return mesh;
}

export function beachHouseRow(world: World): Block[] {
  return world.blocks.filter((block) => block.kind === 'house').sort((a, b) => a.minX - b.minX);
}

export function publicBeachAccess(world: World, houses: readonly Block[] = beachHouseRow(world)): BeachAccess[] {
  return houses.flatMap((house, i) => {
    const next = houses[i + 1];
    if (!next || i % ACCESS.gapEvery !== ACCESS.firstGap || next.minX - house.maxX < ACCESS.minimumGap) return [];
    const x = (house.maxX + next.minX) / 2;
    const edge = ACCESS.width / 2;
    const from = Math.max(sandStartAt(world, x - edge), sandStartAt(world, x + edge)) + ACCESS.vergeBuffer;
    const to = Math.min(shoreAt(world.map, x - edge), shoreAt(world.map, x + edge)) - ACCESS.dryShoreBuffer;
    return to > from ? [{ x, from, to, width: ACCESS.width }] : [];
  });
}

export function coveBeachAccess(world: World): BeachAccess[] {
  return (world.map.shoreBays ?? []).flatMap(([centre, reach]) => {
    const x = centre + reach * ACCESS.coveOffset, edge = ACCESS.width / 2;
    const from = Math.max(sandStartAt(world, x - edge), sandStartAt(world, x + edge)) + ACCESS.coveSetback;
    const to = Math.min(shoreAt(world.map, x - edge), shoreAt(world.map, x + edge)) - ACCESS.dryShoreBuffer;
    const overlaps = world.blocks.some((block) => x + edge > block.minX && x - edge < block.maxX && from < block.maxZ && to > block.minZ)
      || world.mounds.some((mound) => Math.abs(mound.x - x) < mound.rx + edge && from < mound.z + mound.rz && to > mound.z - mound.rz);
    return !overlaps && to - from > ACCESS.minimumGap ? [{ x, from, to, width: ACCESS.width }] : [];
  });
}

function signFace(title: string, subtitle: string, background: string): THREE.MeshStandardMaterial {
  const board = document.createElement('canvas');
  board.width = 512;
  board.height = 240;
  const ctx = board.getContext('2d');
  if (!ctx) throw new Error('beach signs need a 2d canvas');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, board.width, board.height);
  ctx.strokeStyle = '#ddded0';
  ctx.lineWidth = 6;
  ctx.strokeRect(14, 14, 484, 212);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#efead9';
  ctx.font = 'bold 47px Arial';
  ctx.fillText(title, 256, 89, 455);
  ctx.font = 'bold 29px Arial';
  ctx.fillText(subtitle, 256, 160, 440);
  const map = new THREE.CanvasTexture(board);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0x828a83, emissiveIntensity: 0.23, roughness: 0.74 });
}

function buildAccessWays(group: THREE.Group, access: readonly BeachAccess[], pavers: BoxList, hardware: BoxList, plants: BoxList, height: (x: number, z: number) => number): void {
  if (access.length === 0) return;
  const face = signFace('PUBLIC BEACH', 'SHORELINE ACCESS', '#284952');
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
    const sx = x + ACCESS.signAside, sz = from + ACCESS.signAhead;
    item(hardware, sx, ACCESS.signCentre, sz, [ACCESS.signWidth, ACCESS.signHeight, ACCESS.signThickness], ACCESS.panelColour);
    for (const side of [-1, 1]) item(hardware, sx + side * ACCESS.signPostInset, ACCESS.signCentre / 2, sz, [ACCESS.signPost, ACCESS.signCentre, ACCESS.signPost], ACCESS.panelColour);
    const sign = new THREE.Mesh(panel, face);
    sign.position.set(sx, ACCESS.signCentre, sz - ACCESS.signThickness / 2 - ACCESS.signFaceProud);
    sign.rotation.y = Math.PI;
    group.add(sign);
  }
  group.add(onGround(batch('Beach access gravel verges', seated(gravel, height, true), new THREE.MeshStandardMaterial({ ...surfaceMaps('gravel', 2, 7), roughness: 0.94 })), 'lot'));
}

interface LotBin { readonly prop: LooseProp; readonly pieces: BoxList }

function fence(pieces: BoxList, x: number, front: number, back: number, height: number, tint: number): void {
  item(pieces, x, height * 0.355, (front + back) / 2, [LOT.fenceThickness, height * 0.71, back - front], tint);
  for (let z = front; z <= back; z += LOT.postEvery) {
    item(pieces, x, height / 2, z, [LOT.postSize, height, LOT.postSize], tint);
  }
}

function furnishLot(world: World, lot: BeachLotLayout, index: number, pavers: BoxList, timber: BoxList, bins: LotBin[], plants: BoxList, yard: BoxList): void {
  const { block, style, side, fence: boundary, planter, bin } = lot;
  const drivewayWidth = LOT.driveway[style] ?? LOT.driveway[0];
  const deckDepth = LOT.rearDepth[style] ?? LOT.rearDepth[0];
  const paint = LOT.screens[style] ?? LOT.screens[0];
  const x = (block.minX + block.maxX) / 2, span = block.maxX - block.minX;
  const laneX = side > 0 ? block.maxX - LOT.drivewayInset : block.minX + LOT.drivewayInset;
  const driveFrom = Math.max(sandStartAt(world, laneX - drivewayWidth / 2), sandStartAt(world, laneX + drivewayWidth / 2)) + LOT.roadBuffer;
  if (driveFrom < block.minZ) {
    const length = block.minZ - driveFrom;
    item(pavers, laneX, 0.043, driveFrom + length / 2, [drivewayWidth, 0.086, length], LOT.concrete);
  }
  const home = world.homes.get(block);
  if (home) {
    const entryX = home.x + home.entry.x * Math.cos(home.yaw) + home.depth / 2 * Math.sin(home.yaw);
    for (let z = block.minZ - LOT.entrySetback; z > driveFrom; z -= LOT.pathGap) {
      item(pavers, entryX, LOT.pathSlab[1] / 2, z, LOT.pathSlab, LOT.concrete, (Math.round(z / LOT.pathGap) % 3 - 1) * 0.018);
    }
  }
  const bedX = x - side * span * LOT.frontBedShare;
  const bedLength = LOT.frontBedLength[style % LOT.frontBedLength.length] ?? LOT.frontBedLength[0];
  const bedZ = block.minZ - bedLength / 2 - LOT.entrySetback;
  item(yard, bedX, LOT.mulchDepth / 2, bedZ, [LOT.mulchWidth, LOT.mulchDepth, bedLength], LOT.mulchTints[style] ?? LOT.mulchTints[0], block.tone * 0.13);
  for (const [i, spread] of ACCESS.grassesAt.entries()) {
    const size = LOT.coastalTufts[0] + block.tone * (LOT.coastalTufts[1] - LOT.coastalTufts[0]);
    item(plants, bedX + (i - 1) * 0.26, size * 0.41, bedZ + bedLength * (spread - 0.5), [size * 1.5, size, size], LOT.shrubs[i] ?? LOT.shrubs[0], 2.3 * i);
  }
  const planks = Math.round(deckDepth / LOT.plankEvery), plankWidth = deckDepth / planks;
  for (let p = 0; p < planks; p++) {
    const tint = LOT.timber[(index + p) % LOT.timber.length] ?? LOT.timber[0];
    item(timber, x, LOT.deckHeight / 2, block.maxZ + (p + 0.5) * plankWidth, [span * LOT.deckShare, LOT.deckHeight, plankWidth - LOT.plankGap], tint);
  }
  fence(timber, boundary.x, boundary.z - boundary.halfLength, boundary.z + boundary.halfLength, boundary.height, paint);
  const plantX = planter.x, plantZ = planter.z;
  item(pavers, plantX, LOT.planterSize[1] / 2, plantZ, LOT.planterSize, LOT.cement);
  item(plants, plantX, LOT.planterSize[1] + LOT.shrubSize[1] / 2, plantZ, LOT.shrubSize, LOT.shrubs[style] ?? LOT.shrubs[0], block.tone * Math.PI);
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
    bins.push({ prop: bin, pieces });
  }
}

function furnishCafes(world: World, group: THREE.Group, timber: BoxList, hardware: BoxList, plants: BoxList): Map<CafeBench, BenchInstance[]> {
  const benches = new Map<CafeBench, BenchInstance[]>();
  const patios = world.scenery.cafePatios;
  if (patios.length === 0) return benches;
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
      if (part.bench) {
        const instance = { part, index: (part.material === 'iron' ? hardware : timber).length };
        const pieces = benches.get(part.bench);
        if (pieces) pieces.push(instance);
        else benches.set(part.bench, [instance]);
      }
      if (part.material === 'iron') item(hardware, part.x, part.y, part.z, part.size, darkIron);
      else {
        const tint = part.material === 'planter' ? LOT.timber[index] ?? LOT.timber[0] : wood;
        item(timber, part.x, part.y, part.z, part.size, tint);
      }
      if (part.material === 'planter') {
        item(plants, part.x, part.y + (part.size[1] + LOT.shrubSize[1]) / 2, part.z, LOT.shrubSize, LOT.shrubs[index] ?? LOT.shrubs[0]);
      }
    }
    for (const canopy of umbrellas) {
      item(parasols, canopy.x, deck.maxY + umbrellaHeight, canopy.z, CAFE.umbrellaSize, CAFE.shadeTints[(index + canopy.column) % CAFE.shadeTints.length] ?? CAFE.shadeTints[0]);
    }
    const from = Math.max(sandStartAt(world, cafe.minX), sandStartAt(world, cafe.maxX)) + CAFE.forecourtSetback;
    const run = cafe.minZ - from;
    if (run > 0) item(forecourts, x, CAFE.forecourtHeight / 2, from + run / 2, [width, CAFE.forecourtHeight, run], CAFE.forecourtTint);
    const sx = x + width * 0.24, sz = cafe.minZ - CAFE.signGap;
    item(hardware, sx, CAFE.signHeight, sz, CAFE.signSize, darkIron);
    for (const side of [-1, 1]) item(hardware, sx + side * CAFE.mountOffset, CAFE.mountSize[1] / 2, sz, CAFE.mountSize, darkIron);
    const sign = new THREE.Mesh(signGeometry, signFace(CAFE.names[index] ?? CAFE.names[0], 'BEACHSIDE DINING', CAFE.signs[index] ?? CAFE.signs[0]));
    sign.position.set(sx, CAFE.signHeight, sz - CAFE.signSize[2] / 2 - CAFE.signFaceProud);
    sign.rotation.y = Math.PI;
    group.add(sign);
  }
  group.add(
    buildingSunSource(batch('Cafe outdoor parasols', parasols, new THREE.MeshStandardMaterial({ roughness: 0.94, side: THREE.DoubleSide }), new THREE.ConeGeometry(0.5, 1, 8, 1, true))),
    onGround(batch('Cafe gravel forecourts', forecourts, new THREE.MeshStandardMaterial({ ...surfaceMaps('gravel', 4, 3), roughness: 0.95 })), 'lot'),
  );
  return benches;
}

export function buildBeachfront(world: World, sandHeight: (x: number, z: number) => number = (x, z) => beachHeightAt(world, x, z)): { group: THREE.Group; overlays: THREE.Object3D[]; update(): void } {
  const group = new THREE.Group();
  group.name = 'Malibu beachfront parcels';
  const pavers: BoxList = [], timber: BoxList = [], hardware: BoxList = [], plants: BoxList = [], yard: BoxList = [], stones: BoxList = [];
  const houses = beachHouseRow(world);
  const bins: LotBin[] = [];
  world.scenery.beachLots.forEach((lot, index) => furnishLot(world, lot, index, pavers, timber, bins, plants, yard));
  const access = [...publicBeachAccess(world, houses), ...coveBeachAccess(world)];
  buildAccessWays(group, access, pavers, hardware, plants, sandHeight);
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
  const benches = furnishCafes(world, group, timber, hardware, plants);
  for (const [centre, reach] of world.map.shoreBays ?? []) {
    for (let i = 0; i < LOT.scrubClusters; i++) {
      const x = centre + (random() * 2 - 1) * reach * 0.91;
      const { z } = duneScrubPosition(x, shoreAt(world.map, x), sandStartAt(world, x), random());
      if (access.some((route) => Math.abs(x - route.x) < route.width / 2 + LOT.scrubScatter && z > route.from && z < route.to)) continue;
      if (world.blocks.some((block) => x + LOT.scrubScatter > block.minX && x - LOT.scrubScatter < block.maxX
        && z + LOT.scrubScatter > block.minZ && z - LOT.scrubScatter < block.maxZ)) continue;
      for (let j = 0; j < LOT.scrubPerCluster; j++) {
        const px = x + (random() - 0.5) * LOT.scrubScatter;
        const pz = z + (random() - 0.5) * LOT.scrubScatter * 0.72;
        const spread = between(random, ...LOT.scrubSize);
        const colour = LOT.saltbush[(i + j) % LOT.saltbush.length] ?? LOT.saltbush[0];
        const height = beachHeightAt(world, px, pz);
        item(plants, px, height + spread * 0.24, pz, [spread * 1.83, spread * 0.59, spread * 1.27], colour, random() * Math.PI);
      }
    }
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
  const ground = batch('Beachfront pavers and planters', seated(pavers, sandHeight), new THREE.MeshStandardMaterial({ ...surfaceMaps('concrete'), roughness: 0.91 }));
  const wood = batch('Weathered decks and privacy screens', timber, new THREE.MeshStandardMaterial({
    normalMap: tiledTexture(surfaceUrl('bark', 'nor_gl'), false, 2, 1),
    normalScale: new THREE.Vector2(0.37, 0.37), roughness: 0.85,
  }));
  const fittings = batch('Beachfront utility fittings', hardware, new THREE.MeshStandardMaterial({ roughness: 0.76 }));
  const shrubs = shrubBatch(plants);
  const yardBeds = batch('Coastal planting beds', seated(yard, sandHeight), new THREE.MeshStandardMaterial({ ...surfaceMaps('gravel', 1, 2), roughness: 0.94 }));
  const cobbles = batch('Shingle above high water', seated(stones, sandHeight, false, SEAT.pebbleHalfHeight), new THREE.MeshStandardMaterial({ ...surfaceMaps('rock'), roughness: 0.93 }),
    new THREE.IcosahedronGeometry(0.5, 0));
  for (const surface of [ground, cobbles]) onGround(surface, 'lot');
  onGround(yardBeds, 'verge');
  const binMesh = batch('Beachfront refuse bins', bins.flatMap(({ pieces }) => pieces), new THREE.MeshStandardMaterial({ roughness: 0.76 }));
  binMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (binMesh.boundingSphere) binMesh.boundingSphere.radius += LOOSE_PROPS.reach;
  group.add(ground, wood, fittings, binMesh, shrubs, yardBeds, cobbles);
  for (const mesh of [wood, fittings]) {
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (mesh.boundingSphere) mesh.boundingSphere.radius += BENCH_FALL.indexMargin;
  }
  const transform = new THREE.Object3D();
  const renderedFalls = new Map<CafeBench, number>();
  const renderedBins = new Map<LooseProp, string>();
  const delta = new THREE.Matrix4(), piece = new THREE.Matrix4(), binTransform = new THREE.Object3D();
  return {
    group, overlays: [shrubs],
    update() {
      let first = 0;
      for (const { prop, pieces } of bins) {
        const motion = world.looseMotions.get(prop);
        const pose = motion ? `${motion.x},${motion.z},${motion.yaw},${looseTilt(motion)}` : '';
        if (motion && renderedBins.get(prop) !== pose) {
          renderedBins.set(prop, pose);
          looseDelta(prop, motion, delta);
          pieces.forEach((box, i) => {
            binTransform.position.set(box.x, box.y, box.z);
            binTransform.rotation.y = box.yaw;
            binTransform.scale.set(...box.size);
            binTransform.updateMatrix();
            binMesh.setMatrixAt(first + i, piece.multiplyMatrices(delta, binTransform.matrix));
          });
          binMesh.instanceMatrix.needsUpdate = true;
        }
        first += pieces.length;
      }
      for (const [bench, fall] of world.benchFalls) {
        const pieces = benches.get(bench);
        if (!pieces || renderedFalls.get(bench) === fall.elapsed) continue;
        for (const { part, index } of pieces) {
          const { x, y, z, pitch } = tippedBenchPart(part, bench, fall);
          const mesh = part.material === 'iron' ? fittings : wood;
          transform.position.set(x, y, z);
          transform.rotation.x = pitch;
          transform.scale.set(...part.size);
          transform.updateMatrix();
          mesh.setMatrixAt(index, transform.matrix);
          mesh.instanceMatrix.addUpdateRange(index * 16, 16);
          mesh.instanceMatrix.needsUpdate = true;
        }
        renderedFalls.set(bench, fall.elapsed);
      }
    },
  };
}
