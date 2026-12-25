import { WARD } from './world/hospital.ts';
import { shopPavingHeight } from './world/shopfronts.ts';
import { curbHeightAt, houseDrivewayHeightAt } from './world/street-edge.ts';
import { blockedByStructures, blockSolidsFor, interiorFloorHeightAt, rayHitsStructures, structureSurfaceBelow } from './world/building-colliders.ts';
import { blockedByDoors, rayHitsDoors } from './world/doors.ts';
import { blockedByInteriorGlass, rayHitInteriorGlass } from './world/interior-glass.ts';
import { interiorRoomFor, isDoorSkipped } from './world/world-doors.ts';
import { M } from './dmath.ts';
import { clamp } from './math.ts';
import { MALIBU, type GarageSpec, type MoundSpec } from './world/malibu.ts';
import { boxDirection } from './world/oriented-box.ts';
import { nearestRoad, onAnyRoad, roadSample, type Road } from './world/roads.ts';
import type { Storefront } from './world/storefront.ts';
import { TOWN } from './world/town.ts';
import { VEHICLES, type VehicleKind } from './world/vehicle-contact.ts';
import {
  beachHeightAt,
  blocksNear,
  cafeDeckAt,
  exteriorSolidsNear,
  buildWorld,
  pushOutOfBlocks,
  rampHeight,
  sandStartAt,
  shoreAt,
  surfaceAt as malibuSurfaceAt,
  WORLD,
  type Garage,
  type Push,
  type Surface,
  type World as MalibuWorld,
} from './world/world.ts';
import { blockOutOfReach } from './world/world-collision.ts';
import { potholeDepth } from './world/town-pavement.ts';
import { overPanel, type VehicleSurface } from './vehicle-surfaces.ts';
import type { Physics } from './physics.ts';
import type { Vec3 } from './vec.ts';

const GROUND_CACHE = { slots: 2048, bucketsPerMetre: 64, xMultiplier: 73856093, zMultiplier: 19349663 } as const;

export const WORLD_PHYS = {
  playerRadius: 0.35, supportEdge: 0.12,
  seaLevel: -0.32,
  deepWaterDepth: 0.42,
  playableHalf: 920,
  brCenterX: 40,
  brCenterZ: 180,
  brRadius: 720,
  sidewalkCurbHeight: TOWN.curbHeight,
  sidewalkWidth: TOWN.sidewalkWidth,
} as const;

export interface BoxCollider {
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
}

export interface ShotCover {
  storefront: Storefront | null;
}

export interface VehicleSpawn {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly kind: VehicleKind;
  readonly paint: string;
}

export interface PlayerSpawn {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export interface Spot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw?: number;
}

