import type { Road } from '../../sim/world/roads.ts';
import type { RoofHeightGrid } from '../../sim/world/roof-cover.ts';

export const RAIN_ROAD = {
  columns: 4,
  rows: 2,
  inset: 0.3,
  spacing: 2.8,
} as const;

export function stampRainRoads(grid: RoofHeightGrid, roads: readonly Road[]) {
  const { columns, rows } = RAIN_ROAD;
  const width = grid.size * columns, height = grid.size * rows;
  const stepX = grid.spanX / width, stepZ = grid.spanZ / height;
  const guard = Math.hypot(stepX, stepZ) * 0.5 + RAIN_ROAD.inset;
  const data = grid.data.slice();
  for (const road of roads) {
    if (road.kind === 'pier' || road.halfWidth <= guard) continue;
    const step = Math.max(1, Math.floor(Math.min(RAIN_ROAD.spacing, road.halfWidth - guard) / road.spacing));
    for (let sample = 0; sample < road.samples.length; sample += step) {
      const centre = road.samples[sample];
      if (!centre) continue;
      const span = road.closed ? road.halfWidth : Math.min(road.halfWidth, centre.s, road.length - centre.s);
      const radius = span - guard;
      if (radius <= 0) continue;
      const x = centre.x - grid.minX, z = centre.z - grid.minZ;
      const firstX = Math.max(0, Math.ceil((x - radius) / stepX - 0.5));
      const firstZ = Math.max(0, Math.ceil((z - radius) / stepZ - 0.5));
      const lastX = Math.min(width - 1, Math.floor((x + radius) / stepX - 0.5));
      const lastZ = Math.min(height - 1, Math.floor((z + radius) / stepZ - 0.5));
      for (let j = firstZ; j <= lastZ; j++) {
        const dz = (j + 0.5) * stepZ - z;
        const reach = radius * radius - dz * dz;
        const row = Math.floor(j / rows) * grid.size;
        for (let i = firstX; i <= lastX; i++) {
          const dx = (i + 0.5) * stepX - x;
          if (dx * dx > reach) continue;
          const at = (row + Math.floor(i / columns)) * 4;
          if (data[at] || data[at + 1]) continue;
          const bit = (j % rows) * columns + (i % columns);
          data[at + 2] = (data[at + 2] ?? 0) | (1 << bit);
        }
      }
    }
  }
  return data;
}
