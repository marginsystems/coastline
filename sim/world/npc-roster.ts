import { clamp, damp, lerp, wrapAngle } from '../math.ts';
import { marketGrade } from './grocery.ts';
import { buildStrollLoop, filletRoute, NPC_MOTION, routeReach, steerTowardsYaw, stepNaturalSteer, type RoutePoint } from './npc-motion.ts';
import { PARK_PATH } from './park-paths.ts';
import { nearestRoad, onAnyRoad, roadPointAt, type Road } from './roads.ts';
import { obstacleBounds } from './street-scenery.ts';
import { STREET_CROSSING, stepPedestrianFall, TOWN, type PedestrianBody } from './town.ts';
import { beachHeightAt, blocksNear, groundHeight, obstaclesNear, sandStartAt, shoreAt, surfaceAt, type World } from './world.ts';

export const NPC_ROSTER = {
  sidewalkInset: 1.72,
  sidewalkLaneHalf: 0.44,
  pierLaneHalf: 1.35,
  parkLaneHalf: 0.72,
  beachLaneHalf: 1.15,
  roadClearMargin: 0.45,
  crossRoadMargin: 2.2,
  blockMargin: 0.72,
  obstacleMargin: 0.52,
  rampMargin: 1.8,
  speedWalk: [1.18, 1.48],
  speedYoung: [1.4, 1.66],
  speedSmall: [1.22, 1.46],
  speedElder: [0.88, 1.08],
  speedJog: [2.55, 3.05],
  speedFlee: 3.35,
  fleeSeconds: 5.5,
  fleeRadius: 24,
  hornGlanceSeconds: 2.5,
  hornRadius: 16,
  playerLookRadius: 7.2,
  playerGreetSlowRadius: 3.4,
  dogAhead: 0.92,
  dogSide: 0.54,
  dogWeaveAmp: 0.16,
  dogWeaveFreq: 1.15,
  dogMaxLeash: 1.65,
  dogTurnRate: 3.8,
  dogCruiseFactor: 1.18,
  dogSitRate: 4.5,
  dogGroundLift: 0.01,
  companionSide: 0.78,
  companionAhead: -0.14,
  companionTurnRate: 2.75,
  pauseMinSeconds: 2.2,
  pauseMaxSeconds: 5.5,
  pierPauseSeconds: 4.2,
  beachSurfaceLift: 0.023,
  parkSurfaceY: -0.014,
  pierSurfaceY: 0.02,
} as const;

export type NpcNeighborhood = 'downtown' | 'park' | 'beach' | 'pier' | 'residential' | 'harbor';
export type NpcGender = 'man' | 'woman';
export type NpcAge = 'small' | 'young' | 'adult' | 'elder';
export type NpcRole = 'stroller' | 'dog-walker' | 'jogger' | 'beach' | 'harbor' | 'commuter' | 'elder-cane' | 'sightseer';
export type DogBreed = 'golden' | 'husky' | 'corgi' | 'lab' | 'terrier';
export type VoicePersona = 'surfer' | 'valley' | 'casual' | 'warm' | 'elder-m' | 'elder-f' | 'kid-m' | 'kid-f' | 'harbor';

export interface DogCompanion {
  readonly breed: DogBreed;
  readonly seed: number;
  readonly leashSide: 1 | -1;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  turnRate: number;
  stride: number;
  wagPhase: number;
  sitting: number;
  barkUntil: number;
}

export interface NeighborhoodNpc extends PedestrianBody {
  readonly id: number;
  readonly seed: number;
  readonly neighborhood: NpcNeighborhood;
  readonly gender: NpcGender;
  readonly age: NpcAge;
  readonly role: NpcRole;
  readonly voice: VoicePersona;
  readonly route: readonly RoutePoint[];
  readonly cruiseSpeed: number;
  readonly maxTurnRate: number;
  readonly companionOf: number | null;
  readonly companionSide: 1 | -1;
  readonly dog: DogCompanion | null;
  speed: number;
  turnRate: number;
  next: number;
  pauseLeft: number;
  fleeLeft: number;
  fleeX: number;
  fleeZ: number;
  glanceLeft: number;
  glanceX: number;
  glanceZ: number;
  talkingUntil: number;
}

export interface PlayerNotice {
  readonly x: number;
  readonly z: number;
  readonly speed: number;
  readonly driving: boolean;
}

interface PlanSpec {
  readonly neighborhood: NpcNeighborhood;
  readonly gender: NpcGender;
  readonly age: NpcAge;
  readonly role: NpcRole;
  readonly route: readonly RoutePoint[];
  readonly startIndex?: number;
  readonly dogBreed?: DogBreed;
  readonly pairedChild?: { readonly gender: NpcGender };
  readonly seedOffset: number;
}

