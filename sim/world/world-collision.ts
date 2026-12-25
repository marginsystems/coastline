import { fallenBarrelBounds } from './beach-barrels.ts';
import { beachSignBoxes, beachSignFootprint, SIGN_FALL } from './beach-signs.ts';
import { blockSolidsFor, pushOutOfStructures } from './building-colliders.ts';
import { DETACHED } from './detached.ts';
import { pushOutOfDoors } from './doors.ts';
import { fallenHydrantBounds } from './hydrant-fall.ts';
import { pushOutOfInteriorGlass } from './interior-glass.ts';
import { looseShapes, type Knockable } from './loose-props.ts';
import { MALIBU_OVERPASS } from './malibu.ts';
import { horizontalFootprint, type OrientedBox } from './oriented-box.ts';
import {
  circleInsideBounds,
  circleOutOfBox,
  circleOutOfMound,
  pushFromOverlap,
  pushOutOfObstacle,
  pushOutOfOrientedBox,
  type Push,
} from './push-geometry.ts';
import { passesUnder } from './roll-over.ts';
import type { StreetObstacle } from './street-scenery.ts';
import { TOWN_LAMPS } from './town-fixtures.ts';
import { SIGNAL_MAST, signalBoxes } from './traffic-signals.ts';
import { hullReach, obbOverlap, type Footprint } from './vehicle-contact.ts';
import { interiorRoomFor, isDoorSkipped } from './world-doors.ts';
import { blockCellKey, OBSTACLE_GRID, WORLD_CELL_METRES } from './world-grid.ts';
import type { Block, World } from './world.ts';

export { blockCellKey, OBSTACLE_GRID, WORLD_CELL_METRES } from './world-grid.ts';

export function* releasedNear(world: World, x: number, z: number, radius: number) {
  const reach = radius + DETACHED.reach;
  for (const prop of world.released.values()) {
    const m = world.looseMotions.get(prop);
    if (m && Math.abs(x - m.x) <= reach && Math.abs(z - m.z) <= reach) yield prop;
  }
}

let seenIndices = new Uint32Array(0);
let visitId = 0;

function beginCellVisit(capacity: number): number {
  if (capacity > seenIndices.length) seenIndices = new Uint32Array(capacity);
  visitId = (visitId + 1) >>> 0;
  if (visitId === 0) {
    seenIndices.fill(0);
    visitId = 1;
  }
  return visitId;
}

const REACH = { slack: 0.01, spotStride: 3, boundsStride: 4 } as const;

interface CollisionReach {
  readonly blocks: World['blocks'];
  readonly blockCount: number;
  readonly blockBounds: Float64Array;
  readonly obstacles: World['scenery']['obstacles'];
  readonly obstacleCount: number;
  readonly obstacleSpots: Float64Array;
}

const reachByWorld = new WeakMap<World, CollisionReach>();

function obstacleReach(obstacle: StreetObstacle): number {
  if (obstacle.kind === 'beach-sign') return SIGN_FALL.reach;
  if (obstacle.kind === 'signal-mast') return SIGNAL_MAST.fallReach;
  if ('radius' in obstacle) return obstacle.radius;
  const span = obstacle.halfWidth + obstacle.halfLength;
  return obstacle.kind === 'loose' ? Math.max(span, obstacle.sweepRadius ?? 0) : span;
}

function collisionReach(world: World): CollisionReach {
  const cached = reachByWorld.get(world);
  const { blocks } = world, { obstacles } = world.scenery;
  if (cached && cached.blocks === blocks && cached.blockCount === blocks.length &&
    cached.obstacles === obstacles && cached.obstacleCount === obstacles.length) return cached;
  const obstacleSpots = new Float64Array(obstacles.length * REACH.spotStride);
  for (const [i, obstacle] of obstacles.entries()) {
    obstacleSpots.set([obstacle.x, obstacle.z, obstacleReach(obstacle) + REACH.slack], i * REACH.spotStride);
  }
  const reach = {
    blocks, blockCount: blocks.length, blockBounds: new Float64Array(blocks.length * REACH.boundsStride).fill(NaN),
    obstacles, obstacleCount: obstacles.length, obstacleSpots,
  };
  reachByWorld.set(world, reach);
  return reach;
}

interface Probe {
  readonly world: World;
  readonly reach: CollisionReach;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly extent: number;
  readonly bottom: number;
  readonly height: number;
  readonly body: Footprint | undefined;
  readonly ignore: StreetObstacle | undefined;
  readonly counts: ((push: Push) => boolean) | undefined;
  best: Push | null;
}

type Bounds = Pick<Block, 'minX' | 'maxX' | 'minZ' | 'maxZ'>;

