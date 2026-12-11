import { DRIFT_ZONES } from '../../sim/drift-zones.ts';
import { SPEED_TRAPS } from '../../sim/speed-traps.ts';
import type { Route } from '../../sim/world/gps.ts';
import { STOREFRONT } from '../../sim/world/storefront.ts';
import type { Garage, World as MalibuWorld } from '../../sim/world/world.ts';

export type GarageDestination =
  | { readonly kind: 'garage'; readonly garage: Garage }
  | { readonly kind: 'place'; readonly id: string; readonly label: string; readonly x: number; readonly z: number };

const RAMP_LABELS: Readonly<Record<string, string>> = {
  'beach-ramp': 'Ramp · Beach',
  'beach-kicker': 'Ramp · Pier Beach',
  'park-ramp': 'Ramp · Civic Park',
} as const;

export const GPS_LEG_TUNE = {
  offRoadTailMetres: 10,
  offRoadDirectMetres: 25,
} as const;

export function buildGarageDestinations(world: MalibuWorld): readonly GarageDestination[] {
  return [
    ...world.garages.map((g): GarageDestination => ({ kind: 'garage', garage: g })),
    ...Array.from(world.storefronts.values(), ({ id, label, x, z, nx, nz }): GarageDestination => ({
      kind: 'place', id, label, x: x + nx * STOREFRONT.approach, z: z + nz * STOREFRONT.approach,
    })),
    ...world.ramps.map((ramp): GarageDestination => ({
      kind: 'place', id: ramp.id, label: RAMP_LABELS[ramp.id] ?? `Ramp · ${ramp.id}`, x: ramp.x, z: ramp.z,
    })),
    { kind: 'place', id: 'pier', label: 'Malibu Pier', x: 700, z: 760 },
    { kind: 'place', id: 'latigo-canyon', label: 'Latigo Canyon', x: -900, z: -10 },
    ...DRIFT_ZONES.map((z): GarageDestination => ({ kind: 'place', id: `dz-${z.id}`, label: `Drift · ${z.name}`, x: z.gateA.x, z: z.gateA.z })),
    ...SPEED_TRAPS.map((t): GarageDestination => ({ kind: 'place', id: `trap-${t.id}`, label: `Trap · ${t.name}`, x: t.x, z: t.z })),
  ];
}

export function withOffRoadLeg(
  roadRoute: Route | null,
  focusX: number,
  focusZ: number,
  target: { readonly x: number; readonly z: number } | null,
): Route | null {
  if (!roadRoute || !target) return roadRoute;
  const last = roadRoute.points[roadRoute.points.length - 1];
  const tailDist = last ? Math.hypot(target.x - last[0], target.z - last[1]) : 0;
  if (tailDist <= GPS_LEG_TUNE.offRoadTailMetres) return roadRoute;
  if (roadRoute.metres <= GPS_LEG_TUNE.offRoadDirectMetres) {
    return { points: [[focusX, focusZ], [target.x, target.z]], metres: Math.hypot(target.x - focusX, target.z - focusZ) };
  }
  return { points: [...roadRoute.points, [target.x, target.z]], metres: roadRoute.metres + tailDist };
}
