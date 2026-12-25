import { boundsTouch, NEIGHBORHOOD, type Bounds, type GardenStrip, type HouseLot } from './neighborhoods.ts';
import { nearestRoad, type RoadIndex } from './roads.ts';
import { padBounds, yardFrame } from './yard-life.ts';

export const YARD_FENCES = { reach: 3, edge: 0.3, beside: 0.5, clearance: 0.15, step: 1 } as const;

const F = YARD_FENCES;

export function openYardSides(lot: HouseLot, lots: readonly HouseLot[]): (-1 | 1)[] {
  if (lot.walls.length === 0) return [];
  const frame = yardFrame(lot), garden = frame.span(lot.garden), fences = lot.walls.map((wall) => frame.span(wall));
  return ([-1, 1] as const).filter((side) => {
    const edge = side < 0 ? garden.u0 : garden.u1, beyond = frame.box(Math.min(edge, edge + side * F.reach), Math.max(edge, edge + side * F.reach), garden.d0 + 1, garden.d1 - 1);
    return !fences.some(({ u0, u1, d0, d1 }) => d1 - d0 > u1 - u0 && (u0 + u1) * side > 0) && !lots.some((other) => other !== lot && boundsTouch(beyond, other.yard, 0));
  });
}

function fenceSide(lot: HouseLot, side: -1 | 1): GardenStrip[] {
  const frame = yardFrame(lot), garden = frame.span(lot.garden), thick = NEIGHBORHOOD.wallThickness, height = NEIGHBORHOOD.wallHeight;
  const line = (side < 0 ? garden.u0 : garden.u1) - side * F.edge, start = garden.d0 - F.beside, end = garden.d1 - F.edge;
  const faces = lot.solids.map(({ bounds }) => frame.span(bounds)).filter(({ d0, d1 }) => d0 < start && d1 > start + thick).map(({ u0, u1 }) => side < 0 ? u0 : u1);
  if (faces.length === 0) return [];
  const face = side < 0 ? Math.min(...faces) : Math.max(...faces), inner = line - side * thick / 2;
  const run = { ...frame.box(line - thick / 2, line + thick / 2, start, end), height };
  return (inner - face) * side > 0 ? [run, { ...frame.box(Math.min(face, inner), Math.max(face, inner), start, start + thick), height }] : [run];
}

function onSidewalk(index: RoadIndex, { minX, maxX, minZ, maxZ }: Bounds): boolean {
  for (let x = minX; x < maxX + F.step; x += F.step) for (let z = minZ; z < maxZ + F.step; z += F.step) {
    const hit = nearestRoad(index, Math.min(x, maxX), Math.min(z, maxZ), 20);
    if (hit && hit.distance < hit.road.halfWidth + NEIGHBORHOOD.sidewalk) return true;
  }
  return false;
}

export function closeYards(index: RoadIndex, lots: readonly HouseLot[], blocks: readonly Bounds[]): HouseLot[] {
  const solids = lots.flatMap((lot) => lot.solids.map(({ bounds }) => ({ lot, bounds })));
  return lots.map((lot) => {
    const pads = [lot.drive, lot.path, lot.pool].flatMap((pad) => pad ? [padBounds(pad)] : []), own = [...lot.fittings, ...lot.hedges, ...pads];
    const added = openYardSides(lot, lots).flatMap((side) => {
      const strips = fenceSide(lot, side), blocked = strips.some((strip) => blocks.some((block) => boundsTouch(strip, block, F.clearance))
        || solids.some((solid) => solid.lot !== lot && boundsTouch(strip, solid.bounds, F.clearance)) || own.some((thing) => boundsTouch(strip, thing, 0)) || onSidewalk(index, strip));
      return blocked ? [] : strips;
    });
    return added.length > 0 ? { ...lot, walls: [...lot.walls, ...added] } : lot;
  });
}
