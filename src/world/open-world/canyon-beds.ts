import { roadPointAt } from '../../../sim/world/roads.ts';
import type { World } from '../../../sim/world/world.ts';
import { seededRandom } from '../random.ts';
import type { Crown } from './setback-planting.ts';
import { plantCrown } from './wall-bed.ts';

const SCRUB = {
  seed: 37285, start: 29, interval: 12, wander: 9, setback: 6.6, depth: 18, skip: 0.09,
  count: 5, extra: 6, distant: 0.29, stride: 1.62, belt: 3.1, sand: 0.61, drift: 1.6,
  width: 0.62, wide: 1.29, height: 0.62, tall: 0.75, sage: 0.57, seedRange: 2147483647,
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
        const cx = x + nx * d, cz = z + nz * d;
        const seed = Math.floor(rand() * SCRUB.seedRange);
        const count = SCRUB.count + Math.floor(rand() * SCRUB.extra);
        const radius = Math.hypot(count * SCRUB.stride / 2 + SCRUB.drift, SCRUB.belt);
        let crowns: Crown[] | undefined;
        beds.push({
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
        });
      }
    }
  }
  return beds;
}
