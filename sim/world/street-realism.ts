import { STREET_REALISM } from './street-dimensions.ts';
export { STREET_REALISM };
import type { LooseProp } from './loose-props.ts';
import { M } from '../dmath.ts';
import { mulberry32 as seededRandom } from '../rng.ts';
import { cityLotPaved } from './city-lots.ts';
import { insideRect } from './grocery.ts';
import { onAnyRoad, roadSample, ROADS, type Road } from './roads.ts';
import { planShopStreet } from './shopfronts.ts';
import { arcDistance, streetEdgeCuts } from './street-edge.ts';
import { TOWN } from './town.ts';
import { blocksNear, groundHeight, type PlacementWorld as World } from './world.ts';

const between = (random: () => number, low: number, high: number): number => low + (high - low) * random();

export interface PedSignSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly tiltX: number;
  readonly tiltZ: number;
}

export interface CrookedSignSpec extends PedSignSpec {
  readonly kind: 'stop' | 'speed' | 'nopark' | 'coastal';
}

export interface DrainInletSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export interface FlagSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly variant: number;
}

export interface StreetRealismPlan {
  readonly signs: readonly CrookedSignSpec[];
  readonly drains: readonly DrainInletSpec[];
  readonly flags: readonly FlagSpec[];
  readonly benches: readonly DrainInletSpec[];
  readonly utilities: readonly DrainInletSpec[];
  readonly newsboxes: readonly DrainInletSpec[];
  readonly umbrellas: readonly { readonly prop: LooseProp; readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly tint: number }[];
  readonly aFrames: readonly DrainInletSpec[];
  readonly meters: readonly DrainInletSpec[];
  readonly mailboxes: readonly DrainInletSpec[];
  readonly pedSigns: readonly PedSignSpec[];
  readonly treeWells: readonly { readonly x: number; readonly y: number; readonly z: number }[];
  readonly fencePosts: readonly { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly span: number }[];
}

function nearCut(road: Road, s: number, cuts: readonly (readonly [number, number])[], pad: number): boolean {
  return cuts.some(([at, half]) => arcDistance(road, at, s) < half + pad);
}

function insideBuilding(world: World, x: number, z: number, margin: number): boolean {
  for (const idx of blocksNear(world, x, z, margin + 1)) {
    const block = world.blocks[idx];
    if (block && x >= block.minX - margin && x <= block.maxX + margin && z >= block.minZ - margin && z <= block.maxZ + margin) return true;
  }
  return false;
}

function nearGarageOrGrocery(world: World, x: number, z: number, garageRadius = 11.5): boolean {
  for (const garage of world.garages) {
    if ((garage.x - x) ** 2 + (garage.z - z) ** 2 < garageRadius * garageRadius) return true;
  }
  if (world.grocery && insideRect(world.grocery.lot, x, z, 1.5)) return true;
  return false;
}

