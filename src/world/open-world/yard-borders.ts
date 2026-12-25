import * as THREE from 'three';
import { boundsTouch, onHousePaving, type Bounds, type HouseLot } from '../../../sim/world/neighborhoods.ts';
import { obstacleBounds } from '../../../sim/world/street-scenery.ts';
import { blocksNear, obstaclesNear, type World } from '../../../sim/world/world.ts';
import { padBounds, YARD_LIFE, YARD_SHAPES, yardFrame } from '../../../sim/world/yard-life.ts';
import { groundLift } from '../ground-layers.ts';
import { between, seededRandom, type Random } from '../random.ts';
import { cornerBeds, type CornerBed } from './corner-beds.ts';
import { frontBeds } from './front-beds.ts';
import { cutAway, type Spot } from './polygon-cut.ts';
import type { Crown } from './setback-planting.ts';

export const YARD_BORDER = {
  seed: 40961,
  depth: 0.75,
  end: 0.4,
  least: 2,
  pitch: [0.95, 1.5],
  gap: 0.14,
  run: [3, 6],
  width: [0.5, 0.74],
  height: [0.6, 1.3],
  low: [0.4, 0.66],
  lowShare: 0.3,
  wander: 0.12,
  stem: 0.22,
  sink: 0.024,
  reach: 1.05,
  kinds: [0, 3, 0, 1, 2, 0, 1, 3],
  front: { seed: 7703, pitch: [0.62, 0.84], gap: 0.04, run: [2, 5], width: [0.6, 0.78], least: 0.66, wander: 0.14, kinds: [2, 0, 3, 1, 2, 3, 0, 2] },
  corner: { seed: 52291, pitch: [0.86, 1.2], gap: 0.06, run: [2, 5], width: [0.62, 0.82], wander: 0.1, kinds: [0, 2, 3, 0, 1, 2, 3, 0] },
} as const;

const B = YARD_BORDER;

export function yardBeds(lot: HouseLot): Bounds[] {
  const frame = yardFrame(lot), garden = frame.span(lot.garden);
  if (garden.d1 - garden.d0 < YARD_LIFE.leastDepth) return [];
  const walls = lot.walls.map((wall) => frame.span(wall)), across = walls.find(({ u0, u1, d0, d1 }) => u1 - u0 > d1 - d0);
  const foot = across ? across.d0 - B.depth : garden.d1 - B.end;
  return walls.flatMap((wall) => {
    if (wall === across) {
      const u0 = Math.max(wall.u0, garden.u0 + B.end), u1 = Math.min(wall.u1, garden.u1 - B.end);
      return u1 - u0 > B.least ? [frame.box(u0, u1, foot, wall.d0)] : [];
    }
    const d0 = Math.max(wall.d0, garden.d0 + B.end), d1 = Math.min(wall.d1, foot);
    if (d1 - d0 < B.least) return [];
    return [wall.u0 + wall.u1 > 0 ? frame.box(wall.u0 - B.depth, wall.u0, d0, d1) : frame.box(wall.u1, wall.u1 + B.depth, d0, d1)];
  });
}

const corners = ({ minX, maxX, minZ, maxZ }: Bounds): Spot[] => [[minX, maxZ], [maxX, maxZ], [maxX, minZ], [minX, minZ]];

const around = (ring: readonly Spot[]): Bounds => {
  const xs = ring.map(([x]) => x), zs = ring.map(([, z]) => z);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
};

export function tiledBeds(lots: readonly HouseLot[], laid: readonly (readonly Spot[])[], corner: readonly CornerBed[] = []): Spot[][] {
  const paved = lots.flatMap(({ drive, path }) => [drive, path].flatMap((pad) => pad ? [corners(padBounds(pad))] : []));
  const taken = [...paved, ...laid].map((ring) => ({ ring, bounds: around(ring) }));
  return [...lots.flatMap((lot) => [...yardBeds(lot), ...frontBeds(lot).map(({ bounds }) => bounds)]), ...corner.map(({ bounds }) => bounds)].flatMap((bed) => {
    let pieces = [corners(bed)];
    for (const { ring, bounds } of taken) if (boundsTouch(bed, bounds, 0)) pieces = pieces.flatMap((piece) => cutAway(piece, ring));
    taken.push({ ring: corners(bed), bounds: bed });
    return pieces;
  });
}