export interface BrBeacon {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export interface CoastlineMapMeta {
  readonly playableHalf: number;
  readonly brCenterX: number;
  readonly brCenterZ: number;
  readonly brRadius: number;
  readonly brBeacon: BrBeacon;
  readonly garages: readonly Garage[];
  readonly garageSpecs: readonly GarageSpec[];
  readonly vehicleSpawns: readonly VehicleSpawn[];
  readonly playerSpawns: readonly PlayerSpawn[];
  readonly lootSpots: readonly Spot[];
  readonly chestSpots: readonly Spot[];
}

export interface World {
  readonly malibu: MalibuWorld;
  readonly map: CoastlineMapMeta;
  phys: Physics | null;
  vehicleSurfaces: VehicleSurface[];
  fallCover: BoxCollider[];
  dynamicColliders: BoxCollider[];
  groundAt(x: number, z: number): number;
  groundNormalAt(x: number, z: number): Vec3;
  groundBelow(x: number, y: number, z: number, maxDepth?: number): number | null;
  surfaceAt(x: number, z: number): Surface;
  isDeepWater(x: number, z: number): boolean;
  sidewalkAt(x: number, z: number): boolean;
  blockedAt(x: number, y: number, z: number, height: number): BoxCollider | null;
  pushCircleOut(x: number, z: number, radius: number, bottom: number, height: number): Push | null;
  shotRayDist(origin: Vec3, dir: Vec3, maxDist: number, cover?: ShotCover): number;
}

export function walkableMoundHeight(mound: MoundSpec, x: number, z: number): number {
  const u = (x - mound.x) / mound.rx;
  const v = (z - mound.z) / mound.rz;
  const r2 = u * u + v * v;
  if (r2 >= 1) return 0;
  const r = Math.sqrt(r2);
  const bell = M.pow(0.5 + 0.5 * M.cos(r * M.PI), 1.35);
  return Math.max(0, mound.height * bell - 0.12 * r);
}

export function malibuGroundAt(malibu: MalibuWorld, x: number, z: number): number {
  for (const h of malibu.hospitals.values()) {
    if (z <= h.z && z > h.z - WARD.depth && Math.abs(x - h.x) < WARD.width / 2) return WARD.floor;
  }
  let rampY = 0;
  for (const ramp of malibu.ramps) rampY = Math.max(rampY, rampHeight(ramp, x, z));
  if (rampY > 0.01) return rampY;

  let roadChecked = false;
  let roadHit: Road | null = null;
  const onRoad = (): boolean => {
    if (!roadChecked) {
      roadChecked = true;
      roadHit = onAnyRoad(malibu.index, x, z);
    }
    return roadHit !== null;
  };

  let y = rampY;
  for (const mound of malibu.mounds) {
    if (mound.height > 4) continue;
    const mh = walkableMoundHeight(mound, x, z);
    if (mh > y) y = mh;
  }
  if (y > 0.05 && !onRoad()) return y;

  const curb = curbHeightAt(malibu, x, z);
  if (curb > 0) return curb;
  const interiorFloor = interiorFloorHeightAt(malibu, blocksNear(malibu, x, z, 1), x, z);
  if (interiorFloor !== null) return interiorFloor;
  const shopPaving = shopPavingHeight(malibu, x, z);
  if (shopPaving > 0 && !onRoad()) return shopPaving;
  const houseDrive = houseDrivewayHeightAt(malibu, x, z);
  if (houseDrive > 0 && !onRoad()) return houseDrive;

  const shore = shoreAt(malibu.map, x);
  const verge = sandStartAt(malibu, x);
  const sandHeight = beachHeightAt(malibu, x, z, verge, shore);
  const deck = cafeDeckAt(malibu, x, z);
  let base = 0;
  if (deck) base = Math.max(rampY, deck.maxY, sandHeight);
  else if (rampY > 0) base = rampY;
  else if (z > shore && !onRoad()) base = -WORLD.waterDepth;
  else {
    const pothole = potholeDepth(malibu.pavement, x, z);
    if (pothole > 0) base = -pothole;
    else if (sandHeight > 0 && !onRoad()) base = sandHeight;
  }
  if (base !== 0) return base;

  if (z > verge && z < shore && !onRoad()) {
    const t = clamp((z - verge) / Math.max(1, shore - verge), 0, 1);
    return -0.015 - t * 0.025 + sandHeight;
  }
  if (onRoad()) {
    const near12 = nearestRoad(malibu.index, x, z, 12);
    if (near12) {
      if (near12.road.kind === 'pier') return 0.006;
      if (near12.road.kind === 'street') return 0.004;
      if (near12.road.kind === 'canyon') return 0.002;
    }
    return 0;
  }
  return -0.03;
}

function rayHitsBox(o: Vec3, d: Vec3, maxDist: number, b: BoxCollider): number | null {
  let tMin = 0;
  let tMax = maxDist;
  const axes: readonly (readonly [number, number, number, number])[] = [
    [o.x, d.x, b.minX, b.maxX],
    [o.y, d.y, b.minY, b.maxY],
    [o.z, d.z, b.minZ, b.maxZ],
  ];
  for (const [origin, dir, lo, hi] of axes) {
    if (Math.abs(dir) < 1e-8) {
      if (origin < lo || origin > hi) return null;
      continue;
    }
    const inv = 1 / dir;
    let t1 = (lo - origin) * inv;
    let t2 = (hi - origin) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }
  return tMin >= 0.02 && tMin <= maxDist ? tMin : null;
}

function buildMapMeta(malibu: MalibuWorld): CoastlineMapMeta {
  const mainGarage = malibu.garages[0];
  const heroX = mainGarage ? mainGarage.exitX + 0.7 : -2.0;
  const heroZ = mainGarage ? mainGarage.exitZ - 86 : 134;
  const heroYaw = mainGarage ? mainGarage.exitYaw : 0;
  const heroFwdX = M.sin(heroYaw);
  const heroFwdZ = M.cos(heroYaw);
  const heroLeftX = heroFwdZ;
  const heroLeftZ = -heroFwdX;

  const vehicleSpawns: VehicleSpawn[] = [
    { x: heroX, z: heroZ, yaw: heroYaw, kind: 'coupe', paint: 'silver' },
    { x: 112, z: 324, yaw: M.PI * 0.5, kind: 'coupe', paint: 'blue' },
    { x: -196, z: 480, yaw: 0, kind: 'coupe', paint: 'red' },
    { x: 396, z: 165, yaw: M.PI, kind: 'coupe', paint: 'white' },
    { x: 694, z: 536, yaw: 0, kind: 'coupe', paint: 'cream' },
    { x: -396, z: -76, yaw: -M.PI * 0.5, kind: 'coupe', paint: 'black' },
    { x: 196, z: -84, yaw: M.PI * 0.5, kind: 'coupe', paint: 'blue' },
    { x: -204, z: 124, yaw: M.PI, kind: 'coupe', paint: 'silver' },
    { x: 4, z: -276, yaw: M.PI * 0.5, kind: 'coupe', paint: 'red' },
    { x: 580, z: 118, yaw: M.PI * 0.5, kind: 'coupe', paint: 'cream' },
    { x: -404, z: 320, yaw: 0, kind: 'coupe', paint: 'white' },
    { x: 204, z: 516, yaw: -M.PI * 0.5, kind: 'coupe', paint: 'black' },
    ...(malibu.grocery?.parked ?? []).map(({ x, z, yaw, paint }): VehicleSpawn => ({ x, z, yaw, kind: 'coupe', paint })),
  ];

  const startX = heroX - heroLeftX * 3.1 - heroFwdX * 1.4;
  const startZ = heroZ - heroLeftZ * 3.1 - heroFwdZ * 1.4;
  const startYaw = M.atan2(heroX - startX, heroZ - startZ);

  const playerSpawns: PlayerSpawn[] = [
    { x: startX, y: malibuGroundAt(malibu, startX, startZ), z: startZ, yaw: startYaw },
    { x: 18, y: 0, z: 318, yaw: M.PI },
    { x: -38, y: 0, z: 122, yaw: 0 },
    { x: 100, y: 0, z: 20, yaw: 0 },
    { x: -200, y: 0, z: 320, yaw: 0.6 },
    { x: 200, y: 0, z: 320, yaw: -0.6 },
    { x: 0, y: 0, z: 520, yaw: M.PI },
    { x: -300, y: 0, z: 220, yaw: 0.4 },
    { x: 400, y: 0, z: 120, yaw: -1.4 },
    { x: 0, y: 0, z: -80, yaw: 0 },
    { x: -200, y: 0, z: -80, yaw: 0.8 },
    { x: 200, y: 0, z: -80, yaw: -0.8 },
    { x: 660, y: 0, z: 540, yaw: -1.1 },
    { x: -380, y: 0, z: 520, yaw: 1.2 },
  ].map((s) => ({ ...s, y: malibuGroundAt(malibu, s.x, s.z) }));

  const lootSpots: Spot[] = [];
  const chestSpots: Spot[] = [];
  const pushSpot = (arr: Spot[], x: number, z: number): void => {
    if (pushOutOfBlocks(malibu, x, z, 1.0, 0, 1.8)) return;
    const y = malibuGroundAt(malibu, x, z);
    if (y < WORLD_PHYS.seaLevel + 0.1) return;
    arr.push({ x, y, z });
  };

  for (const road of malibu.roads) {
    if (road.kind === 'canyon') continue;
    const step = road.kind === 'pier' ? 40 : 120;
    for (let s = 30; s < road.length - 20; s += step) {
      const sample = roadSample(road, Math.round(s / road.spacing));
      if (sample.x < -520 || sample.x > 780 || sample.z < -420 || sample.z > 780) continue;
      const side = (Math.floor(s / step) % 2 === 0 ? 1 : -1) * (road.halfWidth + 2.2);
      const px = sample.x + sample.nx * side;
      const pz = sample.z + sample.nz * side;
      if (lootSpots.length < 48) pushSpot(lootSpots, px, pz);
      if (Math.floor(s / step) % 3 === 0 && chestSpots.length < 18) {
        pushSpot(chestSpots, sample.x - sample.nx * side, sample.z - sample.nz * side);
      }
    }
  }

  for (const [px, pz] of malibu.map.parks) {
    pushSpot(chestSpots, px + 14, pz + 10);
    pushSpot(chestSpots, px - 14, pz - 12);
    pushSpot(lootSpots, px, pz + 16);
    pushSpot(lootSpots, px + 18, pz - 8);
  }
  pushSpot(chestSpots, 700, 742);
  pushSpot(lootSpots, heroX + heroLeftX * 5.2, heroZ + heroLeftZ * 5.2);

  return {
    playableHalf: WORLD_PHYS.playableHalf,
    brCenterX: WORLD_PHYS.brCenterX,
    brCenterZ: WORLD_PHYS.brCenterZ,
    brRadius: WORLD_PHYS.brRadius,
    brBeacon: { x: 700, z: 765, radius: 11 },
    garages: malibu.garages,
    garageSpecs: MALIBU.garages,
    vehicleSpawns,
    playerSpawns,
    lootSpots,
    chestSpots,
  };
}

function staticGroundSampler(malibu: MalibuWorld) {
  const { slots, bucketsPerMetre, xMultiplier, zMultiplier } = GROUND_CACHE;
  const xs = new Float64Array(slots).fill(NaN);
  const zs = new Float64Array(slots);
  const heights = new Float64Array(slots);
  return (x: number, z: number): number => {
    const hash = Math.imul(Math.floor(x * bucketsPerMetre), xMultiplier) ^ Math.imul(Math.floor(z * bucketsPerMetre), zMultiplier);
    const slot = (hash ^ (hash >>> 16)) & (slots - 1);
    if (xs[slot] === x && zs[slot] === z) return heights[slot] ?? 0;
    const height = malibuGroundAt(malibu, x, z);
    xs[slot] = x;
    zs[slot] = z;
    heights[slot] = height;
    return height;
  };
}

export function createWorld(existingMalibu?: MalibuWorld): World {
  const malibu = existingMalibu ?? buildWorld(MALIBU);
  const map = buildMapMeta(malibu);
  const groundAt = staticGroundSampler(malibu);

  const world: World = {
    malibu,
    map,
    phys: null,
    vehicleSurfaces: [], fallCover: [], dynamicColliders: [],
    groundAt,
    groundNormalAt(x, z) {
      const eps = 0.4;
      const hL = groundAt(x - eps, z);
      const hR = groundAt(x + eps, z);
      const hD = groundAt(x, z - eps);
      const hU = groundAt(x, z + eps);
      const nx = hL - hR;
      const ny = 2 * eps;
      const nz = hD - hU;
      const len = M.hypot(nx, ny, nz) || 1;
      return { x: nx / len, y: ny / len, z: nz / len };
    },
    groundBelow(x, y, z, maxDepth = 1.4) {
      if (world.phys) {
        const hit = world.phys.groundRay(x, y, z, maxDepth);
        if (hit !== null) return hit;
      }
      const g = groundAt(x, z);
      let top: number | null = y >= g - 0.05 && y - maxDepth <= g ? g : null;
      const structY = structureSurfaceBelow(malibu, blocksNear(malibu, x, z, 1), x, y, z, maxDepth);
      if (structY !== null && (top === null || structY > top)) top = structY;
      for (const b of world.vehicleSurfaces) {
        if (b.maxY <= y + 0.05 && b.maxY >= y - maxDepth && (top === null || b.maxY > top) && overPanel(b, x, z)) top = b.maxY;
      }
      for (const c of world.dynamicColliders) {
        if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
        if (c.maxY <= y + 0.05 && c.maxY >= y - maxDepth && (top === null || c.maxY > top)) {
          top = c.maxY;
        }
      }
      return top;
    },
    surfaceAt(x, z) {
      return malibuSurfaceAt(malibu, x, z);
    },
    isDeepWater(x, z) {
      return malibuSurfaceAt(malibu, x, z) === 'water' && z > shoreAt(malibu.map, x) + 4;
    },
    sidewalkAt(x, z) {
      return curbHeightAt(malibu, x, z) > 0.05;
    },
    blockedAt(x, y, z, height) {
      const r = WORLD_PHYS.playerRadius;
      for (const c of world.dynamicColliders) {
        if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ && y < c.maxY && y + height > c.minY) {
          if ('part' in c && !overPanel(c as VehicleSurface, x, z, clamp(c.maxY - y, WORLD_PHYS.supportEdge, r))) continue;
          return c;
        }
      }
      const near = blocksNear(malibu, x, z, r + 1);
      for (const idx of near) {
        const b = malibu.blocks[idx];
        if (!b || b.height <= y || blockOutOfReach(malibu, idx, b, x, z, r)) continue;
        const sf = malibu.storefronts.get(b);
        const room = interiorRoomFor(malibu, b);
        for (const w of blockSolidsFor(b, room, malibu.structures)) {
          if (x + r > w.minX && x - r < w.maxX && z + r > w.minZ && z - r < w.maxZ && y < w.maxY && y + height > w.minY) {
            return w;
          }
        }
        if (sf && !sf.impact) {
          for (const p of sf.panes) {
            if (x + r > p.minX && x - r < p.maxX && z + r > p.minZ && z - r < p.maxZ && y < p.maxY && y + height > p.minY) {
              return p;
            }
          }
        }
      }
      const doorHit = blockedByDoors(malibu.doors, x, y, z, r, height, (door) => isDoorSkipped(malibu.storefronts, malibu.looseMotions, door, undefined, malibu.doors));
      if (doorHit) return doorHit;
      const glassHit = blockedByInteriorGlass(malibu.interiorGlass, x, y, z, r, height);
      if (glassHit) return glassHit;
      const structHit = blockedByStructures(malibu.structures, x, y, z, r, height);
      if (structHit) return structHit;
      const push = pushOutOfBlocks(malibu, x, z, r, y, height, undefined, undefined, true);
      if (push) {
        return { minX: x - r, minY: y, minZ: z - r, maxX: x + r, maxY: y + height, maxZ: z + r };
      }
      return null;
    },
    pushCircleOut(x, z, radius, bottom, height) {
      return pushOutOfBlocks(malibu, x, z, radius, bottom, height);
    },
    shotRayDist(origin, dir, maxDist, cover) {
      let best = maxDist;
      let closestPane: Storefront | null = null;
      if (world.phys) {
        const hit = world.phys.ray(origin, dir, maxDist);
        if (hit !== null && hit.t < best) {
          best = hit.t;
          closestPane = hit.storefront;
        }
      } else {
        const x = origin.x + dir.x * maxDist * 0.5, z = origin.z + dir.z * maxDist * 0.5, reach = maxDist * 0.55 + 20;
        const consider = (solid: BoxCollider, storefront: Storefront | null = null, start = origin, direction = dir): void => {
          const t = rayHitsBox(start, direction, best, solid);
          if (t !== null && t < best) {
            best = t;
            closestPane = storefront;
          }
        };
        for (const idx of blocksNear(malibu, x, z, reach)) {
          const b = malibu.blocks[idx];
          if (!b) continue;
          const storefront = malibu.storefronts.get(b);
          const room = interiorRoomFor(malibu, b);
          for (const solid of blockSolidsFor(b, room, malibu.structures)) consider(solid);
          if (storefront && !storefront.impact) {
            for (const p of storefront.panes) consider(p, storefront);
          }
        }
        const doorHit = rayHitsDoors(malibu.doors, origin, dir, best, (door) => isDoorSkipped(malibu.storefronts, malibu.looseMotions, door, undefined, malibu.doors));
        if (doorHit !== null && doorHit.t < best) {
          best = doorHit.t;
          let doorPane: Storefront | null = null;
          if (doorHit.door.storefrontId) {
            for (const sf of malibu.storefronts.values()) {
              if (sf.id === doorHit.door.storefrontId) {
                doorPane = sf;
                break;
              }
            }
          }
          closestPane = doorPane;
        }
        const glassHit = rayHitInteriorGlass(malibu.interiorGlass, origin, dir, best);
        if (glassHit !== null && glassHit.t < best) {
          best = glassHit.t;
          closestPane = null;
        }
        const structT = rayHitsStructures(malibu.structures, origin, dir, best);
        if (structT !== null && structT < best) {
          best = structT;
          closestPane = null;
        }
        for (const solid of exteriorSolidsNear(malibu, x, z, reach)) {
          const box = solid.oriented;
          if (box) {
            const relative = { x: origin.x - box.centre.x, y: origin.y - box.centre.y, z: origin.z - box.centre.z };
            const bounds = { minX: -box.halfX, maxX: box.halfX, minY: -box.halfY, maxY: box.halfY, minZ: -box.halfZ, maxZ: box.halfZ };
            consider(bounds, null, boxDirection(box, relative), boxDirection(box, dir));
            continue;
          }
          consider(solid);
        }
      }
      for (const c of world.dynamicColliders) {
        const t = rayHitsBox(origin, dir, best, c);
        if (t !== null && t < best) {
          best = t;
          closestPane = null;
        }
      }
      if (dir.y < -1e-4) {
        const step = 4;
        for (let t = step; t < best; t += step) {
          const px = origin.x + dir.x * t;
          const py = origin.y + dir.y * t;
          const pz = origin.z + dir.z * t;
          if (py <= groundAt(px, pz)) {
            best = t;
            closestPane = null;
            break;
          }
        }
      }
      if (cover) cover.storefront = closestPane;
      return best;
    },
  };
  return world;
}

export const VEHICLE_SPEC = VEHICLES;
