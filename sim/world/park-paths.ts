import type { WorldMap } from './malibu.ts';
import { MALIBU } from './malibu.ts';

export const PARK_PATH = {
  halfWidth: 1.52, shoulder: 0.32, reach: 90.52, mouth: 3.3, nearGate: 6,
  routes: [[52, 48, 55, 64, 58, 64, 59, 43, 47, 55], [27, 35, 31, 13, 4, 10, 13, 14, 16, 17]],
} as const;

export function parkPaths(map: WorldMap) {
  if (map.id !== MALIBU.id) return [];
  return map.parks.flatMap(([x, z], i) => {
    const route = PARK_PATH.routes[i];
    if (!route) return [];
    const at = (offset: number) => {
      const r = Math.max(0, Math.min(1, (offset + PARK_PATH.reach) / (2 * PARK_PATH.reach))) * (route.length - 1);
      const j = Math.min(route.length - 2, Math.floor(r)), t = r - j;
      const a = route[j] ?? 0, b = route[j + 1] ?? a;
      const m = j === 0 ? 0 : (b - (route[j - 1] ?? a)) / 2;
      const n = j === route.length - 2 ? 0 : ((route[j + 2] ?? b) - a) / 2;
      return x + a + (b - a) * t * t * (3 - 2 * t) + t * (1 - t) * ((1 - t) * m - t * n);
    };
    return [{ x, z, at }];
  });
}

export type ParkPaths = ReturnType<typeof parkPaths>;

export function onParkPath(paths: ParkPaths, x: number, z: number, margin = 0) {
  for (const path of paths) {
    if (Math.abs(z - path.z) > PARK_PATH.reach + margin || Math.abs(x - path.x) > PARK_PATH.reach + margin) continue;
    if (Math.abs(x - path.at(z - path.z)) < PARK_PATH.halfWidth + margin) return true;
  }
  return false;
}
