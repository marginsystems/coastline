import { PARK_PATH } from './park-paths.ts';
import { guideAssembly, highwayRails } from './highway-rails.ts';
import { SIDEWALK, WALK_HEAD } from './street-dimensions.ts';
import { planShopStreet, shopPavingHeight } from './shopfronts.ts';
import { DRIFT_ZONES, type DriftGateDef } from '../drift-zones.ts';
import { SPEED_TRAPS } from '../speed-traps.ts';
import { garageWall } from './garage-site.ts';
import { STREET_EDGE_PROFILE as STREET_EDGE, curbHeightAt } from './street-edge.ts';
import { M } from '../dmath.ts';
import { planCoastalPlanters } from './coastal-props.ts';
import { pushOutOfStructures } from './building-colliders.ts';
import { DELINEATORS, planDelineators } from './delineators.ts';
import type { LooseModel, LooseProp } from './loose-props.ts';
import { planMalibuSurfRacks, SURF_RACK_PROPS } from './malibu-surf-props.ts';
import { planStreetRealism, type DrainInletSpec } from './street-realism.ts';
import type { StreetObstacle } from './street-scenery.ts';
import { HIGHWAY_GUIDES, highwaySignSample } from './town-fixtures.ts';
import { planPalmSpots } from './town-palms.ts';
import { crossingPoint, type Crossing } from './town.ts';
import { SIGNAL_MAST } from './traffic-signals.ts';
import { obbOverlap } from './vehicle-contact.ts';
import { hillsHeightAt } from './mound-height.ts';
import { onAnyRoad } from './roads.ts';
import { groundHeight, type PlacementWorld } from './world.ts';

type Size = readonly [number, number, number];
type Footprint = Pick<LooseProp, 'x' | 'z' | 'yaw' | 'halfWidth' | 'halfLength'>;

