import { M } from './dmath.ts';
import type { World } from './world.ts';

export const SIGHT = { farMetres: 255, eyeHeight: 1.52, bodyHeight: 1.1, slackMetres: 3.5 } as const;

interface Spot {
  readonly x: number;
  readonly z: number;
}

export interface SightLimits {
  readonly always: number;
  readonly never?: number;
}

export function canSee(world: Pick<World, 'groundAt' | 'shotRayDist'>, viewer: Spot & { readonly y: number }, at: Spot, limits: SightLimits): boolean {
  const dx = at.x - viewer.x, dz = at.z - viewer.z, gap = M.hypot(dx, dz);
  if (gap <= limits.always) return true;
  if (gap >= (limits.never ?? SIGHT.farMetres)) return false;
  const eye = { x: viewer.x, y: viewer.y + SIGHT.eyeHeight, z: viewer.z };
  const rise = world.groundAt(at.x, at.z) + SIGHT.bodyHeight - eye.y, reach = M.hypot(gap, rise);
  return world.shotRayDist(eye, { x: dx / reach, y: rise / reach, z: dz / reach }, reach) >= reach - SIGHT.slackMetres;
}
