import { M } from '../dmath.ts';
import type { HomeLayout } from './home-layout.ts';

export const PORCH = {
  depths: [1.25, 2.3, 1.65, 1.56], widths: [6.6, 7.55, 5.8, 6.2],
  heights: [2.93, 2.96, 2.87, 2.85], share: 0.39, step: 0.136, tread: 0.365,
  column: [0.19, 0.255, 0.154, 0.184], shoulder: 0.29, inset: 0.205,
  plinth: 0.715, opening: 2.17, handrail: 1.147, cap: 0.081, railDepth: 0.109,
  beam: 0.17, roof: 0.105, overhang: 0.21, plinthSpread: 0.128,
} as const;

export function porchLayout(home: HomeLayout, form: number) {
  const width = Math.min(home.width * PORCH.share, PORCH.widths[form] ?? PORCH.widths[0]);
  const depth = PORCH.depths[form] ?? PORCH.depths[0];
  const top = PORCH.heights[form] ?? PORCH.heights[0];
  const post = PORCH.column[form] ?? PORCH.column[0];
  const plinth = post + PORCH.plinthSpread;
  const floor = PORCH.step * 2;
  const axis = width / 2 - PORCH.shoulder;
  const stand = depth - PORCH.inset;
  const opening = Math.min(width - 2 * PORCH.shoulder - plinth, PORCH.opening);
  const enclosed = form === 1 || form === 3;
  const entry = home.entry.x;
  const slab = (u: number, low: number, high: number, out: number, w: number, d: number) =>
    ({ u: entry + u, y: (low + high) / 2, outset: out, size: [w, high - low, d] as const });
  const decking = slab(0, 0, floor, depth / 2, width, depth);
  const tread = slab(0, 0, PORCH.step, depth + PORCH.tread / 2, opening, PORCH.tread);
  const supports = [-1, 1].map(side => {
    const centre = side * axis;
    const run = axis - post / 2 - opening / 2;
    return {
      side, foot: slab(centre, floor, PORCH.plinth, stand, plinth, plinth),
      post: slab(centre, PORCH.plinth, top - PORCH.beam, stand, post, post),
      rail: enclosed ? slab(side * (opening + run) / 2, floor, PORCH.handrail, stand, run, PORCH.railDepth) : null,
    };
  });
  const beam = slab(0, top - PORCH.beam, top, stand, width, post);
  const canopy = slab(0, top, top + PORCH.roof, (depth + PORCH.overhang) / 2, width + PORCH.overhang * 2, depth + PORCH.overhang);
  return { decking, tread, supports, beam, canopy, entry, opening, width, depth, top, stand, floor };
}

export function porchObstacles(home: HomeLayout, form: number) {
  const { decking, tread, supports, beam, canopy } = porchLayout(home, form);
  const c = M.cos(home.yaw), s = M.sin(home.yaw);
  const spans = supports.flatMap(({ foot, post, rail }) => rail ? [foot, post, rail] : [foot, post]);
  return [decking, tread, beam, canopy, ...spans].map(({ u, y, outset, size: [w, h, d] }) => {
    const v = home.depth / 2 + outset;
    return {
      kind: 'building-trim' as const, x: home.x + u * c + v * s, y: y - h / 2, z: home.z - u * s + v * c,
      yaw: home.yaw, height: h, halfWidth: w / 2, halfLength: d / 2,
    };
  });
}
