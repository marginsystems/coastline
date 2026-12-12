import { M } from '../dmath.ts';
import type { LooseProp } from './loose-props.ts';
import { roadPointAt, type Road } from './roads.ts';
import { TOWN, type Crossing } from './town.ts';
import { HIGHWAY_GUIDES } from './town-fixtures.ts';

export const HIGHWAY_RAIL = {
  approach: 63, spacing: 3.85, setback: 1.04, joint: 0.012, halfWidth: 0.157, height: 0.81,
  markerEvery: 4, post: 0.142, spine: 0.081, face: -0.095, sheetHeight: 0.312, level: 0.625,
} as const;

export function highwayRails(road: Road, crossings: readonly Crossing[]) {
  const { approach, spacing, setback, joint, halfWidth, height, markerEvery, face, sheetHeight, level, post, spine } = HIGHWAY_RAIL;
  return HIGHWAY_GUIDES.positions.flatMap(([at, direction]) => {
    const lateral = -direction * (road.halfWidth + setback);
    const edge = (s: number) => {
      const p = roadPointAt(road, s);
      return { x: p.x + lateral * p.nx, z: p.z + lateral * p.nz };
    };
    const count = Math.round(2 * approach / spacing);
    const start = at - spacing * count / 2;
    return Array.from({ length: count }, (_, i) => {
      const a = edge(start + i * spacing), b = edge(start + (i + 1) * spacing);
      const dx = b.x - a.x, dz = b.z - a.z;
      const halfLength = (M.hypot(dx, dz) - joint) / 2;
      const prop: LooseProp = {
        kind: 'loose', model: 'guardrail', x: (a.x + b.x) / 2, y: 0, z: (a.z + b.z) / 2,
        yaw: M.atan2(-direction * dx, -direction * dz), halfWidth, halfLength, height,
        parts: [
          { x: face, y: level - height / 2, z: 0, size: [0.1, sheetHeight, 2 * halfLength] },
          { x: spine, y: 0, z: 0, size: [post, height, post] },
        ],
      };
      return { prop, marker: i % markerEvery === 0 };
    }).filter((_, i) => !crossings.some(c => c.road === road &&
      Math.abs(c.s - (start + (i + 0.5) * spacing)) < (TOWN.sidewalkPad + spacing) / 2));
  });
}

export const GUIDE = {
  width: 7.5, height: 2.1, y: 4.1, depth: 0.11, backingFraction: 0.58, postWidth: 0.24,
  postTopFraction: 0.37, foot: [0.36, 0.24, 0.36],
} as const;

export function guideAssembly(shaft: LooseProp, facing: number, offset: number): LooseProp {
  const { width, height, y, depth, backingFraction, postWidth, postTopFraction, foot } = GUIDE;
  const top = y + height * postTopFraction, centre = shaft.height / 2;
  const upperEdge = y + height / 2;
  return {
    ...shaft, sweepRadius: M.hypot(upperEdge, width / 2) + offset + shaft.halfLength,
    parts: [
      { x: 0, y: foot[1] / 2 - centre, z: 0, size: foot },
      { x: 0, y: top / 2 - centre, z: 0, size: [postWidth, top, postWidth] },
      { x: 0, y: y - centre, z: facing * (offset - depth * backingFraction), size: [width, height, depth] },
    ],
  };
}