function consider(probe: Probe, push: Push | null): void {
  if (push && (!probe.best || push.depth > probe.best.depth) && (!probe.counts || probe.counts(push))) probe.best = push;
}

function pushOutOfBounds({ x, z, extent, radius, body }: Probe, bounds: Bounds): Push | null {
  if (x + extent < bounds.minX || x - extent > bounds.maxX || z + extent < bounds.minZ || z - extent > bounds.maxZ) return null;
  if (!body) return circleOutOfBox(bounds, x, z, radius);
  return pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength,
    (bounds.minX + bounds.maxX) / 2, (bounds.minZ + bounds.maxZ) / 2, 0, (bounds.maxX - bounds.minX) / 2, (bounds.maxZ - bounds.minZ) / 2));
}

function measureBlock(world: World, block: Block, out: Float64Array, at: number): void {
  let { minX, maxX, minZ, maxZ } = block;
  const interior = interiorRoomFor(world, block);
  if (interior || world.structures.towers.upperSolids.has(block)) {
    const cover = (part: Bounds): void => {
      minX = Math.min(minX, part.minX); maxX = Math.max(maxX, part.maxX);
      minZ = Math.min(minZ, part.minZ); maxZ = Math.max(maxZ, part.maxZ);
    };
    for (const solid of blockSolidsFor(block, interior, world.structures)) cover(solid);
    for (const pane of world.storefronts.get(block)?.panes ?? []) cover(pane);
  }
  out[at] = minX; out[at + 1] = maxX; out[at + 2] = minZ; out[at + 3] = maxZ;
}

export function blockOutOfReach(world: World, i: number, block: Block, x: number, z: number, extent: number): boolean {
  const bounds = collisionReach(world).blockBounds, at = i * REACH.boundsStride;
  if (Number.isNaN(bounds[at])) measureBlock(world, block, bounds, at);
  return x + extent < (bounds[at] ?? NaN) || x - extent > (bounds[at + 1] ?? NaN) ||
    z + extent < (bounds[at + 2] ?? NaN) || z - extent > (bounds[at + 3] ?? NaN);
}

function considerBlock(probe: Probe, i: number): void {
  const { world, x, z, extent, bottom, height } = probe;
  const block = world.blocks[i];
  if (!block || block.height <= bottom || blockOutOfReach(world, i, block, x, z, extent)) return;
  const storefront = world.storefronts.get(block);
  const interior = interiorRoomFor(world, block);
  const upper = world.structures.towers.upperSolids.get(block);
  if (!interior && !upper) {
    consider(probe, pushOutOfBounds(probe, block));
    return;
  }
  const top = bottom + height;
  for (const solid of blockSolidsFor(block, interior, world.structures)) {
    if (bottom < solid.maxY && top > solid.minY) consider(probe, pushOutOfBounds(probe, solid));
  }
  if (storefront && !storefront.impact) {
    for (const pane of storefront.panes) {
      if (bottom < pane.maxY && top > pane.minY) consider(probe, pushOutOfBounds(probe, pane));
    }
  }
}

function pushOutOfPart(probe: Probe, solid: OrientedBox): Push | null {
  const { x, z, radius, body } = probe;
  const footprint = horizontalFootprint(solid);
  return body
    ? pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength,
      footprint.x, footprint.z, footprint.yaw, footprint.halfWidth, footprint.halfLength))
    : pushOutOfOrientedBox(x, z, radius, footprint);
}

function considerMoving(probe: Probe, prop: Knockable, solid: OrientedBox): void {
  const { world, bottom, height, body } = probe;
  if (bottom >= solid.bounds.maxY || bottom + height < solid.bounds.minY) return;
  if (body?.clearance && passesUnder(prop, world.looseMotions.get(prop), solid, bottom, body.clearance)) return;
  const push = pushOutOfPart(probe, solid);
  if (push) consider(probe, body ? { ...push, loose: prop } : push);
}

function hasLeftItsSpot(world: World, obstacle: StreetObstacle): boolean {
  switch (obstacle.kind) {
    case 'loose': case 'bin': return world.looseMotions.has(obstacle);
    case 'hydrant': return world.hydrantFalls.has(obstacle);
    case 'beach-barrel': return world.barrelFalls.has(obstacle);
    default: return false;
  }
}

