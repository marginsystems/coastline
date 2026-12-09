import * as THREE from 'three';
import { lerp } from '../../../sim/math.ts';
import { nearestRoad, onAnyRoad, roadSample, ROADS } from '../../../sim/world/roads.ts';
import { TOWN, type Crossing } from '../../../sim/world/town.ts';
import { blocksNear, sandStartAt, type Block, type World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { between, seededRandom } from '../random.ts';
import { shrubGeometry, shrubMaterial } from '../shrubs.ts';
import type { TreeSpot } from '../trees.ts';
import { surfaceMaps } from '../surfaces.ts';
import { hillsHeightAt } from './lush-grass.ts';
import { garageApronDistance, garageWall, STREET_EDGE } from './town-curbs.ts';

const PLANTING = {
  frontageReach: 58,
  sidewalkBuffer: 0.8,
  sightline: 13,
  lampClearance: 0.9,
  treeRadius: 1.9,
  treeHeight: 6,
  treeSize: [0.29, 0.48],
  garageTreeSize: [0.43, 0.51],
  treeSpacing: 5.8,
  treeLotReturn: [-1.7, 1.25],
  treeCornerGap: [2.35, 3.2],
  treeLotShare: 0.69,
  groundSink: 0.06,
  bedShare: 0.73,
  bedShoulder: [0.19, 0.32],
  bedWidth: [2.25, 3.4],
  bedDepth: 1.42,
  bedHeight: [0.26, 0.46],
  bedFrame: 0.12,
  mulch: 0x64513f,
  concrete: [0xb4b0a1, 0x97998f, 0x837a67],
  shrubs: [0x949f77, 0x879169, 0xa1a684, 0x778e70, 0x8b9272],
  shrubScale: [0.43, 0.83],
  walkingStrip: 1.5,
  commercialEntrance: 2.1,
  shrubRows: [-0.29, 0.035, 0.29],
  shrubSpread: 0.32,
  shrubLift: 0.38,
  shrubWidth: 2,
  shrubDepth: 1.58,
  shrubMix: 0.31,
  binLabelHeight: 0.8,
  garageTreeSetback: 5.9,
  garageBedSetback: 2.6,
  garageBedU: 8.45,
  garageBinU: 7.42,
  garageBinSetback: 0.92,
  binShare: 0.44,
  binBase: [0.72, 0.99, 0.67],
  binFoot: [0.67, 0.12, 0.59],
  binLid: [0.79, 0.105, 0.73],
  binLabel: [0.16, 0.09, 0.018],
  binTints: [0x414b42, 0x555854, 0x4e5f61],
  binLidTint: 0x353a36,
  binLabelTint: 0xaba893,
  refusePad: [1.07, 0.09, 1.02],
  refresh: 10,
  binLabelReach: 20,
  minimumRange: 48,
  farExtra: 18,
  seedSalt: 69,
  vergeSpacing: [19, 32],
  vergeSetback: [1.65, 2.2],
  vergeCanopy: [2.4, 4.3],
  vergeWallGap: 0.15,
  vergeTrunkRadius: 0.48,
  vergeLotReach: 14,
  vergeSize: [0.82, 1.23],
  vergeGroupGap: 0.16,
  groveSeeds: [73856093, 19349663],
  groveCentres: 7,
  groveOffset: [29, 62],
  groveCandidates: 7,
  groveSpread: [4, 15],
  groveSize: [0.66, 1.03],
  groveCanopy: 3.9,
  groveSpacing: 7.8,
  parkHalfWidth: 75,
  rampRunout: 29,
} as const;

interface GroundPoint { readonly x: number; readonly z: number }
interface Site extends GroundPoint { readonly yaw: number }
interface Bed extends Site { readonly width: number; readonly height: number; readonly shade: number }
interface Bin extends Site { readonly shade: number }
interface Part { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly size: readonly [number, number, number]; readonly tint: number; readonly reach: number }
interface Yard {
  readonly trees: TreeSpot[];
  readonly beds: Bed[];
  readonly bins: Bin[];
}

function along(site: Site, u: number, v: number): Site {
  const sx = Math.sin(site.yaw), cz = Math.cos(site.yaw);
  return { x: site.x + cz * u + sx * v, z: site.z - sx * u + cz * v, yaw: site.yaw };
}

function frontage(world: World, block: Block): { face: Site; span: number } | null {
  const x = (block.minX + block.maxX) / 2, z = (block.minZ + block.maxZ) / 2;
  const hit = nearestRoad(world.index, x, z, PLANTING.frontageReach);
  if (!hit || hit.road.kind !== 'street') return null;
  const sample = roadSample(hit.road, hit.index);
  const dx = sample.x - x, dz = sample.z - z;
  const side = Math.abs(dx) > Math.abs(dz);
  const storefront = world.storefronts.get(block);
  const yaw = side ? Math.sign(dx) * Math.PI / 2 : dz < 0 ? Math.PI : 0;
  if (storefront) {
    return { face: storefront, span: storefront.nx === 0 ? block.maxX - block.minX : block.maxZ - block.minZ };
  }
  return {
    face: { x: side ? dx > 0 ? block.maxX : block.minX : x, z: side ? z : dz > 0 ? block.maxZ : block.minZ, yaw },
    span: side ? block.maxZ - block.minZ : block.maxX - block.minX,
  };
}

function clearSite(world: World, crossings: readonly Crossing[], spot: GroundPoint, radius: number, height: number, trunkRadius = radius): boolean {
  const { x, z } = spot;
  if (z + radius >= sandStartAt(world, x)) return false;
  if (onAnyRoad(world.index, x, z, TOWN.sidewalkWidth + PLANTING.sidewalkBuffer + trunkRadius - ROADS.kerbWidth)) return false;
  const sightline = height > 1 ? PLANTING.sightline : PLANTING.sightline / 2;
  if (crossings.some((crossing) => Math.hypot(x - crossing.x, z - crossing.z) < sightline + radius)) return false;
  if (world.garages.some((garage) => garageApronDistance(garage, x, z) < radius + PLANTING.sidewalkBuffer)) return false;
  if (world.ramps.some((ramp) => Math.hypot(x - ramp.x, z - ramp.z) < Math.hypot(ramp.length, ramp.width) / 2 + radius)) return false;
  if (world.lampPosts.some((lamp) => Math.hypot(x - lamp.x, z - lamp.z) < PLANTING.lampClearance + radius)) return false;
  for (const id of blocksNear(world, x, z, radius)) {
    const block = world.blocks[id];
    if (!block) continue;
    const dx = Math.max(block.minX - x, 0, x - block.maxX), dz = Math.max(block.minZ - z, 0, z - block.maxZ);
    if (Math.hypot(dx, dz) < radius) return false;
  }
  return true;
}

function bedDistance(spot: GroundPoint, bed: Bed): number {
  const dx = spot.x - bed.x, dz = spot.z - bed.z;
  const sine = Math.sin(bed.yaw), cosine = Math.cos(bed.yaw);
  const u = Math.abs(dx * cosine - dz * sine) - bed.width / 2;
  const v = Math.abs(dx * sine + dz * cosine) - PLANTING.bedDepth / 2;
  return Math.hypot(Math.max(u, 0), Math.max(v, 0));
}

function grade(world: World, x: number, z: number): number {
  const height = hillsHeightAt(world.mounds, x, z);
  return height > 0 ? height : STREET_EDGE.gradeY;
}

export function inPark(world: World, x: number, z: number, margin = 0): boolean {
  return world.map.parks.some(([cx, cz]) => Math.max(Math.abs(x - cx), Math.abs(z - cz)) <= PLANTING.parkHalfWidth - margin);
}

function inRampApproach(world: World, x: number, z: number): boolean {
  return world.ramps.some((ramp) => {
    const dx = x - ramp.x, dz = z - ramp.z;
    const sine = Math.sin(ramp.yaw), cosine = Math.cos(ramp.yaw);
    return Math.abs(dx * sine + dz * cosine) <= ramp.length / 2 + PLANTING.rampRunout
      && Math.abs(dx * cosine - dz * sine) <= ramp.width / 2 + PLANTING.groveSpacing;
  });
}

function frontageCanopy(world: World, x: number, z: number): number {
  let wallDistance: number = PLANTING.vergeLotReach;
  let commercial = false;
  for (const id of blocksNear(world, x, z, PLANTING.vergeLotReach)) {
    const block = world.blocks[id];
    if (!block) continue;
    const dx = Math.max(block.minX - x, 0, x - block.maxX), dz = Math.max(block.minZ - z, 0, z - block.maxZ);
    const distance = Math.hypot(dx, dz);
    wallDistance = Math.min(wallDistance, distance);
    if (distance <= PLANTING.vergeLotReach && (block.kind === 'office' || block.kind === 'tower' || block.kind === 'shop')) commercial = true;
  }
  return commercial ? Math.min(wallDistance - PLANTING.vergeWallGap, PLANTING.vergeCanopy[1]) : 0;
}

function plantStreetVerges(world: World, crossings: readonly Crossing[], { trees, beds, bins }: Yard, binRadius: number): void {
  const doors = [...world.storefronts.values()];
  for (const road of world.roads) {
    if (road.kind !== 'street') continue;
    const start = roadSample(road, 0);
    for (const side of [-1, 1]) {
      const verge = seededRandom(world.map.seed ^ Math.imul(Math.round(start.x), PLANTING.groveSeeds[0])
        ^ Math.imul(Math.round(start.z), PLANTING.groveSeeds[1]) ^ side);
      for (let s = between(verge, ...PLANTING.vergeSpacing); s < road.length; s += between(verge, ...PLANTING.vergeSpacing)) {
        const sample = roadSample(road, Math.round(s / road.spacing));
        const offset = side * (road.halfWidth + TOWN.sidewalkWidth + between(verge, ...PLANTING.vergeSetback));
        const x = sample.x + sample.nx * offset, z = sample.z + sample.nz * offset;
        if (verge() < PLANTING.vergeGroupGap || inPark(world, x, z) || inRampApproach(world, x, z)) continue;
        const radius = frontageCanopy(world, x, z);
        if (radius < PLANTING.vergeCanopy[0] || !clearSite(world, crossings, { x, z }, radius, PLANTING.treeHeight, PLANTING.vergeTrunkRadius)) continue;
        if (doors.some(door => Math.hypot(x - door.x, z - door.z) < door.width / 2 + radius)) continue;
        if (trees.some(other => Math.hypot(x - other.x, z - other.z) < radius + (other.canopyRadius ?? PLANTING.treeRadius))) continue;
        if (beds.some(bed => bedDistance({ x, z }, bed) < radius) || bins.some(bin => Math.hypot(x - bin.x, z - bin.z) < radius + binRadius)) continue;
        trees.push({ x, z, y: grade(world, x, z) - PLANTING.groundSink, size: between(verge, ...PLANTING.vergeSize),
          kind: verge() < 0.5 ? 'broadleaf' : 'broadleaf-compact', canopyRadius: radius });
      }
    }
  }
}

export function planTownPlanting(world: World, crossings: readonly Crossing[]): Yard {
  const trees: TreeSpot[] = [], beds: Bed[] = [], bins: Bin[] = [];
  const random = seededRandom(world.map.seed + PLANTING.seedSalt);
  const binRadius = Math.hypot(PLANTING.refusePad[0], PLANTING.refusePad[2]) / 2;
  const tree = (spot: Site, preferred?: TreeSpot['kind']): void => {
    if (!clearSite(world, crossings, spot, PLANTING.treeRadius, PLANTING.treeHeight)) return;
    if (trees.some((at) => Math.hypot(at.x - spot.x, at.z - spot.z) < PLANTING.treeSpacing)) return;
    if (beds.some((bed) => bedDistance(spot, bed) < PLANTING.treeRadius)) return;
    if (bins.some((bin) => Math.hypot(bin.x - spot.x, bin.z - spot.z) < PLANTING.treeRadius + binRadius)) return;
    const [smallest, tallest] = preferred ? PLANTING.garageTreeSize : PLANTING.treeSize;
    const size = between(random, smallest, tallest);
    const cultivar = random() < 0.5 ? 'broadleaf' : 'broadleaf-compact';
    const kind = preferred ?? cultivar;
    trees.push({ x: spot.x, z: spot.z, y: grade(world, spot.x, spot.z) - PLANTING.groundSink, size, kind });
  };
  const bed = (spot: Site): void => {
    const width = between(random, ...PLANTING.bedWidth), height = between(random, ...PLANTING.bedHeight);
    const reach = Math.hypot(width, PLANTING.bedDepth) / 2;
    if (!clearSite(world, crossings, spot, reach, height)) return;
    if (beds.some((at) => Math.hypot(at.x - spot.x, at.z - spot.z) < (at.width + width) / 2)) return;
    const bed = { ...spot, width, height, shade: random() };
    if (trees.some((tree) => bedDistance(tree, bed) < PLANTING.treeRadius)) return;
    if (bins.some((bin) => bedDistance(bin, bed) < binRadius)) return;
    beds.push(bed);
  };
  const bin = (spot: Site): void => {
    if (!clearSite(world, crossings, spot, binRadius, PLANTING.refusePad[1] + PLANTING.binFoot[1] + PLANTING.binBase[1] + PLANTING.binLid[1])) return;
    if (beds.some((bed) => bedDistance(spot, bed) < binRadius)) return;
    if (trees.some((tree) => Math.hypot(tree.x - spot.x, tree.z - spot.z) < PLANTING.treeRadius + binRadius)) return;
    bins.push({ ...spot, shade: random() });
  };
  for (const garage of world.garages) {
    const face = garageWall(garage);
    for (const side of [-1, 1]) {
      bed(along(face, side * PLANTING.garageBedU, PLANTING.garageBedSetback));
      const kind = side < 0 ? 'broadleaf' : 'broadleaf-compact';
      tree(along(face, side * (face.span / 2 + PLANTING.treeRadius), PLANTING.garageTreeSetback), kind);
    }
    bin(along(face, -PLANTING.garageBinU, PLANTING.garageBinSetback));
  }
  for (const block of world.blocks) {
    if (block.kind === 'garage' || block.kind === 'house' || block.kind === 'cafe') continue;
    const front = frontage(world, block);
    if (!front) continue;
    const { face, span } = front;
    const side = random() < 0.5 ? -1 : 1;
    const position = side * span * between(random, ...PLANTING.bedShoulder);
    if (random() < PLANTING.bedShare) bed(along(face, position, PLANTING.walkingStrip + PLANTING.bedDepth / 2));
    if (random() < PLANTING.treeLotShare) {
      const gap = between(random, ...PLANTING.treeCornerGap);
      const offset = between(random, ...PLANTING.treeLotReturn);
      tree(along(face, -side * (span / 2 + gap), offset));
    }
    if (random() < PLANTING.binShare) {
      const nearEntry = Math.max(PLANTING.walkingStrip, (world.storefronts.get(block)?.width ?? PLANTING.commercialEntrance) / 2 + PLANTING.walkingStrip);
      bin(along(face, side * nearEntry, PLANTING.garageBinSetback));
    }
  }
  for (const [px, pz] of world.map.parks) {
    const grove = seededRandom(world.map.seed ^ Math.imul(px, PLANTING.groveSeeds[0]) ^ Math.imul(pz, PLANTING.groveSeeds[1]));
    const phase = grove() * Math.PI * 2;
    for (let cluster = 0; cluster < PLANTING.groveCentres; cluster++) {
      const bearing = phase + (cluster + grove() * 0.5) * Math.PI * 2 / PLANTING.groveCentres;
      const offset = between(grove, ...PLANTING.groveOffset);
      const cx = px + Math.sin(bearing) * offset, cz = pz + Math.cos(bearing) * offset;
      for (let i = 0; i < PLANTING.groveCandidates; i++) {
        const angle = grove() * Math.PI * 2, radius = between(grove, ...PLANTING.groveSpread);
        const x = cx + Math.sin(angle) * radius, z = cz + Math.cos(angle) * radius;
        if (!inPark(world, x, z, PLANTING.groveCanopy) || inRampApproach(world, x, z)) continue;
        if (!clearSite(world, crossings, { x, z }, PLANTING.groveCanopy, PLANTING.treeHeight)) continue;
        if (trees.some((other) => Math.hypot(other.x - x, other.z - z) < PLANTING.groveSpacing)) continue;
        trees.push({
          x, y: grade(world, x, z) - PLANTING.groundSink, z, size: between(grove, ...PLANTING.groveSize),
          kind: grove() < 0.5 ? 'broadleaf' : 'broadleaf-compact', canopyRadius: PLANTING.groveCanopy,
        });
      }
    }
  }
  plantStreetVerges(world, crossings, { trees, beds, bins }, binRadius);
  return { trees, beds, bins };
}

function renderParts(world: World, yard: Yard): { stone: Part[]; steel: Part[]; plants: Part[] } {
  const stone: Part[] = [], steel: Part[] = [], plants: Part[] = [];
  const add = (batch: Part[], site: Site, y: number, size: Part['size'], tint: number, reach = Infinity): void => {
    batch.push({ ...site, y, size, tint, reach });
  };
  for (const bed of yard.beds) {
    const g = grade(world, bed.x, bed.z);
    const [frame, depth] = [PLANTING.bedFrame, PLANTING.bedDepth];
    const material = PLANTING.concrete[Math.floor(bed.shade * PLANTING.concrete.length)] ?? PLANTING.concrete[0];
    const height = bed.height + PLANTING.groundSink;
    const top = g + bed.height;
    for (const side of [-1, 1]) {
      add(stone, along(bed, 0, side * (depth - frame) / 2), top - height / 2, [bed.width, height, frame], material);
      add(stone, along(bed, side * (bed.width - frame) / 2, 0), top - height / 2, [frame, height, depth - 2 * frame], material);
    }
    add(stone, bed, top - frame * 0.8, [bed.width - 2 * frame, frame, depth - 2 * frame], PLANTING.mulch);
    for (const [i, fraction] of PLANTING.shrubRows.entries()) {
      const patch = (bed.shade + (i + 1) * PLANTING.shrubMix) % 1;
      const shrub = lerp(...PLANTING.shrubScale, patch);
      const spot = along(bed, fraction * bed.width, (patch - 0.5) * depth * PLANTING.shrubSpread);
      const colour = PLANTING.shrubs[Math.floor(patch * PLANTING.shrubs.length)] ?? PLANTING.shrubs[0];
      add(plants, { ...spot, yaw: spot.yaw + patch * Math.PI }, top + shrub * PLANTING.shrubLift, [shrub * PLANTING.shrubWidth, shrub, shrub * PLANTING.shrubDepth], colour);
    }
  }
  for (const bin of yard.bins) {
    const g = grade(world, bin.x, bin.z);
    const pad = PLANTING.refusePad;
    const colour = PLANTING.binTints[Math.floor(bin.shade * PLANTING.binTints.length)] ?? PLANTING.binTints[0];
    add(stone, bin, g + pad[1] / 2 - PLANTING.groundSink / 2, pad, PLANTING.concrete[1]);
    const cap = g + pad[1] - PLANTING.groundSink / 2;
    const base = PLANTING.binBase, foot = PLANTING.binFoot, lid = PLANTING.binLid;
    add(steel, bin, cap + foot[1] * 0.5, foot, PLANTING.binLidTint);
    add(steel, bin, cap + foot[1] + base[1] * 0.5, base, colour);
    add(steel, bin, cap + foot[1] + base[1] + lid[1] * 0.5, lid, PLANTING.binLidTint);
    add(steel, along(bin, 0, base[2] / 2), cap + base[1] * PLANTING.binLabelHeight, PLANTING.binLabel, PLANTING.binLabelTint, PLANTING.binLabelReach);
  }
  return { stone, steel, plants };
}

export function buildTownPlanting(world: World, crossings: readonly Crossing[]) {
  const yard = planTownPlanting(world, crossings);
  const parts = renderParts(world, yard);
  const group = new THREE.Group(), matrix = new THREE.Matrix4(), position = new THREE.Vector3(), scale = new THREE.Vector3();
  const rotation = new THREE.Quaternion(), axis = new THREE.Vector3(0, 1, 0), tint = new THREE.Color();
  const metal = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.17 });
  const batches = [
    { name: 'planters', parts: parts.stone, material: new THREE.MeshStandardMaterial({ ...surfaceMaps('facade'), roughness: 0.96 }), geometry: new THREE.BoxGeometry() },
    { name: 'service bins', parts: parts.steel, material: metal, geometry: new THREE.BoxGeometry() },
    { name: 'planter shrubs', parts: parts.plants, material: shrubMaterial(), geometry: shrubGeometry() },
  ].map(({ name, parts, material, geometry }) => {
    const mesh = new THREE.InstancedMesh(geometry, material, parts.length);
    mesh.name = `Malibu ${name}`;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.receiveShadow = true;
    mesh.count = 0;
    group.add(mesh);
    return { parts, mesh };
  });
  const foliage = batches.flatMap((batch) => batch.parts === parts.plants ? [batch.mesh] : []);
  for (const mesh of foliage) mesh.layers.set(UNREFLECTED_LAYER);
  let lastX = Infinity, lastZ = Infinity, lastRange = -1;
  return {
    group, foliage, trees: yard.trees,
    update(x: number, z: number, range: number): void {
      if (range === lastRange && Math.hypot(x - lastX, z - lastZ) < PLANTING.refresh) return;
      lastX = x; lastZ = z; lastRange = range;
      const visibleReach = Math.max(PLANTING.minimumRange, range) + PLANTING.farExtra;
      for (const { parts, mesh } of batches) {
        mesh.count = 0;
        for (const part of parts) {
          const cutoff = Math.min(visibleReach, part.reach + PLANTING.refresh);
          if ((part.x - x) ** 2 + (part.z - z) ** 2 >= cutoff * cutoff) continue;
          rotation.setFromAxisAngle(axis, part.yaw);
          matrix.compose(position.set(part.x, part.y, part.z), rotation, scale.set(...part.size));
          mesh.setMatrixAt(mesh.count, matrix);
          mesh.setColorAt(mesh.count++, tint.setHex(part.tint));
        }
        mesh.visible = mesh.count > 0;
        if (mesh.visible) mesh.computeBoundingSphere();
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    },
  };
}