export function planStreetRealism(world: World): StreetRealismPlan {
  const random = seededRandom(world.map.seed ^ STREET_REALISM.seed);
  const edgeCuts = streetEdgeCuts(world);
  const signs: CrookedSignSpec[] = [];
  const drains: DrainInletSpec[] = [];
  const flags: FlagSpec[] = [];
  const benches: DrainInletSpec[] = [];
  const utilities: DrainInletSpec[] = [];
  const newsboxes: DrainInletSpec[] = [];
  const umbrellas: { prop: LooseProp; x: number; y: number; z: number; yaw: number; tint: number }[] = [];
  const aFrames: DrainInletSpec[] = [];
  const meters: DrainInletSpec[] = [];
  const mailboxes: DrainInletSpec[] = [];
  const pedSigns: PedSignSpec[] = [];
  const treeWells: { x: number; y: number; z: number }[] = [];
  const fencePosts: { x: number; y: number; z: number; yaw: number; span: number }[] = [];

  const kinds: readonly CrookedSignSpec['kind'][] = ['stop', 'speed', 'nopark', 'coastal'];
  const umbrellaTints = [0x9e3b2e, 0x265a6e, 0x3b6346, 0xc98a2e, 0x2d3540];
  let furnitureSlot = 0;

  for (const road of world.roads) {
    if (road.kind !== 'street') continue;
    const cuts = edgeCuts.get(road);
    if (!cuts) continue;
    const stepSign = Math.max(1, Math.round(STREET_REALISM.signSpacing / road.spacing));
    const stepDrain = Math.max(1, Math.round(STREET_REALISM.drainSpacing / road.spacing));
    const stepBench = Math.max(1, Math.round(STREET_REALISM.benchSpacing / road.spacing));
    const stepFlag = Math.max(1, Math.round(STREET_REALISM.flagSpacing / road.spacing));
    const stepFence = Math.max(1, Math.round(STREET_REALISM.fenceSpacing / road.spacing));

    for (let i = 4; i < road.samples.length - 4; i++) {
      const sample = roadSample(road, i);
      const roadYaw = M.atan2(sample.tx, sample.tz);
      for (const side of [-1, 1] as const) {
        const sideDrives = cuts.drives[side] ?? [];
        const blockedCut = nearCut(road, sample.s, cuts.junctions, 3.2)
          || nearCut(road, sample.s, cuts.crossings, 2.2)
          || nearCut(road, sample.s, sideDrives, 2.4);
        if (blockedCut) continue;

        if (i % stepDrain === (side > 0 ? 1 : Math.floor(stepDrain / 2))) {
          const lat = side * (road.halfWidth - 0.14);
          const x = sample.x + sample.nx * lat;
          const z = sample.z + sample.nz * lat;
          drains.push({ x, y: 0.008, z, yaw: roadYaw + (side > 0 ? 0 : M.PI) });
        }

        if (i % stepSign === (side > 0 ? 2 : Math.floor(stepSign / 2) + 1) && !nearCut(road, sample.s, cuts.crossings, 4.8) && !nearCut(road, sample.s, cuts.junctions, 5.2)) {
          const lat = side * (road.halfWidth + 0.68);
          const x = sample.x + sample.nx * lat;
          const z = sample.z + sample.nz * lat;
          if (!onAnyRoad(world.index, x, z, -ROADS.kerbWidth + 0.25) && !insideBuilding(world, x, z, 0.85) && !nearGarageOrGrocery(world, x, z, 9.5)) {
            const signTiltMag = between(random, STREET_REALISM.minTiltRad, STREET_REALISM.maxTiltRad);
            const signAngle = random() * M.PI * 2;
            const kind = kinds[(signs.length + (side > 0 ? 0 : 2)) % kinds.length] ?? 'stop';
            signs.push({
              x, y: TOWN.curbHeight, z,
              yaw: roadYaw + (side > 0 ? 0 : M.PI) + between(random, -0.09, 0.09),
              tiltX: M.cos(signAngle) * signTiltMag,
              tiltZ: M.sin(signAngle) * signTiltMag,
              kind,
            });
          }
        }

        if (!road.residential && i % stepFlag === (side > 0 ? 3 : Math.floor(stepFlag / 2))) {
          const lat = side * (road.halfWidth + TOWN.sidewalkWidth - 0.55);
          const x = sample.x + sample.nx * lat;
          const z = sample.z + sample.nz * lat;
          if (!onAnyRoad(world.index, x, z, -ROADS.kerbWidth + 0.25) && !insideBuilding(world, x, z, 1.1) && !nearGarageOrGrocery(world, x, z, 10)) {
            flags.push({
              x, y: TOWN.curbHeight, z,
              yaw: roadYaw + (side > 0 ? -M.PI * 0.35 : M.PI * 0.65),
              variant: flags.length % 4,
            });
          }
        }

        if (!road.residential && i % stepBench === (side > 0 ? 4 : Math.floor(stepBench / 2) + 2)) {
          const lat = side * (road.halfWidth + TOWN.sidewalkWidth - 0.72);
          const x = sample.x + sample.nx * lat;
          const z = sample.z + sample.nz * lat;
          if (!onAnyRoad(world.index, x, z, -ROADS.kerbWidth + 0.25) && !insideBuilding(world, x, z, 1.1) && !nearGarageOrGrocery(world, x, z, 10)) {
            const faceRoad = roadYaw + (side > 0 ? -M.PI / 2 : M.PI / 2);
            const slot = furnitureSlot++;
            if (slot % 3 === 0) {
              utilities.push({ x, y: TOWN.curbHeight, z, yaw: faceRoad });
            } else if (slot % 3 === 1) {
              newsboxes.push({ x, y: TOWN.curbHeight, z, yaw: faceRoad });
            }
            const bx = x + sample.tx * 2.1;
            const bz = z + sample.tz * 2.1;
            const bs = sample.s + 2.1;
            const benchBlocked = nearCut(road, bs, cuts.junctions, 3.2)
              || nearCut(road, bs, cuts.crossings, 2.2)
              || nearCut(road, bs, sideDrives, 2.4)
              || onAnyRoad(world.index, bx, bz, -ROADS.kerbWidth + 0.25)
              || insideBuilding(world, bx, bz, 1.35)
              || nearGarageOrGrocery(world, bx, bz, 10);
            if (!benchBlocked) benches.push({ x: bx, y: TOWN.curbHeight, z: bz, yaw: faceRoad });
          }
        }

        if (!road.residential && i % stepFence === 0 && !nearCut(road, sample.s, cuts.junctions, 5.5) && !nearCut(road, sample.s, sideDrives, 3.8)) {
          const vergeLat = side * (road.halfWidth + TOWN.sidewalkWidth + 0.48);
          const x = sample.x + sample.nx * vergeLat;
          const z = sample.z + sample.nz * vergeLat;
          if (!onAnyRoad(world.index, x, z, TOWN.sidewalkWidth - ROADS.kerbWidth + 0.15) && !insideBuilding(world, x, z, 5.4) && !nearGarageOrGrocery(world, x, z, 8.8)
            && !cityLotPaved(world.cityLots, x, z, road.spacing * stepFence / 2)) {
            const y = groundHeight(world, x, z);
            if (y >= -0.05 && y <= 0.6) {
              fencePosts.push({ x, y, z, yaw: roadYaw, span: road.spacing * stepFence });
            }
          }
        }

        if (!road.residential && i % 8 === 3 && !nearCut(road, sample.s, cuts.crossings, 3.6) && !nearCut(road, sample.s, cuts.junctions, 4.5) && !nearCut(road, sample.s, sideDrives, 2.8)) {
          const mLat = side * (road.halfWidth + 0.54);
          const mx = sample.x + sample.nx * mLat;
          const mz = sample.z + sample.nz * mLat;
          const bLat = side * (road.halfWidth + TOWN.sidewalkWidth + 4.8);
          const bx = sample.x + sample.nx * bLat;
          const bz = sample.z + sample.nz * bLat;
          const tooCloseSign = signs.some((s) => (s.x - mx) ** 2 + (s.z - mz) ** 2 < 2.2 * 2.2);
          if (!tooCloseSign && insideBuilding(world, bx, bz, 2.8) && !onAnyRoad(world.index, mx, mz, -ROADS.kerbWidth + 0.25) && !nearGarageOrGrocery(world, mx, mz, 9.5)) {
            const faceRoad = roadYaw + (side > 0 ? -M.PI / 2 : M.PI / 2);
            meters.push({ x: mx, y: TOWN.curbHeight, z: mz, yaw: faceRoad });
          }
        }

        if (!road.residential && i % stepBench === (side > 0 ? Math.floor(stepBench * 0.72) : Math.floor(stepBench * 0.22)) && !nearCut(road, sample.s, cuts.crossings, 4.0) && !nearCut(road, sample.s, sideDrives, 2.6)) {
          const boxLat = side * (road.halfWidth + TOWN.sidewalkWidth - 0.68);
          const bx = sample.x + sample.nx * boxLat;
          const bz = sample.z + sample.nz * boxLat;
          const crowded = benches.some((b) => (b.x - bx) ** 2 + (b.z - bz) ** 2 < 3.4 * 3.4)
            || utilities.some((u) => (u.x - bx) ** 2 + (u.z - bz) ** 2 < 2.6 * 2.6)
            || newsboxes.some((n) => (n.x - bx) ** 2 + (n.z - bz) ** 2 < 2.6 * 2.6);
          if (!crowded && !onAnyRoad(world.index, bx, bz, -ROADS.kerbWidth + 0.25) && !insideBuilding(world, bx, bz, 1.1) && !nearGarageOrGrocery(world, bx, bz, 10)) {
            mailboxes.push({ x: bx, y: TOWN.curbHeight, z: bz, yaw: roadYaw + (side > 0 ? -M.PI / 2 : M.PI / 2) });
          }
        }

        for (const [crossS] of cuts.crossings) {
          const ahead = side > 0 ? crossS + 14 : crossS - 14;
          if (Math.abs(sample.s - ahead) < road.spacing * 0.52) {
            const pLat = side * (road.halfWidth + 0.70);
            const px = sample.x + sample.nx * pLat;
            const pz = sample.z + sample.nz * pLat;
            const nearSign = signs.some((s) => (s.x - px) ** 2 + (s.z - pz) ** 2 < 2.6 * 2.6)
              || pedSigns.some((s) => (s.x - px) ** 2 + (s.z - pz) ** 2 < 2.6 * 2.6);
            if (!nearSign && !onAnyRoad(world.index, px, pz, -ROADS.kerbWidth + 0.25) && !insideBuilding(world, px, pz, 0.8) && !nearGarageOrGrocery(world, px, pz, 8.5)) {
              const tiltMag = between(random, STREET_REALISM.minTiltRad, STREET_REALISM.maxTiltRad * 0.85);
              const tiltAng = random() * M.PI * 2;
              pedSigns.push({
                x: px, y: TOWN.curbHeight, z: pz,
                yaw: roadYaw + (side > 0 ? 0 : M.PI) + between(random, -0.07, 0.07),
                tiltX: M.cos(tiltAng) * tiltMag,
                tiltZ: M.sin(tiltAng) * tiltMag,
              });
            }
          }
        }
      }
    }
  }

  for (const tree of world.scenery.trees) {
    if (tree.y < -0.18 || tree.y > TOWN.curbHeight + 0.25) continue;
    if (onAnyRoad(world.index, tree.x, tree.z, -ROADS.kerbWidth + 0.35)) continue;
    if (insideBuilding(world, tree.x, tree.z, 0.85)) continue;
    if (onAnyRoad(world.index, tree.x, tree.z, 5.5)) {
      const onWalk = Boolean(onAnyRoad(world.index, tree.x, tree.z, TOWN.sidewalkWidth - ROADS.kerbWidth + 0.1));
      const baseY = onWalk ? TOWN.curbHeight : Math.max(0.055, groundHeight(world, tree.x, tree.z));
      treeWells.push({ x: tree.x, y: baseY, z: tree.z });
    }
  }

  for (const item of planShopStreet(world).patio) {
    if (item.kind !== 'table') continue;
    if (item.prop.height > item.part.size[1]) {
      umbrellas.push({
        prop: item.prop,
        x: item.part.x,
        y: item.prop.y,
        z: item.part.z,
        yaw: item.yaw + (item.unit.variant % 5) * 0.24,
        tint: umbrellaTints[item.unit.variant % umbrellaTints.length] ?? 0x9e3b2e,
      });
    } else {
      const fx = M.sin(item.yaw), fz = M.cos(item.yaw);
      const sx = fz, sz = -fx;
      const ax = item.part.x + fx * 0.85 + sx * 0.72;
      const az = item.part.z + fz * 0.85 + sz * 0.72;
      if (!onAnyRoad(world.index, ax, az, -ROADS.kerbWidth + 0.35)) {
        aFrames.push({ x: ax, y: TOWN.curbHeight, z: az, yaw: item.yaw + 0.22 });
      }
    }
  }

  return { signs, drains, flags, benches, utilities, newsboxes, umbrellas, aFrames, meters, mailboxes, pedSigns, treeWells, fencePosts };
}
