import { M } from '../dmath.ts';
import type { LoosePart, LooseProp } from './loose-props.ts';
import { roadPointAt, type Road } from './roads.ts';

const LAMP = { foot: 0.21, globe: 0.182, globeY: 3.239, hood: 0.21 } as const;

export const PIER = {
  spans: [[13, 24], [57, 92], [97, Infinity]],
  clearEnd: 1, setback: 0.21, bay: 3.05, joint: 0.024,
  height: 1.09, post: 0.16, railWidth: 0.105, railHeight: 0.1,
  levels: [0.2, 0.48, 0.76, 1.0], lampEvery: 9, lampGap: 0.53, lampHeight: 3.52,
  ...LAMP,
  lampSegments: [[0, 0.065, LAMP.foot], [0.065, 0.56, 0.107], [0.56, 2.88, 0.063],
    [2.88, 3.057, 0.14], [3.057, 3.35, LAMP.globe], [3.35, 3.395, LAMP.hood], [3.395, 3.52, 0.133]],
} as const;

export function planPier(roads: readonly Road[]): LooseProp[] {
  const result: LooseProp[] = [];
  const p = PIER;
  for (const road of roads) {
    if (road.kind !== 'pier') continue;
    for (const [from, to] of p.spans) {
      const run = Math.min(to, road.length - p.clearEnd) - from;
      if (run < p.bay) continue;
      const count = Math.ceil(run / p.bay), stride = run / count;
      for (const side of [-1, 1]) {
        const lateral = side * (road.halfWidth - p.setback);
        const place = (s: number, model: LooseProp['model'], width: number, height: number, length: number, parts?: LoosePart[]) => {
          const { x, z, tx, tz, nx, nz } = roadPointAt(road, s);
          result.push({ kind: 'loose', model, x: x + nx * lateral, z: z + nz * lateral, y: 0, yaw: M.atan2(tx, tz),
            halfWidth: width / 2, halfLength: length / 2, height, parts });
        };
        for (let i = 0; i < count; i++) {
          const start = from + i * stride;
          const gap = i % p.lampEvery === 0 ? p.lampGap : 0;
          if (gap) {
            const parts = p.lampSegments.map(([base, top, radius]): LoosePart => ({
              x: 0, y: (base + top - p.lampHeight) / 2, z: 0, size: [radius * 2, top - base, radius * 2],
            }));
            place(start + gap / 2, 'pier-light', p.hood * 2, p.lampHeight, p.hood * 2, parts);
          }
          const length = stride - p.joint - gap;
          const parts: LoosePart[] = [{ x: 0, y: 0, z: 0, size: [p.post, p.height, p.post] }];
          for (const y of p.levels) parts.push({ x: 0, y: y - p.height / 2, z: 0, size: [p.railWidth, p.railHeight, length] });
          place(start + (stride + gap) / 2, 'pier-rail', p.post, p.height, length, parts);
        }
      }
    }
  }
  return result;
}