function clearSpot(world: World, pieces: readonly Bounds[], x: number, z: number): boolean {
  const spot = { minX: x, maxX: x, minZ: z, maxZ: z };
  if (pieces.some((plot) => boundsTouch(spot, plot, B.stem)) || onHousePaving(world.houseLots, x, z, B.stem)) return false;
  if (blocksNear(world, x, z, B.stem).some((i) => { const block = world.blocks[i]; return block && boundsTouch(spot, block, B.stem); })) return false;
  return !obstaclesNear(world, x, z, B.stem).some((i) => { const item = world.scenery.obstacles[i]; return item && boundsTouch(spot, obstacleBounds(item), B.stem); });
}

interface Planting {
  readonly pitch: readonly [number, number];
  readonly gap: number;
  readonly run: readonly [number, number];
  readonly width: readonly [number, number];
  readonly wander: number;
  readonly kinds: readonly number[];
}

function plantBeds(world: World, lot: HouseLot, beds: readonly Bounds[], look: Planting, random: Random, tall: (bed: number) => readonly [number, number]): Crown[] {
  const crowns: Crown[] = [];
  const pieces = world.scenery.yards.filter(({ x, z }) => boundsTouch({ minX: x, maxX: x, minZ: z, maxZ: z }, lot.garden, YARD_LIFE.reach))
    .map(({ kind, x, z, yaw }) => padBounds({ x, z, yaw, width: YARD_SHAPES[kind].plot[0], length: YARD_SHAPES[kind].plot[1] }));
  for (const [i, bed] of beds.entries()) {
    const alongX = bed.maxX - bed.minX > bed.maxZ - bed.minZ, middle = alongX ? (bed.minZ + bed.maxZ) / 2 : (bed.minX + bed.maxX) / 2;
    const end = alongX ? bed.maxX : bed.maxZ;
    let run = 0, kind = 0;
    for (let at = (alongX ? bed.minX : bed.minZ) + between(random, ...look.pitch) / 2; at < end - B.stem; at += between(random, ...look.pitch)) {
      if (run-- <= 0) {
        run = Math.floor(between(random, ...look.run));
        kind = look.kinds[Math.floor(random() * look.kinds.length)] ?? 0;
      }
      const side = middle + (random() * 2 - 1) * look.wander, x = alongX ? at : side, z = alongX ? side : at;
      const reach = tall(i), width = between(random, ...look.width), height = between(random, ...reach), yaw = random() * Math.PI * 2;
      if (random() < look.gap || !clearSpot(world, pieces, x, z)) continue;
      const matrix = new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(width, height, width)).setPosition(x, groundLift('terrain') - B.sink, z);
      crowns.push({ matrix, radius: width * B.reach, kind });
    }
  }
  return crowns;
}

export function yardBorder(world: World, lot: HouseLot): Crown[] {
  const random = seededRandom(Math.round(lot.x * 31) ^ Math.round(lot.z * 57) ^ B.seed);
  return plantBeds(world, lot, yardBeds(lot), B, random, () => random() < B.lowShare ? B.low : B.height);
}

export function frontBorder(world: World, lot: HouseLot): Crown[] {
  const beds = frontBeds(lot), random = seededRandom(Math.round(lot.x * 43) ^ Math.round(lot.z * 71) ^ B.front.seed);
  return plantBeds(world, lot, beds.map(({ bounds }) => bounds), B.front, random, (i) => {
    const sill = beds[i]?.sill ?? 0;
    return [sill * B.front.least, sill];
  });
}

export function cornerBorder(world: World, lot: HouseLot): Crown[] {
  const beds = cornerBeds(world).get(lot) ?? [], random = seededRandom(Math.round(lot.x * 61) ^ Math.round(lot.z * 37) ^ B.corner.seed);
  return plantBeds(world, lot, beds.map(({ bounds }) => bounds), B.corner, random, (i) => beds[i]?.tall ?? B.low);
}
