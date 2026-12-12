import type { World } from '../../../sim/world/world.ts';
import { seededRandom } from '../random.ts';
import { gardenPath, hasCourt, pathOffset } from './garden-path.ts';
import type { Crown } from './setback-planting.ts';
import { plantCrown } from './wall-bed.ts';

const BED = {
  seed: 52011, gap: 2.35, reach: 0.71, lead: 0.54, low: 0.31, variation: 0.46,
  swatch: [0, 2, 3, 0, 1, 0, 3, 0, 2], mass: 1.3, bank: 0.16, interval: 2, run: 6.6,
} as const;

export function gardenShrubs(world: World) {
  const plants: Crown[] = [];
  if (!hasCourt(world)) return plants;
  const random = seededRandom(BED.seed);
  for (const s of [-1, 1]) {
    for (const [i, { x, z, m, nx, nz }] of gardenPath.steps.entries()) {
      if ((i + (s > 0 ? 1 : 0)) % BED.interval) continue;
      if (Math.min(m, gardenPath.length - m) < BED.gap) continue;
      const { left, right, half } = pathOffset(m);
      const outer = s < 0 ? left : right;
      const wave = 0.45 + 0.26 * Math.cos(m * 0.52 + s) + 0.29 * Math.sin(m * 0.27 - s);
      const kind = BED.swatch[Math.floor(m / BED.run + (s + 1)) % BED.swatch.length] ?? 0;
      const put = (d: number, size: number, height: number, hue: number) =>
        plantCrown(world, plants, x + nx * s * d, z + nz * s * d, size, height, hue, random() * Math.PI * 2);
      if (wave > random()) {
        const width = BED.lead + BED.reach * wave;
        const d = Math.max(half + BED.reach + width, outer + BED.variation * random());
        put(d, width, width * (BED.mass + random() * BED.variation), random() < BED.bank ? kind : 0);
      }
      if (outer - half < BED.reach || random() > wave + BED.low) continue;
      const foot = BED.low + BED.variation * random();
      const d = half + BED.lead + foot + BED.variation * random();
      put(d, foot, foot * (BED.reach + random() * BED.variation), kind);
    }
  }
  return plants;
}
