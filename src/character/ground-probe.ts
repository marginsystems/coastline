import { onAnyRoad } from '../../sim/world/roads.ts';
import { curbHeightAt } from '../../sim/world/street-edge.ts';
import { WORLD_PHYS, type World } from '../../sim/world.ts';
import type { GroundProbe } from './foot-plant.ts';

const SURFACE = { depth: 1.4, pavementTolerance: 0.006, paintHeight: 0.012, nearDistance: 60 } as const;

export function distantRig(player: { x: number; z: number }, x: number, z: number): boolean {
  return (player.x - x) ** 2 + (player.z - z) ** 2 > SURFACE.nearDistance ** 2;
}

export function groundProbeFor(world: World): GroundProbe {
  return (x, y, z) => {
    const hit = world.groundBelow(x, y, z, SURFACE.depth);
    if (hit === null || hit > WORLD_PHYS.sidewalkCurbHeight + SURFACE.pavementTolerance) return hit;
    const curb = curbHeightAt(world.malibu, x, z);
    const sidewalkBox = Math.abs(hit - WORLD_PHYS.sidewalkCurbHeight) < SURFACE.pavementTolerance;
    if (curb > 0 && sidewalkBox) return curb;
    if (curb > 0) return Math.max(hit, curb);
    if ((sidewalkBox || Math.abs(hit) < SURFACE.paintHeight) && onAnyRoad(world.malibu.index, x, z)?.kind === 'street') return SURFACE.paintHeight;
    return hit;
  };
}
