import { roadPointAt, type RoadPoint } from '../../../sim/world/roads.ts';
import type { World } from '../../../sim/world/world.ts';
import { seededRandom, type Random } from '../random.ts';
import type { Crown } from './setback-planting.ts';
import { plantCrown } from './wall-bed.ts';

const SCRUB = {
  seed: 37285, start: 29, interval: 12, wander: 9, setback: 6.6, depth: 18, skip: 0.09,
  count: 5, extra: 6, distant: 0.29, stride: 1.62, belt: 3.1, sand: 0.61, drift: 1.6,
  width: 0.62, wide: 1.29, height: 0.62, tall: 0.75, sage: 0.57, seedRange: 2147483647,
} as const;

const COAST = {
  seed: 9251, road: 'coast-loop', east: 780, west: -513, south: 481, alignment: 0.80,
  gap: 0.24, stride: 8, offset: 3.8, drift: 9, spread: 24, bank: 21, remote: 0.43,
} as const;

const NORTH = {
  seed: 60713, edge: -600, stride: 9, drift: 8, skip: 0.2,
  bands: [{ from: 5, to: 24, share: 0.72 }, { from: 26, to: 66, share: 0.62 }, { from: 70, to: 116, share: 0.5 }],
} as const;

type Patch = { x: number; z: number; radius: number; plants(): readonly Crown[] };

export function canyonBeds(world: World): Patch[] {
  const beds: Patch[] = [];
  const rand = seededRandom(SCRUB.seed);
  for (const road of world.roads) {
    if (road.kind !== 'canyon') continue;
    for (let s = SCRUB.start; s < road.length - SCRUB.start; s += SCRUB.interval) {
      for (const side of [-1, 1]) {
        if (rand() < SCRUB.skip) continue;
        const { x, z, nx, nz, tx, tz } = roadPointAt(road, s + rand() * SCRUB.wander);
        const band = rand() < SCRUB.distant ? SCRUB.depth : 0;
        const d = side * (road.halfWidth + SCRUB.setback + band + rand() ** 2 * SCRUB.depth);
        beds.push(scrubPatch(world, { x, z, nx, nz, tx, tz }, d, rand));
      }
    }
  }
  return beds;
}

function scrubPatch(world: World, point: RoadPoint, d: number, rand: Random): Patch {
  const { x, z, nx, nz, tx, tz } = point;
  const cx = x + nx * d, cz = z + nz * d;
  const seed = Math.floor(rand() * SCRUB.seedRange);
  const count = SCRUB.count + Math.floor(rand() * SCRUB.extra);
  const radius = Math.hypot(count * SCRUB.stride / 2 + SCRUB.drift, SCRUB.belt);
  let crowns: Crown[] | undefined;
  return {
    x: cx, z: cz, radius,
    plants() {
      if (crowns) return crowns;
      const local = seededRandom(seed);
      const kind = local() < SCRUB.sage ? 1 : 0;
      crowns = [];
      for (let i = 0; i < count; i++) {
        const u = (i - count / 2) * SCRUB.stride + local() * SCRUB.drift;
        const v = (local() * 2 - 1) * SCRUB.belt;
        const width = SCRUB.width + local() * SCRUB.wide;
        const height = width * (SCRUB.height + local() * SCRUB.tall);
        plantCrown(world, crowns, cx + u * tx + v * nx, cz + u * tz + v * nz,
          width, height, local() < SCRUB.sand ? kind : 1 - kind, local() * Math.PI * 2);
      }
      return crowns;
    },
  };
}

export function inlandBeds(world: World): Patch[] {
  const road = world.roads.find(r => r.id === COAST.road && r.kind === 'highway');
  if (!road) return [];
  const rand = seededRandom(COAST.seed);
  const beds: Patch[] = [];
  for (let s = 0; s < road.length; s += COAST.stride) {
    const point = roadPointAt(road, s + rand() * COAST.drift);
    if (point.z < COAST.south || point.tx < COAST.alignment ||
        (point.x > COAST.west && point.x < COAST.east) || rand() < COAST.gap) continue;
    const stand = road.halfWidth + COAST.offset + rand() * COAST.spread;
    beds.push(scrubPatch(world, point, stand, rand));
    if (rand() < COAST.remote) beds.push(scrubPatch(world, point, stand + COAST.bank, rand));
  }
  return beds;
}

export function northBeds(world: World): Patch[] {
  const road = world.roads.find(({ id }) => id === COAST.road);
  if (!road) return [];
  const rand = seededRandom(NORTH.seed), beds: Patch[] = [];
  for (let s = 0; s < road.length; s += NORTH.stride) {
    const point = roadPointAt(road, s + rand() * NORTH.drift);
    if (point.z > NORTH.edge || Math.abs(point.nz) < COAST.alignment) continue;
    for (const { from, to, share } of NORTH.bands) {
      const offset = road.halfWidth + from + rand() * (to - from), planted = rand() < share;
      if (planted) beds.push(scrubPatch(world, point, -Math.sign(point.nz) * offset, rand));
    }
  }
  return beds;
}
