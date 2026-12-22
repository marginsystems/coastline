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
  let best: Push | null = null;
  const consider = (push: Push | null): void => {
    if (push && (!best || push.depth > best.depth) && (!counts || counts(push))) best = push;
  };
  const box = (bounds: Pick<Block, 'minX' | 'maxX' | 'minZ' | 'maxZ'>): Push | null => {
    if (x + extent < bounds.minX || x - extent > bounds.maxX || z + extent < bounds.minZ || z - extent > bounds.maxZ) return null;
    if (!body) return circleOutOfBox(bounds, x, z, radius);
    return pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength,
      (bounds.minX + bounds.maxX) / 2, (bounds.minZ + bounds.maxZ) / 2, 0, (bounds.maxX - bounds.minX) / 2, (bounds.maxZ - bounds.minZ) / 2));
  };
  const considerBlock = (i: number): void => {
    const block = world.blocks[i];
    if (!block || block.height <= bottom) return;
    const storefront = world.storefronts.get(block);
    const interior = interiorRoomFor(world, block);
    const upper = world.structures.towers.upperSolids.get(block);
    if (!interior && !upper) {
      consider(box(block));
      return;
    }
    const solids = blockSolidsFor(block, interior, world.structures);
    const top = bottom + height;
    for (const solid of solids) {
      if (bottom < solid.maxY && top > solid.minY) consider(box(solid));
    }
    if (storefront && !storefront.impact) {
      for (const pane of storefront.panes) {
        if (bottom < pane.maxY && top > pane.minY) consider(box(pane));
      }
    }
  };
  const visit = (cells: ReadonlyMap<number, readonly number[]>, use: (i: number) => void, size: number = WORLD_CELL_METRES, reach = radius): void => {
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
          use(i);
        }
      }
    }
  };
  const movingContact = (prop: Knockable, solid: OrientedBox) => {
    if (bottom >= solid.bounds.maxY || bottom + height < solid.bounds.minY) return;
    if (body?.clearance && passesUnder(prop, world.looseMotions.get(prop), solid, bottom, body.clearance)) return;
    const footprint = horizontalFootprint(solid);
    const push = body
      ? pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength,
        footprint.x, footprint.z, footprint.yaw, footprint.halfWidth, footprint.halfLength))
      : pushOutOfOrientedBox(x, z, radius, footprint);
    if (push) consider(body ? { ...push, loose: prop } : push);
  };
  if (world.released.size > 0) for (const prop of releasedNear(world, x, z, radius)) {
    if (prop !== ignore) for (const solid of looseShapes(prop)) movingContact(prop, solid);
  }
  if (!skipStaticSolids) {
    visit(world.blockCells, considerBlock);
    consider(pushOutOfStructures(world.structures, x, z, radius, bottom, height, body));
    consider(pushOutOfDoors(world.doors, x, z, radius, bottom, height, body, (door) => isDoorSkipped(world.storefronts, world.looseMotions, door, ignore, world.doors)));
    consider(pushOutOfInteriorGlass(world.interiorGlass, x, z, radius, bottom, height, body));
  }
  visit(world.obstacleCells, (i) => {
    const obstacle = world.scenery.obstacles[i];
    if (!obstacle || obstacle === ignore) return;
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
        if (push) consider(body ? { ...push, sign: obstacle } : push);
      }
      return;
    }
    if (obstacle.kind === 'signal-mast') {
      if (Math.abs(obstacle.x - x) > radius + SIGNAL_MAST.fallReach || Math.abs(obstacle.z - z) > radius + SIGNAL_MAST.fallReach) return;
      const fall = world.signalFalls.get(obstacle);
      for (const solid of released ? signalBoxes(obstacle).slice(0, 1) : signalBoxes(obstacle, fall)) {
        if (bottom >= solid.bounds.maxY || bottom + height < solid.bounds.minY) continue;
        const footprint = horizontalFootprint(solid);
        const push = body
          ? pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength,
            footprint.x, footprint.z, footprint.yaw, footprint.halfWidth, footprint.halfLength))
          : pushOutOfOrientedBox(x, z, radius, footprint);
        if (push) consider(body && !released && !fall ? { ...push, mast: obstacle } : push);
      }
      return;
    }
    if (obstacle.kind === 'beach-barrel') {
      const barrelFall = world.barrelFalls.get(obstacle);
      if (barrelFall) {
        if (!body) {
          const bounds = fallenBarrelBounds(obstacle, barrelFall);
          if (bottom < bounds.maxY && bottom + height >= bounds.minY) consider(box(bounds));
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
      for (const solid of looseShapes(obstacle, loose || undefined)) movingContact(obstacle, solid);
      return;
    }
    const hydrantFall = obstacle.kind === 'hydrant' && world.hydrantFalls.get(obstacle);
    if (obstacle.kind === 'hydrant' && hydrantFall) {
      if (body) return;
      const bounds = fallenHydrantBounds(obstacle, hydrantFall);
      if (bottom < bounds.maxY && bottom + height >= bounds.minY) consider(box(bounds));
      return;
    }
    if (bottom >= obstacle.y + obstacle.height || bottom + height < obstacle.y) return;
    if (body && obstacle.kind === 'fixture' && 'mountable' in obstacle && obstacle.mountable) return;
    const push = pushOutOfObstacle(obstacle, x, z, radius, body);
    if (!push || !body) consider(push);
    else if (obstacle.kind === 'hydrant') consider({ ...push, hydrant: obstacle });
    else if (obstacle.kind === 'beach-barrel') consider({ ...push, barrel: obstacle });
    else if (obstacle.kind === 'loose' || obstacle.kind === 'bin') consider({ ...push, loose: obstacle });
    else consider(push);
  }, OBSTACLE_GRID.cellMetres, extent);
  if (bottom < TOWN_LAMPS.height) visit(world.lampCells, (i) => {
    const post = world.lampPosts[i];
    if (!post) return;
    const reach = extent + Math.max(TOWN_LAMPS.baseWidth, TOWN_LAMPS.postWidth);
    if (Math.abs(x - post.x) > reach || Math.abs(z - post.z) > reach) return;
    if (world.lampFalls.has(post)) {
      if (!body && bottom < post.base + TOWN_LAMPS.baseHeight) consider(box(post));
      return;
    }
    const half = (bottom < post.base + TOWN_LAMPS.baseHeight ? TOWN_LAMPS.baseWidth : TOWN_LAMPS.postWidth) / 2;
    if (body) {
      const push = pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength, post.x, post.z, post.yaw, half, half));
      if (push) consider({ ...push, lamp: post });
    } else consider(box(post));
  });
  for (const mound of world.mounds) {
    const mdx = x - mound.x, mdz = z - mound.z;
    if (Math.abs(mdx) >= mound.rx + extent || Math.abs(mdz) >= mound.rz + extent) continue;
    const u = mdx / mound.rx, v = mdz / mound.rz;
    if (mound.height * Math.sqrt(Math.max(0, 1 - u * u - v * v)) >= bottom) {
      const distance = Math.hypot(mdx, mdz);
      const reach = body && distance > 0 ? hullReach(body, mdx / distance, mdz / distance) : radius;
      consider(circleOutOfMound(mound, x, z, reach));
    }
  }
  if (bottom < MALIBU_OVERPASS.clearance) for (const support of world.overpassSupports) {
    const dx = x - support.x, dz = z - support.z, { sine, cosine } = support;
    const reach = extent + support.bounds.maxX + support.bounds.maxZ;
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
    if (body) {
      consider(pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength, support.x, support.z, Math.atan2(sine, cosine), support.bounds.maxX, support.bounds.maxZ)));
      continue;
    }
    const hit = circleOutOfBox(support.bounds, dx * cosine - dz * sine, dx * sine + dz * cosine, radius);
    if (hit) consider({ x: hit.x * cosine + hit.z * sine, z: -hit.x * sine + hit.z * cosine, nx: hit.nx * cosine + hit.nz * sine, nz: -hit.nx * sine + hit.nz * cosine, depth: hit.depth });
  }
  consider(circleInsideBounds(world.map.bounds, x, z, body ? hullReach(body, 1, 0) : radius, body ? hullReach(body, 0, 1) : radius));
  return best;
}
