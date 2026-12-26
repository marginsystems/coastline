import * as THREE from 'three';
import { clamp, smoothstep } from '../../../sim/math.ts';
import { cityLotPaved, cityLotsAcross } from '../../../sim/world/city-lots.ts';
import { groceryLawnCut } from '../../../sim/world/grocery.ts';
import { hillsHeightAt } from '../../../sim/world/mound-height.ts';
import { onParkPath, PARK_PATH } from '../../../sim/world/park-paths.ts';
import { houseLotAt } from '../../../sim/world/neighborhoods.ts';
import { nearestRoad } from '../../../sim/world/roads.ts';
import { parkingPadCovers } from '../../../sim/world/street-furniture.ts';
import { blocksNear, rampHeight, sandStartAt, shoreAt, type World } from '../../../sim/world/world.ts';
import { onCornerBed } from './corner-beds.ts';
import { onGardenPath } from './garden-path.ts';
import { APRON, harborApron, onApron } from './harbor-paving.ts';
import { garageApronDistance } from './town-curbs.ts';

export interface GrassBakeSpec {
  readonly fieldWidth: number;
  readonly fieldHeight: number;
  readonly roadQueryReach: number;
  readonly streetClearance: number;
  readonly openRoadClearance: number;
  readonly roadFeather: number;
  readonly blockMargin: number;
  readonly blockFeather: number;
  readonly garagePadMargin: number;
  readonly garageFeather: number;
  readonly rampMargin: number;
  readonly sandMargin: number;
  readonly sandFeather: number;
  readonly shoreMargin: number;
  readonly bakeSliceMs: number;
}

export interface BakedGrassField {
  readonly width: number;
  readonly height: number;
  readonly minX: number;
  readonly minZ: number;
  readonly spanX: number;
  readonly spanZ: number;
  readonly halfData: Uint16Array;
}

interface GrassBakePrep {
  readonly width: number;
  readonly height: number;
  readonly minX: number;
  readonly minZ: number;
  readonly spanX: number;
  readonly spanZ: number;
  readonly cellReach: number;
  readonly xs: Float64Array;
  readonly sandEdges: Float64Array;
  readonly shoreLimits: Float64Array;
  readonly halfData: Uint16Array;
  readonly blockSearchReach: number;
  readonly garageMaxZReach: number;
}

function prepareGrassBake(world: World, spec: GrassBakeSpec): GrassBakePrep {
  const { minX, maxX, minZ, maxZ } = world.map.bounds;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  const width = spec.fieldWidth;
  const height = spec.fieldHeight;
  const cellReach = Math.hypot(spanX / (width - 1), spanZ / (height - 1));
  const xs = new Float64Array(width);
  const sandEdges = new Float64Array(width);
  const shoreLimits = new Float64Array(width);
  for (let col = 0; col < width; col++) {
    const x = minX + (col / (width - 1)) * spanX;
    xs[col] = x;
    sandEdges[col] = sandStartAt(world, x) - spec.sandMargin;
    shoreLimits[col] = shoreAt(world.map, x) - spec.shoreMargin;
  }
  return {
    width, height, minX, minZ, spanX, spanZ, cellReach, xs, sandEdges, shoreLimits,
    halfData: new Uint16Array(width * height * 4),
    blockSearchReach: Math.max(spec.blockMargin + spec.blockFeather, APRON.reach + APRON.shoulder + APRON.kerbLap),
    garageMaxZReach: 32 + spec.garagePadMargin + spec.garageFeather,
  };
}

