import type { Bounds, HouseLot, HouseStyle } from '../../../sim/world/neighborhoods.ts';
import { yardFrame } from '../../../sim/world/yard-life.ts';

export interface FrontBed {
  readonly u0: number;
  readonly u1: number;
  readonly face: number;
  readonly sill: number;
}

export const FRONT_BED = { depth: 1.2 } as const;

export const FRONT_BEDS: Record<HouseStyle, readonly FrontBed[]> = {
  stucco: [{ u0: -7.9, u1: -3.3, face: 0, sill: 0.78 }, { u0: 0.5, u1: 2.3, face: 0, sill: 0.9 }],
  craftsman: [{ u0: -7.4, u1: -3.4, face: 2.36, sill: 0.9 }, { u0: -1.3, u1: 2, face: 2.36, sill: 0.9 }],
  modern: [{ u0: -7.9, u1: -0.7, face: 0.05, sill: 0.55 }],
  cottage: [{ u0: -6.8, u1: -2.6, face: 0, sill: 0.8 }, { u0: -2.3, u1: -0.8, face: -1.45, sill: 0.8 }],
  spanish: [{ u0: -8.8, u1: -4.4, face: 0, sill: 0.7 }, { u0: -0.4, u1: 2.9, face: -0.5, sill: 0.85 }],
  ranch: [{ u0: -10.8, u1: -6.8, face: 0.14, sill: 0.9 }, { u0: -6.5, u1: -2.1, face: 1.9, sill: 0.8 }, { u0: 1.35, u1: 4.2, face: 0.14, sill: 0.9 }],
  duplex: [{ u0: -7.4, u1: -0.6, face: 0, sill: 0.62 }],
  colonial: [{ u0: -8, u1: -4, face: 0, sill: 0.82 }, { u0: -1.2, u1: 2.9, face: 0, sill: 0.82 }],
  apartments: [{ u0: -11.8, u1: -5.5, face: 0, sill: 0.95 }, { u0: 9.8, u1: 11.8, face: 0, sill: 0.95 }],
};

export function frontBeds(lot: HouseLot): { readonly bounds: Bounds; readonly sill: number }[] {
  const frame = yardFrame(lot), across = (lot.mirrored ? -1 : 1) * lot.scale;
  return FRONT_BEDS[lot.style].map(({ u0, u1, face, sill }) => ({
    bounds: frame.box(u0 * across, u1 * across, -face * lot.scale - FRONT_BED.depth, -face * lot.scale), sill,
  }));
}