function hashSeed(base: number, index: number): number {
  let h = (base ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function unit(seed: number): number {
  return (seed & 0xffff) / 0xffff;
}

export function pickVoicePersona(
  neighborhood: NpcNeighborhood,
  gender: NpcGender,
  age: NpcAge,
  role: NpcRole,
  seed: number,
): VoicePersona {
  if (age === 'small') return gender === 'man' ? 'kid-m' : 'kid-f';
  if (age === 'elder') return gender === 'man' ? 'elder-m' : 'elder-f';
  if (role === 'harbor' || (neighborhood === 'harbor' && gender === 'man')) return 'harbor';
  if (gender === 'woman') {
    if (age === 'young' || neighborhood === 'beach' || neighborhood === 'pier') return 'valley';
    return role === 'dog-walker' || neighborhood === 'park' || (seed & 4) === 0 ? 'warm' : 'valley';
  }
  if (neighborhood === 'beach' || neighborhood === 'pier' || (age === 'young' && (seed & 4) === 0)) return 'surfer';
  return 'casual';
}

export function npcSurfaceHeight(world: World, x: number, z: number, neighborhood: NpcNeighborhood): number {
  if (world.grocery) {
    const g = marketGrade(world.grocery, x, z);
    if (g > 0) return g;
  }
  if (neighborhood === 'pier') return NPC_ROSTER.pierSurfaceY;
  if (neighborhood === 'park') return NPC_ROSTER.parkSurfaceY;
  if (surfaceAt(world, x, z) === 'sand') return beachHeightAt(world, x, z) - NPC_ROSTER.beachSurfaceLift;
  const hit = nearestRoad(world.index, x, z, TOWN.sidewalkWidth + 10);
  if (hit && hit.road.kind === 'street') {
    const rise = clamp((hit.distance - (hit.road.halfWidth - 0.35)) / 0.7, 0, 1);
    return lerp(STREET_CROSSING.roadY, STREET_CROSSING.walkY, rise);
  }
  if (hit && hit.road.kind === 'pier') return NPC_ROSTER.pierSurfaceY;
  return groundHeight(world, x, z);
}

function pointClear(world: World, x: number, z: number, allowPier: boolean, allowRoadId?: string): boolean {
  const { minX, maxX, minZ, maxZ } = world.map.bounds;
  if (x < minX + 6 || x > maxX - 6 || z < minZ + 6 || z > maxZ - 6) return false;
  const shore = shoreAt(world.map, x);
  if (!allowPier && z > shore - 4) return false;
  for (const idx of blocksNear(world, x, z, NPC_ROSTER.blockMargin)) {
    const b = world.blocks[idx];
    if (!b) continue;
    if (x > b.minX - NPC_ROSTER.blockMargin && x < b.maxX + NPC_ROSTER.blockMargin
      && z > b.minZ - NPC_ROSTER.blockMargin && z < b.maxZ + NPC_ROSTER.blockMargin) {
      return false;
    }
  }
  for (const r of world.ramps) {
    if (Math.hypot(x - r.x, z - r.z) < Math.max(r.length, r.width) * 0.65 + NPC_ROSTER.rampMargin) return false;
  }
  for (const idx of obstaclesNear(world, x, z, 2)) {
    const obs = world.scenery.obstacles[idx];
    if (!obs) continue;
    if (obs.kind === 'signal-mast' || obs.kind === 'beach-sign') {
      if (Math.hypot(x - obs.x, z - obs.z) < 0.38 + NPC_ROSTER.obstacleMargin) return false;
      continue;
    }
    const b = obstacleBounds(obs);
    if (x > b.minX - NPC_ROSTER.obstacleMargin && x < b.maxX + NPC_ROSTER.obstacleMargin
      && z > b.minZ - NPC_ROSTER.obstacleMargin && z < b.maxZ + NPC_ROSTER.obstacleMargin) {
      return false;
    }
  }
  const near = nearestRoad(world.index, x, z, 18);
  if (near) {
    if (allowPier && near.road.kind === 'pier') return true;
    const minDist = near.road.id === allowRoadId
      ? near.road.halfWidth + NPC_ROSTER.roadClearMargin
      : near.road.halfWidth + NPC_ROSTER.crossRoadMargin;
    if (near.distance < minDist) return false;
  } else {
    const road = onAnyRoad(world.index, x, z, 0);
    if (road && (!allowPier || road.kind !== 'pier')) return false;
  }
  return true;
}

interface StripSample {
  readonly out: RoutePoint;
  readonly back: RoutePoint;
}

function longestRun<T>(items: readonly (T | null)[]): T[] {
  let best: T[] = [];
  let current: T[] = [];
  for (const item of items) {
    if (item === null) {
      current = [];
      continue;
    }
    current.push(item);
    if (current.length > best.length) best = [...current];
  }
  return best;
}

function sidewalkStrip(
  world: World,
  roadId: string,
  fromS: number,
  toS: number,
  side: 1 | -1,
  neighborhood: NpcNeighborhood,
): RoutePoint[] {
  const road: Road | undefined = world.roads.find((candidate) => candidate.id === roadId);
  if (!road) return [];
  const lo = clamp(Math.min(fromS, toS), 12, road.length - 12);
  const hi = clamp(Math.max(fromS, toS), 12, road.length - 12);
  if (hi - lo < 12) return [];
  const offset = side * (road.halfWidth + NPC_ROSTER.sidewalkInset);
  const lane = NPC_ROSTER.sidewalkLaneHalf;
  const steps = Math.max(4, Math.round((hi - lo) / 14));
  const samples: (StripSample | null)[] = [];
  for (let i = 0; i <= steps; i++) {
    const s = lerp(lo, hi, i / steps);
    const p = roadPointAt(road, s);
    const ox = p.x + p.nx * (offset + side * lane), oz = p.z + p.nz * (offset + side * lane);
    const ix = p.x + p.nx * (offset - side * lane), iz = p.z + p.nz * (offset - side * lane);
    samples.push(pointClear(world, ox, oz, false, roadId) && pointClear(world, ix, iz, false, roadId)
      ? {
        out: { x: ox, z: oz, y: npcSurfaceHeight(world, ox, oz, neighborhood) },
        back: { x: ix, z: iz, y: npcSurfaceHeight(world, ix, iz, neighborhood) },
      }
      : null);
  }
  const run = longestRun(samples);
  if (run.length < 2) return [];
  const loop = [...run.map((sample) => sample.out), ...run.map((sample) => sample.back).reverse()];
  return filletRoute(loop, 0.85, true);
}

function parkTrailRoute(world: World, trailIndex: number, fromV: number, toV: number, laneSign: 1 | -1): RoutePoint[] {
  const trail = world.trails[trailIndex];
  if (!trail) return [];
  const lo = clamp(Math.min(fromV, toV), -PARK_PATH.reach + 8, PARK_PATH.reach - 8);
  const hi = clamp(Math.max(fromV, toV), -PARK_PATH.reach + 8, PARK_PATH.reach - 8);
  const steps = Math.max(6, Math.round((hi - lo) / 12));
  const lane = NPC_ROSTER.parkLaneHalf * laneSign;
  const samples: (StripSample | null)[] = [];
  for (let i = 0; i <= steps; i++) {
    const v = lerp(lo, hi, i / steps);
    const cx = trail.at(v), cz = trail.z + v;
    const fx = cx + lane, bx = cx - lane;
    samples.push(pointClear(world, fx, cz, false) && pointClear(world, bx, cz, false)
      ? {
        out: { x: fx, z: cz, y: NPC_ROSTER.parkSurfaceY },
        back: { x: bx, z: cz, y: NPC_ROSTER.parkSurfaceY },
      }
      : null);
  }
  const run = longestRun(samples);
  if (run.length < 3) return [];
  return filletRoute([...run.map((sample) => sample.out), ...run.map((sample) => sample.back).reverse()], 0.95, true);
}

function beachStrip(world: World, x0: number, x1: number, shoreFraction: number): RoutePoint[] {
  const midX = (x0 + x1) / 2;
  const verge = sandStartAt(world, midX);
  const shore = Math.min(shoreAt(world.map, x0), shoreAt(world.map, midX), shoreAt(world.map, x1));
  const z = clamp(lerp(verge + 10, shore - 13, shoreFraction), verge + 8, shore - 11);
  const loop = buildStrollLoop(x0, z, x1, z, NPC_ROSTER.beachLaneHalf, 0);
  const valid = loop.filter((p) => surfaceAt(world, p.x, p.z) === 'sand' && pointClear(world, p.x, p.z, false));
  if (valid.length < loop.length * 0.85) return [];
  return valid.map((p) => ({ x: p.x, z: p.z, y: beachHeightAt(world, p.x, p.z) - NPC_ROSTER.beachSurfaceLift }));
}

function pierRoute(world: World, fromZ: number, toZ: number, pauseAtEnd: boolean): RoutePoint[] {
  const pier = world.roads.find((r) => r.kind === 'pier');
  if (!pier) return [];
  const cx = pier.samples[0]?.x ?? 700;
  const raw = buildStrollLoop(cx, fromZ, cx, toZ, NPC_ROSTER.pierLaneHalf, NPC_ROSTER.pierSurfaceY);
  if (raw.length < 8 || !raw.every((p) => pointClear(world, p.x, p.z, true))) return [];
  if (!pauseAtEnd) return raw;
  return raw.map((p, i) => (i === 1 ? { ...p, pause: NPC_ROSTER.pierPauseSeconds } : p));
}

function groceryApronRoute(world: World): RoutePoint[] {
  const g = world.grocery;
  if (!g) return [];
  const z = g.store.apron.maxZ - 1.25;
  const ax = g.store.apron.minX + 6;
  const bx = g.store.apron.maxX - 6;
  const loop = buildStrollLoop(ax, z, bx, z, 0.58, g.lotY);
  return loop
    .filter((p) => pointClear(world, p.x, p.z, false))
    .map((p) => ({ ...p, y: marketGrade(g, p.x, p.z) || NPC_ROSTER.parkSurfaceY }));
}

function makeSpecs(world: World): PlanSpec[] {
  const specs: PlanSpec[] = [];
  const push = (spec: PlanSpec): void => {
    if (spec.route.length >= 4) specs.push(spec);
  };

  const mainWestNear = sidewalkStrip(world, 'avenue-0', 222, 378, -1, 'downtown');
  const mainEastNear = sidewalkStrip(world, 'avenue-0', 222, 378, 1, 'downtown');
  const mainWestMid = sidewalkStrip(world, 'avenue-0', 424, 578, -1, 'downtown');
  const mainEastMid = sidewalkStrip(world, 'avenue-0', 424, 578, 1, 'downtown');
  const surfriderNorth = sidewalkStrip(world, 'street-320', 424, 578, -1, 'downtown');
  const surfriderSouth = sidewalkStrip(world, 'street-320', 224, 378, 1, 'downtown');
  const colonyNorth = sidewalkStrip(world, 'street-120', 224, 378, -1, 'downtown');
  const colonySouth = sidewalkStrip(world, 'street-120', 424, 578, 1, 'downtown');
  const sunsetWalk = sidewalkStrip(world, 'street--80', 224, 378, 1, 'downtown');
  const webbWalk = sidewalkStrip(world, 'avenue--200', 224, 378, 1, 'downtown');
  const civicWalk = sidewalkStrip(world, 'avenue-200', 224, 378, -1, 'downtown');
  const groceryWalk = groceryApronRoute(world);

  push({ neighborhood: 'downtown', gender: 'woman', age: 'adult', role: 'dog-walker', dogBreed: 'golden', route: mainEastNear, startIndex: 28, seedOffset: 101 });
  push({ neighborhood: 'downtown', gender: 'man', age: 'elder', role: 'elder-cane', route: mainWestNear, startIndex: 12, seedOffset: 102 });
  push({ neighborhood: 'downtown', gender: 'woman', age: 'adult', role: 'stroller', pairedChild: { gender: 'woman' }, route: mainWestNear, startIndex: 28, seedOffset: 103 });
  push({ neighborhood: 'downtown', gender: 'man', age: 'adult', role: 'commuter', route: mainEastNear, startIndex: 11, seedOffset: 105 });
  push({ neighborhood: 'downtown', gender: 'woman', age: 'young', role: 'jogger', route: mainEastNear, startIndex: 26, seedOffset: 106 });
  push({ neighborhood: 'downtown', gender: 'man', age: 'adult', role: 'dog-walker', dogBreed: 'corgi', route: mainWestNear, startIndex: 10, seedOffset: 107 });
  push({ neighborhood: 'downtown', gender: 'woman', age: 'elder', role: 'elder-cane', route: mainEastNear, startIndex: 13, seedOffset: 123 });
  push({ neighborhood: 'downtown', gender: 'man', age: 'young', role: 'stroller', route: mainWestNear, startIndex: 26, seedOffset: 124 });
  push({ neighborhood: 'downtown', gender: 'woman', age: 'elder', role: 'elder-cane', route: mainWestMid, startIndex: 8, seedOffset: 108 });
  push({ neighborhood: 'downtown', gender: 'man', age: 'adult', role: 'dog-walker', dogBreed: 'terrier', route: mainEastMid, startIndex: 12, seedOffset: 109 });
  push({ neighborhood: 'downtown', gender: 'man', age: 'adult', role: 'stroller', pairedChild: { gender: 'man' }, route: surfriderNorth, startIndex: 1, seedOffset: 110 });
  push({ neighborhood: 'downtown', gender: 'woman', age: 'young', role: 'stroller', route: surfriderSouth, startIndex: 3, seedOffset: 112 });
  push({ neighborhood: 'downtown', gender: 'man', age: 'young', role: 'jogger', route: surfriderSouth, startIndex: 9, seedOffset: 113 });
  push({ neighborhood: 'downtown', gender: 'woman', age: 'adult', role: 'dog-walker', dogBreed: 'terrier', route: colonyNorth, startIndex: 2, seedOffset: 114 });
  push({ neighborhood: 'downtown', gender: 'man', age: 'elder', role: 'stroller', route: colonySouth, startIndex: 4, seedOffset: 115 });
  push({ neighborhood: 'downtown', gender: 'woman', age: 'adult', role: 'commuter', route: sunsetWalk, startIndex: 1, seedOffset: 116 });
  push({ neighborhood: 'downtown', gender: 'man', age: 'adult', role: 'commuter', route: sunsetWalk, startIndex: 8, seedOffset: 117 });
  push({ neighborhood: 'downtown', gender: 'woman', age: 'elder', role: 'stroller', route: webbWalk, startIndex: 2, seedOffset: 118 });
  push({ neighborhood: 'downtown', gender: 'man', age: 'adult', role: 'dog-walker', dogBreed: 'lab', route: civicWalk, startIndex: 3, seedOffset: 119 });
  push({ neighborhood: 'downtown', gender: 'woman', age: 'adult', role: 'stroller', pairedChild: { gender: 'man' }, route: groceryWalk, startIndex: 1, seedOffset: 120 });
  push({ neighborhood: 'downtown', gender: 'man', age: 'elder', role: 'elder-cane', route: groceryWalk, startIndex: 7, seedOffset: 122 });

  const civicTrailA = parkTrailRoute(world, 0, -72, 72, 1);
  const civicTrailB = parkTrailRoute(world, 0, -56, 62, -1);
  const westTrailA = parkTrailRoute(world, 1, -72, 72, 1);
  const westTrailB = parkTrailRoute(world, 1, -54, 60, -1);

  push({ neighborhood: 'park', gender: 'woman', age: 'adult', role: 'dog-walker', dogBreed: 'golden', route: civicTrailA, startIndex: 1, seedOffset: 201 });
  push({ neighborhood: 'park', gender: 'man', age: 'young', role: 'jogger', route: civicTrailA, startIndex: 8, seedOffset: 202 });
  push({ neighborhood: 'park', gender: 'woman', age: 'elder', role: 'elder-cane', route: civicTrailB, startIndex: 2, seedOffset: 203 });
  push({ neighborhood: 'park', gender: 'man', age: 'adult', role: 'stroller', pairedChild: { gender: 'woman' }, route: civicTrailB, startIndex: 9, seedOffset: 204 });
  push({ neighborhood: 'park', gender: 'man', age: 'adult', role: 'dog-walker', dogBreed: 'husky', route: civicTrailA, startIndex: 15, seedOffset: 206 });
  push({ neighborhood: 'park', gender: 'woman', age: 'young', role: 'jogger', route: westTrailA, startIndex: 1, seedOffset: 207 });
  push({ neighborhood: 'park', gender: 'man', age: 'elder', role: 'dog-walker', dogBreed: 'corgi', route: westTrailA, startIndex: 7, seedOffset: 208 });
  push({ neighborhood: 'park', gender: 'woman', age: 'adult', role: 'stroller', pairedChild: { gender: 'man' }, route: westTrailB, startIndex: 3, seedOffset: 209 });
  push({ neighborhood: 'park', gender: 'man', age: 'adult', role: 'dog-walker', dogBreed: 'lab', route: westTrailB, startIndex: 11, seedOffset: 211 });
  push({ neighborhood: 'park', gender: 'woman', age: 'elder', role: 'stroller', route: westTrailA, startIndex: 14, seedOffset: 212 });

  const beachWest = beachStrip(world, -420, -320, 0.44);
  const beachMidA = beachStrip(world, 55, 165, 0.42);
  const beachMidB = beachStrip(world, 175, 285, 0.5);
  const beachEast = beachStrip(world, 430, 560, 0.45);
  const beachFarEast = beachStrip(world, 845, 985, 0.46);

  push({ neighborhood: 'beach', gender: 'man', age: 'young', role: 'beach', route: beachMidA, startIndex: 0, seedOffset: 301 });
  push({ neighborhood: 'beach', gender: 'woman', age: 'young', role: 'jogger', route: beachMidA, startIndex: 6, seedOffset: 302 });
  push({ neighborhood: 'beach', gender: 'woman', age: 'adult', role: 'dog-walker', dogBreed: 'golden', route: beachMidB, startIndex: 1, seedOffset: 303 });
  push({ neighborhood: 'beach', gender: 'man', age: 'adult', role: 'beach', pairedChild: { gender: 'man' }, route: beachMidB, startIndex: 8, seedOffset: 304 });
  push({ neighborhood: 'beach', gender: 'woman', age: 'young', role: 'beach', route: beachWest, startIndex: 1, seedOffset: 306 });
  push({ neighborhood: 'beach', gender: 'man', age: 'adult', role: 'dog-walker', dogBreed: 'lab', route: beachWest, startIndex: 7, seedOffset: 307 });
  push({ neighborhood: 'beach', gender: 'man', age: 'young', role: 'jogger', route: beachEast, startIndex: 2, seedOffset: 308 });
  push({ neighborhood: 'beach', gender: 'woman', age: 'elder', role: 'beach', route: beachEast, startIndex: 8, seedOffset: 309 });
  push({ neighborhood: 'beach', gender: 'man', age: 'young', role: 'beach', route: beachFarEast, startIndex: 1, seedOffset: 310 });
  push({ neighborhood: 'beach', gender: 'woman', age: 'adult', role: 'beach', pairedChild: { gender: 'woman' }, route: beachFarEast, startIndex: 7, seedOffset: 311 });

  const pierNear = pierRoute(world, 548, 668, true);
  const pierFar = pierRoute(world, 650, 774, true);

  push({ neighborhood: 'pier', gender: 'woman', age: 'young', role: 'sightseer', route: pierNear, startIndex: 0, seedOffset: 401 });
  push({ neighborhood: 'pier', gender: 'man', age: 'elder', role: 'sightseer', route: pierNear, startIndex: 6, seedOffset: 402 });
  push({ neighborhood: 'pier', gender: 'woman', age: 'adult', role: 'dog-walker', dogBreed: 'terrier', route: pierNear, startIndex: 10, seedOffset: 403 });
  push({ neighborhood: 'pier', gender: 'man', age: 'young', role: 'beach', route: pierFar, startIndex: 1, seedOffset: 404 });
  push({ neighborhood: 'pier', gender: 'woman', age: 'elder', role: 'stroller', pairedChild: { gender: 'woman' }, route: pierFar, startIndex: 6, seedOffset: 405 });
  push({ neighborhood: 'pier', gender: 'man', age: 'adult', role: 'sightseer', route: pierFar, startIndex: 10, seedOffset: 407 });

  const crossCreek = sidewalkStrip(world, 'avenue--400', 224, 378, 1, 'residential');
  const topanga = sidewalkStrip(world, 'street--280', 224, 378, -1, 'residential');
  const canyonCrest = sidewalkStrip(world, 'street--480', 224, 378, 1, 'residential');
  const rambla = sidewalkStrip(world, 'avenue-400', 224, 378, -1, 'residential');
  const colonyPch = sidewalkStrip(world, 'coast-loop', 320, 620, -1, 'residential');

  push({ neighborhood: 'residential', gender: 'woman', age: 'adult', role: 'dog-walker', dogBreed: 'husky', route: crossCreek, startIndex: 1, seedOffset: 501 });
  push({ neighborhood: 'residential', gender: 'man', age: 'elder', role: 'elder-cane', route: crossCreek, startIndex: 7, seedOffset: 502 });
  push({ neighborhood: 'residential', gender: 'woman', age: 'young', role: 'jogger', route: topanga, startIndex: 2, seedOffset: 503 });
  push({ neighborhood: 'residential', gender: 'man', age: 'adult', role: 'dog-walker', dogBreed: 'corgi', route: topanga, startIndex: 8, seedOffset: 504 });
  push({ neighborhood: 'residential', gender: 'woman', age: 'adult', role: 'stroller', pairedChild: { gender: 'man' }, route: canyonCrest, startIndex: 1, seedOffset: 505 });
  push({ neighborhood: 'residential', gender: 'man', age: 'young', role: 'jogger', route: canyonCrest, startIndex: 7, seedOffset: 507 });
  push({ neighborhood: 'residential', gender: 'woman', age: 'elder', role: 'dog-walker', dogBreed: 'terrier', route: rambla, startIndex: 2, seedOffset: 508 });
  push({ neighborhood: 'residential', gender: 'man', age: 'adult', role: 'stroller', route: rambla, startIndex: 8, seedOffset: 509 });
  push({ neighborhood: 'residential', gender: 'woman', age: 'adult', role: 'dog-walker', dogBreed: 'golden', route: colonyPch, startIndex: 2, seedOffset: 510 });
  push({ neighborhood: 'residential', gender: 'man', age: 'elder', role: 'stroller', route: colonyPch, startIndex: 9, seedOffset: 511 });

  const harborNear = sidewalkStrip(world, 'harbor', 60, 290, -1, 'harbor');
  const harborMid = sidewalkStrip(world, 'harbor', 320, 560, 1, 'harbor');
  const harborFar = sidewalkStrip(world, 'harbor', 660, 910, -1, 'harbor');

  push({ neighborhood: 'harbor', gender: 'man', age: 'adult', role: 'harbor', route: harborNear, startIndex: 1, seedOffset: 601 });
  push({ neighborhood: 'harbor', gender: 'woman', age: 'adult', role: 'harbor', route: harborNear, startIndex: 7, seedOffset: 602 });
  push({ neighborhood: 'harbor', gender: 'man', age: 'elder', role: 'harbor', route: harborMid, startIndex: 2, seedOffset: 603 });
  push({ neighborhood: 'harbor', gender: 'man', age: 'young', role: 'jogger', route: harborMid, startIndex: 8, seedOffset: 604 });
  push({ neighborhood: 'harbor', gender: 'woman', age: 'adult', role: 'dog-walker', dogBreed: 'lab', route: harborFar, startIndex: 1, seedOffset: 605 });
  push({ neighborhood: 'harbor', gender: 'man', age: 'adult', role: 'harbor', route: harborFar, startIndex: 7, seedOffset: 606 });

  return specs;
}

function cruiseSpeedFor(age: NpcAge, role: NpcRole, seed: number): number {
  const u = unit(seed >>> 4);
  if (role === 'jogger') return lerp(NPC_ROSTER.speedJog[0], NPC_ROSTER.speedJog[1], u);
  if (age === 'elder') return lerp(NPC_ROSTER.speedElder[0], NPC_ROSTER.speedElder[1], u);
  if (age === 'small') return lerp(NPC_ROSTER.speedSmall[0], NPC_ROSTER.speedSmall[1], u);
  if (age === 'young') return lerp(NPC_ROSTER.speedYoung[0], NPC_ROSTER.speedYoung[1], u);
  return lerp(NPC_ROSTER.speedWalk[0], NPC_ROSTER.speedWalk[1], u);
}

function maxTurnFor(age: NpcAge, role: NpcRole): number {
  if (role === 'jogger') return NPC_MOTION.jogMaxTurnRate;
  if (age === 'elder') return NPC_MOTION.elderMaxTurnRate;
  return NPC_MOTION.maxTurnRate;
}

export function createNeighborhoodNpcs(world: World): NeighborhoodNpc[] {
  const specs = makeSpecs(world);
  const npcs: NeighborhoodNpc[] = [];
  for (const spec of specs) {
    const id = npcs.length;
    const rawSeed = hashSeed(world.map.seed ^ 0x4e5043, spec.seedOffset);
    const seed = (rawSeed & ~1) | (spec.gender === 'woman' ? 1 : 0);
    const startIdx = (spec.startIndex ?? 0) % spec.route.length;
    const nextIdx = (startIdx + 1) % spec.route.length;
    const start = spec.route[startIdx] ?? spec.route[0];
    const next = spec.route[nextIdx] ?? start;
    if (!start || !next) continue;
    const yaw = Math.atan2(next.x - start.x, next.z - start.z);
    const y = start.y ?? npcSurfaceHeight(world, start.x, start.z, spec.neighborhood);
    const cruiseSpeed = cruiseSpeedFor(spec.age, spec.role, seed);
    let dog: DogCompanion | null = null;
    if (spec.dogBreed) {
      const leashSide: 1 | -1 = -1;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const rx = fz, rz = -fx;
      const dx = start.x + fx * NPC_ROSTER.dogAhead + rx * leashSide * NPC_ROSTER.dogSide;
      const dz = start.z + fz * NPC_ROSTER.dogAhead + rz * leashSide * NPC_ROSTER.dogSide;
      dog = {
        breed: spec.dogBreed,
        seed: hashSeed(seed, 31),
        leashSide,
        x: dx,
        y: npcSurfaceHeight(world, dx, dz, spec.neighborhood) + NPC_ROSTER.dogGroundLift,
        z: dz,
        yaw,
        speed: cruiseSpeed,
        turnRate: 0,
        stride: unit(seed >>> 12) * 4,
        wagPhase: unit(seed >>> 8) * Math.PI * 2,
        sitting: 0,
        barkUntil: -1,
      };
    }
    const npc: NeighborhoodNpc = {
      id,
      seed,
      neighborhood: spec.neighborhood,
      gender: spec.gender,
      age: spec.age,
      role: spec.role,
      voice: pickVoicePersona(spec.neighborhood, spec.gender, spec.age, spec.role, seed),
      route: spec.route,
      cruiseSpeed,
      maxTurnRate: maxTurnFor(spec.age, spec.role),
      companionOf: null,
      companionSide: 1,
      dog,
      x: start.x,
      y,
      z: start.z,
      yaw,
      speed: cruiseSpeed * 0.65,
      turnRate: 0,
      stride: unit(seed >>> 2) * 8,
      walking: true,
      waiting: false,
      down: 0,
      grace: 0,
      vx: 0,
      vz: 0,
      next: nextIdx,
      pauseLeft: 0,
      fleeLeft: 0,
      fleeX: 0,
      fleeZ: 0,
      glanceLeft: 0,
      glanceX: 0,
      glanceZ: 0,
      talkingUntil: -1,
    };
    npcs.push(npc);
    if (spec.pairedChild) {
      const childId = npcs.length;
      const childRaw = hashSeed(world.map.seed ^ 0x6b6964, spec.seedOffset * 13 + 7);
      const childSeed = (childRaw & ~1) | (spec.pairedChild.gender === 'woman' ? 1 : 0);
      const side: 1 | -1 = (childSeed & 8) === 0 ? 1 : -1;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const rx = fz, rz = -fx;
      const cx = start.x + fx * NPC_ROSTER.companionAhead + rx * side * NPC_ROSTER.companionSide;
      const cz = start.z + fz * NPC_ROSTER.companionAhead + rz * side * NPC_ROSTER.companionSide;
      npcs.push({
        id: childId,
        seed: childSeed,
        neighborhood: spec.neighborhood,
        gender: spec.pairedChild.gender,
        age: 'small',
        role: spec.neighborhood === 'beach' ? 'beach' : 'stroller',
        voice: pickVoicePersona(spec.neighborhood, spec.pairedChild.gender, 'small', 'stroller', childSeed),
        route: spec.route,
        cruiseSpeed: cruiseSpeed * 1.06,
        maxTurnRate: NPC_ROSTER.companionTurnRate,
        companionOf: id,
        companionSide: side,
        dog: null,
        x: cx,
        y: npcSurfaceHeight(world, cx, cz, spec.neighborhood),
        z: cz,
        yaw,
        speed: cruiseSpeed * 0.65,
        turnRate: 0,
        stride: unit(childSeed >>> 3) * 6,
        walking: true,
        waiting: false,
        down: 0,
        grace: 0,
        vx: 0,
        vz: 0,
        next: nextIdx,
        pauseLeft: 0,
        fleeLeft: 0,
        fleeX: 0,
        fleeZ: 0,
        glanceLeft: 0,
        glanceX: 0,
        glanceZ: 0,
        talkingUntil: -1,
      });
    }
  }
  return npcs;
}

function stepDog(dog: DogCompanion, owner: NeighborhoodNpc, world: World, seconds: number, dt: number): void {
  const fx = Math.sin(owner.yaw), fz = Math.cos(owner.yaw);
  const rx = fz, rz = -fx;
  const ownerMoving = owner.speed > NPC_MOTION.walkSpeedFloor && owner.down <= 0;
  const weave = ownerMoving ? Math.sin(seconds * NPC_ROSTER.dogWeaveFreq + dog.wagPhase) * NPC_ROSTER.dogWeaveAmp : 0;
  const ahead = ownerMoving ? NPC_ROSTER.dogAhead : NPC_ROSTER.dogAhead * 0.72;
  const targetX = owner.x + fx * ahead + rx * (dog.leashSide * NPC_ROSTER.dogSide + weave);
  const targetZ = owner.z + fz * ahead + rz * (dog.leashSide * NPC_ROSTER.dogSide + weave);
  const distToGoal = Math.hypot(targetX - dog.x, targetZ - dog.z);
  const sittingTarget = !ownerMoving && distToGoal < 0.35 ? 1 : 0;
  dog.sitting = damp(dog.sitting, sittingTarget, NPC_ROSTER.dogSitRate, dt);
  if (sittingTarget > 0.5 && distToGoal < 0.25) {
    dog.speed = Math.max(0, dog.speed - NPC_MOTION.decel * dt);
    const turned = steerTowardsYaw(dog.yaw, dog.turnRate, owner.yaw, NPC_ROSTER.dogTurnRate * 0.7, dt);
    dog.yaw = turned.yaw;
    dog.turnRate = turned.turnRate;
  } else {
    const cruise = Math.max(owner.cruiseSpeed * NPC_ROSTER.dogCruiseFactor, owner.speed * 1.15 + distToGoal * 0.9);
    stepNaturalSteer(
      {
        get x() { return dog.x; }, set x(v) { dog.x = v; },
        get z() { return dog.z; }, set z(v) { dog.z = v; },
        get yaw() { return dog.yaw; }, set yaw(v) { dog.yaw = v; },
        get speed() { return dog.speed; }, set speed(v) { dog.speed = v; },
        get turnRate() { return dog.turnRate; }, set turnRate(v) { dog.turnRate = v; },
        get stride() { return dog.stride; }, set stride(v) { dog.stride = v; },
        walking: true,
        waiting: false,
      },
      {
        targetX,
        targetZ,
        cruiseSpeed: Math.min(cruise, NPC_ROSTER.speedFlee * 1.15),
        stopping: !ownerMoving,
        maxTurnRate: NPC_ROSTER.dogTurnRate,
      },
      dt,
    );
  }
  const lx = dog.x - owner.x, lz = dog.z - owner.z;
  const leashDist = Math.hypot(lx, lz);
  if (leashDist > NPC_ROSTER.dogMaxLeash) {
    const pull = NPC_ROSTER.dogMaxLeash / leashDist;
    dog.x = owner.x + lx * pull;
    dog.z = owner.z + lz * pull;
  }
  dog.y = npcSurfaceHeight(world, dog.x, dog.z, owner.neighborhood) + NPC_ROSTER.dogGroundLift;
  dog.wagPhase += (4.5 + dog.speed * 2.6 + (seconds < dog.barkUntil ? 6 : 0)) * dt;
}

export function alertNeighborhoodNpcs(
  npcs: readonly NeighborhoodNpc[],
  x: number,
  z: number,
  kind: 'panic' | 'horn',
): NeighborhoodNpc[] {
  const radius = kind === 'panic' ? NPC_ROSTER.fleeRadius : NPC_ROSTER.hornRadius;
  const r2 = radius * radius;
  const affected: NeighborhoodNpc[] = [];
  for (const npc of npcs) {
    const dx = npc.x - x, dz = npc.z - z;
    if (dx * dx + dz * dz > r2) continue;
    affected.push(npc);
    if (kind === 'panic') {
      npc.fleeLeft = NPC_ROSTER.fleeSeconds;
      npc.fleeX = x;
      npc.fleeZ = z;
      npc.pauseLeft = 0;
    } else {
      npc.glanceLeft = NPC_ROSTER.hornGlanceSeconds;
      npc.glanceX = x;
      npc.glanceZ = z;
    }
  }
  return affected;
}

export function stepNeighborhoodNpcs(
  npcs: readonly NeighborhoodNpc[],
  world: World,
  seconds: number,
  dt: number,
  player?: PlayerNotice,
): void {
  for (const npc of npcs) {
    if (stepPedestrianFall(npc, dt)) {
      if (npc.dog) stepDog(npc.dog, npc, world, seconds, dt);
      continue;
    }
    npc.talking = seconds < npc.talkingUntil ? 1 : 0;
    npc.fleeLeft = Math.max(0, npc.fleeLeft - dt);
    npc.glanceLeft = Math.max(0, npc.glanceLeft - dt);
    npc.lookYaw = undefined;

    if (npc.glanceLeft > 0) {
      npc.lookYaw = Math.atan2(npc.glanceX - npc.x, npc.glanceZ - npc.z);
    } else if (player) {
      const pdx = player.x - npc.x, pdz = player.z - npc.z;
      const pDist = Math.hypot(pdx, pdz);
      if (pDist < NPC_ROSTER.playerLookRadius && pDist > 0.35) {
        const toPlayer = Math.atan2(pdx, pdz);
        if (Math.abs(wrapAngle(toPlayer - npc.yaw)) < 1.35 || seconds < npc.talkingUntil) {
          npc.lookYaw = toPlayer;
        }
      }
    }

    if (npc.fleeLeft > 0) {
      const awayX = npc.x - npc.fleeX, awayZ = npc.z - npc.fleeZ;
      const len = Math.hypot(awayX, awayZ) || 1;
      const goalX = npc.x + (awayX / len) * 12;
      const goalZ = npc.z + (awayZ / len) * 12;
      const fleeSpeed = npc.age === 'elder' ? NPC_ROSTER.speedWalk[1] * 1.25 : NPC_ROSTER.speedFlee;
      stepNaturalSteer(npc, {
        targetX: goalX,
        targetZ: goalZ,
        cruiseSpeed: fleeSpeed,
        stopping: false,
        maxTurnRate: NPC_MOTION.jogMaxTurnRate,
      }, dt);
      npc.y = npcSurfaceHeight(world, npc.x, npc.z, npc.neighborhood);
      if (npc.dog) stepDog(npc.dog, npc, world, seconds, dt);
      continue;
    }

    const parent = npc.companionOf !== null ? npcs[npc.companionOf] : undefined;
    if (parent && parent.down <= 0) {
      const fx = Math.sin(parent.yaw), fz = Math.cos(parent.yaw);
      const rx = fz, rz = -fx;
      const targetX = parent.x + fx * NPC_ROSTER.companionAhead + rx * npc.companionSide * NPC_ROSTER.companionSide;
      const targetZ = parent.z + fz * NPC_ROSTER.companionAhead + rz * npc.companionSide * NPC_ROSTER.companionSide;
      const dist = Math.hypot(targetX - npc.x, targetZ - npc.z);
      const parentStopped = !parent.walking && parent.speed < NPC_MOTION.walkSpeedFloor;
      if (parentStopped && dist < 0.32) {
        npc.speed = Math.max(0, npc.speed - NPC_MOTION.decel * dt);
        const turned = steerTowardsYaw(npc.yaw, npc.turnRate, parent.yaw, npc.maxTurnRate, dt);
        npc.yaw = turned.yaw;
        npc.turnRate = turned.turnRate;
        const pivoting = Math.abs(npc.turnRate) > NPC_MOTION.pivotTurnThreshold;
        if (pivoting) npc.stride += Math.abs(npc.turnRate) * NPC_MOTION.pivotStepPerRad * dt;
        npc.walking = pivoting;
        npc.waiting = !pivoting;
      } else {
        const pace = clamp(parent.speed + dist * 0.75, 0.45, Math.max(parent.cruiseSpeed * 1.28, npc.cruiseSpeed));
        stepNaturalSteer(npc, {
          targetX,
          targetZ,
          cruiseSpeed: pace,
          stopping: parentStopped,
          maxTurnRate: npc.maxTurnRate,
        }, dt);
      }
      npc.y = npcSurfaceHeight(world, npc.x, npc.z, npc.neighborhood);
      continue;
    }

    const goal = npc.route[npc.next];
    if (!goal) continue;
    if (npc.pauseLeft > 0) {
      npc.pauseLeft = Math.max(0, npc.pauseLeft - dt);
      npc.speed = Math.max(0, npc.speed - NPC_MOTION.decel * dt);
      const nextGoal = npc.route[(npc.next + 1) % npc.route.length];
      const lookX = npc.lookYaw !== undefined ? Math.sin(npc.lookYaw) : nextGoal ? nextGoal.x - npc.x : Math.sin(npc.yaw);
      const lookZ = npc.lookYaw !== undefined ? Math.cos(npc.lookYaw) : nextGoal ? nextGoal.z - npc.z : Math.cos(npc.yaw);
      const desired = Math.atan2(lookX, lookZ);
      const turned = steerTowardsYaw(npc.yaw, npc.turnRate, desired, npc.maxTurnRate * 0.72, dt);
      npc.yaw = turned.yaw;
      npc.turnRate = turned.turnRate;
      const pivoting = Math.abs(npc.turnRate) > NPC_MOTION.pivotTurnThreshold;
      if (pivoting) npc.stride += Math.abs(npc.turnRate) * NPC_MOTION.pivotStepPerRad * dt;
      npc.walking = pivoting;
      npc.waiting = !pivoting;
      if (npc.pauseLeft === 0) npc.next = (npc.next + 1) % npc.route.length;
      if (npc.dog) stepDog(npc.dog, npc, world, seconds, dt);
      continue;
    }

    let cruise = npc.cruiseSpeed;
    if (player && !player.driving && npc.role !== 'jogger') {
      const pDist = Math.hypot(player.x - npc.x, player.z - npc.z);
      if (pDist < NPC_ROSTER.playerGreetSlowRadius && seconds < npc.talkingUntil) {
        cruise *= 0.45;
      }
    }
    const res = stepNaturalSteer(npc, {
      targetX: goal.x,
      targetZ: goal.z,
      cruiseSpeed: cruise,
      stopping: Boolean(goal.pause),
      maxTurnRate: npc.maxTurnRate,
      reach: routeReach(npc.route, npc.next),
    }, dt);
    npc.y = npcSurfaceHeight(world, npc.x, npc.z, npc.neighborhood);
    if (res.arrived) {
      if (goal.pause && goal.pause > 0) {
        npc.pauseLeft = goal.pause;
      } else {
        npc.next = (npc.next + 1) % npc.route.length;
      }
    }
    if (npc.dog) stepDog(npc.dog, npc, world, seconds, dt);
  }
}