function considerObstacle(probe: Probe, i: number): void {
  const spots = probe.reach.obstacleSpots, at = i * REACH.spotStride;
  const near = probe.extent + (spots[at + 2] ?? Infinity);
  const out = Math.abs(probe.x - (spots[at] ?? 0)) > near || Math.abs(probe.z - (spots[at + 1] ?? 0)) > near;
  const obstacle = probe.world.scenery.obstacles[i];
  if (!obstacle || (out && !hasLeftItsSpot(probe.world, obstacle))) return;
  const { world, x, z, radius, bottom, height, body, ignore } = probe;
  if (obstacle === ignore) return;
  const released = world.released.get(obstacle);
  if (released && (obstacle.kind !== 'signal-mast' || released === ignore || body?.clearance)) return;
  if (obstacle.kind === 'beach-sign') {
    if (Math.abs(obstacle.x - x) > radius + SIGN_FALL.reach || Math.abs(obstacle.z - z) > radius + SIGN_FALL.reach) return;
    const fall = world.signFalls.get(obstacle);
    if (body && fall) return;
    for (const signBox of beachSignBoxes(obstacle, fall)) {
      const { bounds, right, up } = signBox;
      if (bottom >= bounds.maxY || bottom + height < bounds.minY) continue;
      const ground = Math.hypot(up.x, up.z) > Math.hypot(right.x, right.z) ? up : right;
      const footprint = beachSignFootprint(signBox, Math.atan2(-ground.z, ground.x));
      const push = body
        ? pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength,
          footprint.x, footprint.z, footprint.yaw, footprint.halfWidth, footprint.halfLength))
        : pushOutOfOrientedBox(x, z, radius, footprint);
      if (push) consider(probe, body ? { ...push, sign: obstacle } : push);
    }
    return;
  }
  if (obstacle.kind === 'signal-mast') {
    if (Math.abs(obstacle.x - x) > radius + SIGNAL_MAST.fallReach || Math.abs(obstacle.z - z) > radius + SIGNAL_MAST.fallReach) return;
    const fall = world.signalFalls.get(obstacle);
    for (const solid of released ? signalBoxes(obstacle).slice(0, 1) : signalBoxes(obstacle, fall)) {
      if (bottom >= solid.bounds.maxY || bottom + height < solid.bounds.minY) continue;
      const push = pushOutOfPart(probe, solid);
      if (push) consider(probe, body && !released && !fall ? { ...push, mast: obstacle } : push);
    }
    return;
  }
  if (obstacle.kind === 'beach-barrel') {
    const barrelFall = world.barrelFalls.get(obstacle);
    if (barrelFall) {
      if (!body) {
        const bounds = fallenBarrelBounds(obstacle, barrelFall);
        if (bottom < bounds.maxY && bottom + height >= bounds.minY) consider(probe, pushOutOfBounds(probe, bounds));
      }
      return;
    }
  }
  const loose = (obstacle.kind === 'loose' || obstacle.kind === 'bin') && world.looseMotions.get(obstacle);
  if (obstacle.kind === 'loose' || obstacle.kind === 'bin') {
    const span = obstacle.halfWidth + obstacle.halfLength;
    const reach = radius + (obstacle.kind === 'loose' && obstacle.sweepRadius || span + (loose ? obstacle.height + span : 0));
    if (Math.abs((loose ? loose.x : obstacle.x) - x) > reach || Math.abs((loose ? loose.z : obstacle.z) - z) > reach) return;
  }
  if (loose || (obstacle.kind === 'loose' && obstacle.parts)) {
    for (const solid of looseShapes(obstacle, loose || undefined)) considerMoving(probe, obstacle, solid);
    return;
  }
  const hydrantFall = obstacle.kind === 'hydrant' && world.hydrantFalls.get(obstacle);
  if (obstacle.kind === 'hydrant' && hydrantFall) {
    if (body) return;
    const bounds = fallenHydrantBounds(obstacle, hydrantFall);
    if (bottom < bounds.maxY && bottom + height >= bounds.minY) consider(probe, pushOutOfBounds(probe, bounds));
    return;
  }
  if (bottom >= obstacle.y + obstacle.height || bottom + height < obstacle.y) return;
  if (body && obstacle.kind === 'fixture' && 'mountable' in obstacle && obstacle.mountable) return;
  const push = pushOutOfObstacle(obstacle, x, z, radius, body);
  if (!push || !body) consider(probe, push);
  else if (obstacle.kind === 'hydrant') consider(probe, { ...push, hydrant: obstacle });
  else if (obstacle.kind === 'beach-barrel') consider(probe, { ...push, barrel: obstacle });
  else if (obstacle.kind === 'loose' || obstacle.kind === 'bin') consider(probe, { ...push, loose: obstacle });
  else consider(probe, push);
}