function bakeGrassRow(world: World, spec: GrassBakeSpec, prep: GrassBakePrep, row: number): void {
  const { width, height, minZ, spanZ, cellReach, xs, sandEdges, shoreLimits, halfData, blockSearchReach, garageMaxZReach } = prep;
  const z = minZ + (row / (height - 1)) * spanZ;
  const cellSpan = Math.max(prep.spanX / (width - 1), spanZ / (height - 1));
  const padEdge = spec.garagePadMargin;
  const rowMounds = world.mounds.filter((m) => Math.abs(z - m.z) < m.rz);
  const rowGarages = world.garages.filter((g) => Math.abs(z - g.z) <= garageMaxZReach);
  const rowRamps = world.ramps.filter((r) => Math.abs(z - r.z) <= Math.max(r.length, r.width) * 0.65 + spec.rampMargin);
  const rowGrocery = world.grocery
    && z >= world.grocery.site.minZ - spec.garagePadMargin - 4
    && z <= world.grocery.site.maxZ + spec.garagePadMargin + 4
    ? world.grocery : undefined;
  const rowLots = cityLotsAcross(world.cityLots, z, padEdge);
  const rowTrails = world.trails.filter((p) => Math.abs(p.z - z) <= PARK_PATH.reach + PARK_PATH.shoulder + spanZ / (height - 1));
  const path = world.trails.find((p) => Math.abs(p.z - z) <= PARK_PATH.reach + spanZ / (height - 1));
  const centre = path && path.at(z - path.z);
  const defaultPathHalf = THREE.DataUtils.toHalfFloat(PARK_PATH.reach);
  const garageCutoff = padEdge + spec.garageFeather;
  const blockCutoff = spec.blockMargin + spec.blockFeather;

  for (let col = 0; col < width; col++) {
    const x = xs[col] ?? 0;
    const offset = (row * width + col) * 4;
    const heightAt = rowMounds.length > 0 ? hillsHeightAt(rowMounds, x, z) : 0;
    const hillShare = heightAt > 0 ? clamp(heightAt / 18, 0, 1) : 0;
    halfData[offset] = heightAt === 0 ? 0 : THREE.DataUtils.toHalfFloat(heightAt);
    halfData[offset + 2] = hillShare === 0 ? 0 : THREE.DataUtils.toHalfFloat(hillShare);
    halfData[offset + 3] = centre === undefined ? defaultPathHalf : THREE.DataUtils.toHalfFloat(x - centre);

    if (z >= (shoreLimits[col] ?? 0)) {
      halfData[offset + 1] = 0;
      continue;
    }
    const sandEdge = sandEdges[col] ?? 0;
    let density = 1 - smoothstep(sandEdge - spec.sandFeather, sandEdge, z);
    if (density <= 0) {
      halfData[offset + 1] = 0;
      continue;
    }
    if (houseLotAt(world.houseLots, x, z) || onCornerBed(world, x, z, cellSpan) || onGardenPath(world, x, z, cellReach) || (rowTrails.length > 0 && onParkPath(rowTrails, x, z, PARK_PATH.shoulder))) {
      halfData[offset + 1] = 0;
      continue;
    }
    const roadHit = nearestRoad(world.index, x, z, spec.roadQueryReach);
    if (roadHit) {
      const clearance = roadHit.road.kind === 'street' ? spec.streetClearance : spec.openRoadClearance;
      const edge = roadHit.road.halfWidth + clearance;
      density *= smoothstep(edge, edge + spec.roadFeather, roadHit.distance);
      if (density <= 0) {
        halfData[offset + 1] = 0;
        continue;
      }
    }
    let zeroed = false;
    for (let g = 0; g < rowGarages.length; g++) {
      const garage = rowGarages[g];
      if (!garage) continue;
      const dist = garageApronDistance(garage, x, z);
      if (dist < garageCutoff) {
        density *= smoothstep(padEdge, garageCutoff, dist);
        if (density <= 0) {
          zeroed = true;
          break;
        }
      }
    }
    if (zeroed) {
      halfData[offset + 1] = 0;
      continue;
    }
    if (rowLots.length > 0 && cityLotPaved(rowLots, x, z, padEdge)) {
      halfData[offset + 1] = 0;
      continue;
    }
    if (rowGrocery && groceryLawnCut(rowGrocery, x, z, padEdge)) {
      halfData[offset + 1] = 0;
      continue;
    }
    for (let r = 0; r < rowRamps.length; r++) {
      const ramp = rowRamps[r];
      if (!ramp) continue;
      if (rampHeight(ramp, x, z) > 0 || Math.hypot(x - ramp.x, z - ramp.z) < Math.max(ramp.length, ramp.width) * 0.55 + spec.rampMargin) {
        zeroed = true;
        break;
      }
    }
    if (zeroed) {
      halfData[offset + 1] = 0;
      continue;
    }
    const nearby = blocksNear(world, x, z, blockSearchReach);
    for (let b = 0; b < nearby.length; b++) {
      const index = nearby[b];
      if (index === undefined) continue;
      const block = world.blocks[index];
      if (!block) continue;
      const pad = harborApron(world, block);
      if ((pad && onApron(pad, x, z)) || (block.openingLot && parkingPadCovers(block.openingLot, x, z, spec.garagePadMargin))) {
        zeroed = true;
        break;
      }
      const dx = Math.max(block.minX - x, 0, x - block.maxX);
      const dz = Math.max(block.minZ - z, 0, z - block.maxZ);
      const dist = Math.hypot(dx, dz);
      if (dist < blockCutoff) {
        density *= smoothstep(spec.blockMargin, blockCutoff, dist);
        if (density <= 0) {
          zeroed = true;
          break;
        }
      }
    }
    halfData[offset + 1] = zeroed ? 0 : THREE.DataUtils.toHalfFloat(clamp(density, 0, 1));
  }
}

export function bakeGrassFieldFast(world: World, spec: GrassBakeSpec): BakedGrassField {
  const prep = prepareGrassBake(world, spec);
  for (let row = 0; row < prep.height; row++) bakeGrassRow(world, spec, prep, row);
  return { width: prep.width, height: prep.height, minX: prep.minX, minZ: prep.minZ, spanX: prep.spanX, spanZ: prep.spanZ, halfData: prep.halfData };
}

export async function bakeGrassFieldSliced(world: World, spec: GrassBakeSpec, yieldStep: () => Promise<void>): Promise<BakedGrassField> {
  const prep = prepareGrassBake(world, spec);
  let sliceEnd = performance.now() + spec.bakeSliceMs;
  for (let row = 0; row < prep.height; row++) {
    bakeGrassRow(world, spec, prep, row);
    if (performance.now() >= sliceEnd && row + 1 < prep.height) {
      await yieldStep();
      sliceEnd = performance.now() + spec.bakeSliceMs;
    }
  }
  return { width: prep.width, height: prep.height, minX: prep.minX, minZ: prep.minZ, spanX: prep.spanX, spanZ: prep.spanZ, halfData: prep.halfData };
}