interface ReservedFootprint extends Footprint {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

function reservations() {
  const grid = new Map<number, ReservedFootprint[]>();
  const cellSize = SIDEWALK.cell;
  const gap = SIDEWALK.gap;
  const extents = (box: Footprint, pad: number): readonly [number, number] => {
    const hw = box.halfWidth + pad;
    const hl = box.halfLength + pad;
    if (box.yaw === 0) return [hw, hl];
    const ac = Math.abs(M.cos(box.yaw));
    const as = Math.abs(M.sin(box.yaw));
    return [ac * hw + as * hl, as * hw + ac * hl];
  };
  const reserve = (box: Footprint): void => {
    const [rx, rz] = extents(box, 0);
    const entry: ReservedFootprint = {
      x: box.x, z: box.z, yaw: box.yaw, halfWidth: box.halfWidth, halfLength: box.halfLength,
      minX: box.x - rx, maxX: box.x + rx, minZ: box.z - rz, maxZ: box.z + rz,
    };
    const minCx = Math.floor(entry.minX / cellSize);
    const maxCx = Math.floor(entry.maxX / cellSize);
    const minCz = Math.floor(entry.minZ / cellSize);
    const maxCz = Math.floor(entry.maxZ / cellSize);
    for (let x = minCx; x <= maxCx; x++) {
      const base = x * 65536;
      for (let z = minCz; z <= maxCz; z++) {
        const key = base + z;
        const row = grid.get(key);
        if (row) row.push(entry);
        else grid.set(key, [entry]);
      }
    }
  };
  const occupied = (box: Footprint): boolean => {
    const [rx, rz] = extents(box, gap);
    const qMinX = box.x - rx;
    const qMaxX = box.x + rx;
    const qMinZ = box.z - rz;
    const qMaxZ = box.z + rz;
    const hw = box.halfWidth + gap;
    const hl = box.halfLength + gap;
    const minCx = Math.floor(qMinX / cellSize);
    const maxCx = Math.floor(qMaxX / cellSize);
    const minCz = Math.floor(qMinZ / cellSize);
    const maxCz = Math.floor(qMaxZ / cellSize);
    for (let x = minCx; x <= maxCx; x++) {
      const base = x * 65536;
      for (let z = minCz; z <= maxCz; z++) {
        const row = grid.get(base + z);
        if (!row) continue;
        for (let i = 0; i < row.length; i++) {
          const b = row[i];
          if (!b || b.maxX < qMinX || b.minX > qMaxX || b.maxZ < qMinZ || b.minZ > qMaxZ) continue;
          if (obbOverlap(box.x, box.z, box.yaw, hw, hl, b.x, b.z, b.yaw, b.halfWidth, b.halfLength)) return true;
        }
      }
    }
    return false;
  };
  return { reserve, occupied };
}

function body(model: LooseModel, { x, y, z, yaw }: DrainInletSpec, [halfWidth, height, halfLength]: Size): LooseProp {
  return { kind: 'loose', model, x, y, z, yaw, halfWidth, height, halfLength };
}

function walkAssembly(prop: LooseProp, side: number): LooseProp {
  const { pole, y, width, height, pitch, depth, rear, hood, foot, footing, call } = WALK_HEAD;
  const centre = prop.height / 2;
  const tip = side * pitch / 2;
  return {
    ...prop,
    sweepRadius: M.hypot(prop.height, width) + hood + foot,
    parts: [
      { x: 0, y: footing / 2 - centre, z: 0, size: [2 * foot, footing, 2 * foot] },
      { x: 0, y: y / 2 - centre, z: 0, size: [2 * pole, y, 2 * pole] },
      { x: side * call / 2, y: 1.035 - centre, z: 0, size: [call, 0.23, 0.18] },
      { x: side * 0.064, y: 1.334 - centre, z: 0, size: [0.026, 0.3, 0.19] },
      { x: side * (rear - depth) / 2, y: y - centre, z: tip, size: [rear + depth, height, width] },
      { x: -side * (hood + depth) / 2, y: y + 0.21 - centre, z: tip, size: [hood - depth, 0.024, 0.72] },
    ],
  };
}

function crossingFixtures(world: PlacementWorld, crossings: readonly Crossing[]) {
  const signals = crossings.map((point) => [1, -1].map((side) => {
    const at = crossingPoint(point, side * (point.road.halfWidth + SIGNAL_MAST.verge), -side * SIDEWALK.signalAlong);
    return walkAssembly(body('walk-signal', { ...at, y: 0, yaw: M.atan2(point.tx, point.tz) }, SIDEWALK.pedestrian), side);
  }));
  const guide = (point: Crossing, lateral: number, along: number) => {
    const at = crossingPoint(point, lateral, along - Math.sign(along) * SIDEWALK.guideOffset);
    const pole = body('guide-sign', { ...at, y: 0, yaw: M.atan2(point.tx, point.tz) }, SIDEWALK.guide);
    return guideAssembly(pole, Math.sign(along), SIDEWALK.guideOffset);
  };
  const guides = crossings.slice(0, 3).map((point) => guide(point, -point.road.halfWidth - SIDEWALK.guideFromRoad, SIDEWALK.guideAlong));
  for (const [at, direction] of HIGHWAY_GUIDES.positions) {
    const point = { ...highwaySignSample(world.loop, at, direction), road: world.loop, offset: 0 };
    guides.push(guide(point, -direction * (world.loop.halfWidth + SIDEWALK.highwayFromRoad), -direction * SIDEWALK.highwayAlong));
  }
  return { signals, guides };
}

export function streetPropGrade(world: PlacementWorld, x: number, z: number) {
  const paved = curbHeightAt(world, x, z) || shopPavingHeight(world, x, z) || groundHeight(world, x, z);
  if (paved || onAnyRoad(world.index, x, z)) return paved;
  return hillsHeightAt(world.mounds, x, z) || SIDEWALK.timingVerge;
}

export function planSidewalk(world: PlacementWorld, obstacles: StreetObstacle[], crossings: readonly Crossing[]) {
  const { reserve, occupied } = reservations();
  const { signals, guides } = crossingFixtures(world, crossings);
  const cameras = SPEED_TRAPS.map((trap) => {
    const distance = trap.halfWidth - SIDEWALK.cameraInset;
    const x = trap.x + M.cos(trap.yaw) * distance, z = trap.z - M.sin(trap.yaw) * distance;
    return body('speed-camera', { x, y: curbHeightAt(world, x, z), z, yaw: trap.yaw }, SIDEWALK.camera);
  });
  const bollards = world.garages.flatMap((garage) => {
    const wall = garageWall(garage);
    const nx = M.sin(wall.yaw), nz = M.cos(wall.yaw);
    return [-1, 1].map((side) => {
      const x = wall.x + SIDEWALK.doorSide * side * nz + SIDEWALK.standOff * nx;
      const z = wall.z - SIDEWALK.doorSide * side * nx + SIDEWALK.standOff * nz;
      return body('bollard', { x, y: STREET_EDGE.apronY, z, yaw: wall.yaw }, SIDEWALK.bollard);
    });
  });
  obstacles.push(...signals.flat(), ...guides, ...cameras, ...bollards);
  function clearAround({ x, z }: { x: number; z: number }, radius: number) {
    reserve({ x, z, halfWidth: radius, halfLength: radius, yaw: 0 });
  }
  if (world.grocery) {
    const { minX, minZ, maxX, maxZ } = world.grocery.site;
    reserve({ x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, yaw: 0, halfWidth: (maxX - minX) / 2, halfLength: (maxZ - minZ) / 2 });
  }
  for (const lot of world.cityLots) for (const entry of lot.entries) clearAround(entry, entry.halfWidth);
  for (const path of world.trails) {
    for (const end of [-1, 1]) {
      const offset = end * PARK_PATH.reach;
      reserve({ x: path.at(offset), z: path.z + offset, yaw: 0, halfWidth: PARK_PATH.mouth / 2, halfLength: PARK_PATH.nearGate });
    }
  }
  for (const lane of world.loadingLanes) reserve(lane);
  for (const support of world.overpassSupports) {
    reserve({ ...support, yaw: M.atan2(support.sine, support.cosine), halfWidth: support.bounds.maxX, halfLength: support.bounds.maxZ });
  }
  for (const { access } of planShopStreet(world).entries) reserve(access);
  for (const lamp of world.lampPosts) clearAround(lamp, 0.24);
  for (const item of obstacles) {
    if (item.y > 2.3) continue;
    if ('halfWidth' in item) reserve(item);
    else clearAround(item, item.kind === 'tree' ? item.radius : 0.25);
  }
  const timing = DRIFT_ZONES.map((zone) => {
    const gate = (point: DriftGateDef) => [-1, 1].flatMap((side) => {
      const offset = side * (zone.halfWidth + SIDEWALK.timingPad);
      const cos = M.cos(point.yaw), sin = M.sin(point.yaw);
      for (const shift of SIDEWALK.timingAdjust) {
        const x = point.x + cos * offset + sin * shift, z = point.z - sin * offset + cos * shift;
        const prop = body('timing-post', { x, z, yaw: point.yaw, y: streetPropGrade(world, x, z) }, SIDEWALK.timingPost);
        if (occupied(prop)) continue;
        clearAround(prop, SIDEWALK.timingSetback);
        obstacles.push(prop);
        return prop;
      }
      return [];
    });
    return { id: zone.id, a: gate(zone.gateA), b: gate(zone.gateB) };
  });
  const rails = highwayRails(world.loop, crossings).filter(({ prop }) => !occupied(prop));
  for (const { prop } of rails) {
    reserve(prop);
    obstacles.push(prop);
  }
  const raw = planStreetRealism(world);
  for (const well of raw.treeWells) clearAround(well, SIDEWALK.treeWell);
  const palms = planPalmSpots(world).filter((p) => {
    const radius = SIDEWALK.palmRadius * p.scale;
    const box = { ...p, halfWidth: radius, halfLength: radius };
    if (occupied(box)) return false;
    reserve(box);
    obstacles.push({ kind: 'tree', x: p.x, y: p.y, z: p.z, radius, height: SIDEWALK.palmHeight * p.scale });
    return true;
  });
  function place<T extends DrainInletSpec>(spots: readonly T[], model: LooseModel, size: Size | ((spot: T) => Size)) {
    const accepted: (T & { readonly prop: LooseProp })[] = [];
    for (const spot of spots) {
      const grade = model === 'delineator' ? spot.y : curbHeightAt(world, spot.x, spot.z) || shopPavingHeight(world, spot.x, spot.z) || spot.y;
      const prop = body(model, { ...spot, y: grade }, typeof size === 'function' ? size(spot) : size);
      if (occupied(prop)) continue;
      const r = M.hypot(prop.halfWidth, prop.halfLength);
      if (pushOutOfStructures(world.structures, prop.x, prop.z, r, prop.y, prop.height)) continue;
      if (world.mounds.some((m) => M.hypot((m.x - prop.x) / (m.rx + r), (m.z - prop.z) / (m.rz + r)) < 1)) continue;
      reserve(prop);
      obstacles.push(prop);
      accepted.push({ ...spot, y: grade, prop });
    }
    return accepted;
  }
  const street = {
    ...raw,
    pedSigns: place(raw.pedSigns, 'pedestrian-sign', SIDEWALK.sign),
    signs: place(raw.signs, 'street-sign', SIDEWALK.sign),
    meters: place(raw.meters, 'parking-meter', SIDEWALK.meter),
    mailboxes: place(raw.mailboxes, 'mailbox', SIDEWALK.mailbox),
    benches: place(raw.benches, 'bench', SIDEWALK.bench),
    flags: place(raw.flags, 'flagpole', SIDEWALK.pole),
    utilities: place(raw.utilities, 'utility-box', SIDEWALK.utility),
    newsboxes: place(raw.newsboxes, 'newsbox', SIDEWALK.newsbox),
    aFrames: place(raw.aFrames, 'menu-board', SIDEWALK.board),
    fencePosts: place(raw.fencePosts, 'fence-panel', (f) => [0.06, 0.94, f.span * 0.48]),
  };
  const planters = place(planCoastalPlanters(world), 'flower-pot', ({ scale }) =>
    [SIDEWALK.potRadius * scale, SIDEWALK.potHeight * scale, SIDEWALK.potRadius * scale]);
  const racks = place(planMalibuSurfRacks(world, planters), 'surf-rack', ({ scale }) =>
    [SURF_RACK_PROPS.halfWidth * scale, SIDEWALK.rackHeight * scale, SURF_RACK_PROPS.halfDepth * scale]);
  const delineators = place(planDelineators(world).map((p) => ({ ...p, y: DELINEATORS.y })), 'delineator', SIDEWALK.marker);
  return { street, rails, planters, racks, palms, delineators, signals, guides, cameras, bollards, timing };
}