function considerLamp(probe: Probe, i: number): void {
  const { world, x, z, extent, bottom, body } = probe;
  const post = world.lampPosts[i];
  if (!post) return;
  const reach = extent + Math.max(TOWN_LAMPS.baseWidth, TOWN_LAMPS.postWidth);
  if (Math.abs(x - post.x) > reach || Math.abs(z - post.z) > reach) return;
  if (world.lampFalls.has(post)) {
    if (!body && bottom < post.base + TOWN_LAMPS.baseHeight) consider(probe, pushOutOfBounds(probe, post));
    return;
  }
  const half = (bottom < post.base + TOWN_LAMPS.baseHeight ? TOWN_LAMPS.baseWidth : TOWN_LAMPS.postWidth) / 2;
  if (body) {
    const push = pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength, post.x, post.z, post.yaw, half, half));
    if (push) consider(probe, { ...push, lamp: post });
  } else consider(probe, pushOutOfBounds(probe, post));
}

function visit(probe: Probe, cells: ReadonlyMap<number, readonly number[]>, use: (probe: Probe, i: number) => void, size: number, reach: number): void {
  const { world, x, z } = probe;
  const minCx = Math.floor((x - reach) / size), maxCx = Math.floor((x + reach) / size);
  const minCz = Math.floor((z - reach) / size), maxCz = Math.floor((z + reach) / size);
  const singleCell = minCx === maxCx && minCz === maxCz;
  const stamp = singleCell ? 0 : beginCellVisit(Math.max(world.blocks.length, world.lampPosts.length, world.scenery.obstacles.length));
  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const list = cells.get(blockCellKey(cx, cz));
      if (!list) continue;
      for (const i of list) {
        if (!singleCell) {
          if (seenIndices[i] === stamp) continue;
          seenIndices[i] = stamp;
        }
        use(probe, i);
      }
    }
  }
}

export function pushOutOfBlocks(
  world: World,
  x: number,
  z: number,
  radius: number,
  bottom = 0,
  height = 0,
  body?: Footprint,
  ignore?: StreetObstacle,
  skipStaticSolids = false,
  counts?: (push: Push) => boolean,
): Push | null {
  const extent = body ? Math.max(radius, body.halfWidth + body.halfLength) : radius;
  const probe: Probe = { world, reach: collisionReach(world), x, z, radius, extent, bottom, height, body, ignore, counts, best: null };
  if (world.released.size > 0) for (const prop of releasedNear(world, x, z, radius)) {
    if (prop !== ignore) for (const solid of looseShapes(prop)) considerMoving(probe, prop, solid);
  }
  if (!skipStaticSolids) {
    visit(probe, world.blockCells, considerBlock, WORLD_CELL_METRES, radius);
    consider(probe, pushOutOfStructures(world.structures, x, z, radius, bottom, height, body));
    consider(probe, pushOutOfDoors(world.doors, x, z, radius, bottom, height, body, (door) => isDoorSkipped(world.storefronts, world.looseMotions, door, ignore, world.doors)));
    consider(probe, pushOutOfInteriorGlass(world.interiorGlass, x, z, radius, bottom, height, body));
  }
  visit(probe, world.obstacleCells, considerObstacle, OBSTACLE_GRID.cellMetres, extent);
  if (bottom < TOWN_LAMPS.height) visit(probe, world.lampCells, considerLamp, WORLD_CELL_METRES, radius);
  for (const mound of world.mounds) {
    const mdx = x - mound.x, mdz = z - mound.z;
    if (Math.abs(mdx) >= mound.rx + extent || Math.abs(mdz) >= mound.rz + extent) continue;
    const u = mdx / mound.rx, v = mdz / mound.rz;
    if (mound.height * Math.sqrt(Math.max(0, 1 - u * u - v * v)) >= bottom) {
      const distance = Math.hypot(mdx, mdz);
      const reach = body && distance > 0 ? hullReach(body, mdx / distance, mdz / distance) : radius;
      consider(probe, circleOutOfMound(mound, x, z, reach));
    }
  }
  if (bottom < MALIBU_OVERPASS.clearance) for (const support of world.overpassSupports) {
    const dx = x - support.x, dz = z - support.z, { sine, cosine } = support;
    const reach = extent + support.bounds.maxX + support.bounds.maxZ;
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
    if (body) {
      consider(probe, pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength, support.x, support.z, Math.atan2(sine, cosine), support.bounds.maxX, support.bounds.maxZ)));
      continue;
    }
    const hit = circleOutOfBox(support.bounds, dx * cosine - dz * sine, dx * sine + dz * cosine, radius);
    if (hit) consider(probe, { x: hit.x * cosine + hit.z * sine, z: -hit.x * sine + hit.z * cosine, nx: hit.nx * cosine + hit.nz * sine, nz: -hit.nx * sine + hit.nz * cosine, depth: hit.depth });
  }
  consider(probe, circleInsideBounds(world.map.bounds, x, z, body ? hullReach(body, 1, 0) : radius, body ? hullReach(body, 0, 1) : radius));
  return probe.best;
}
