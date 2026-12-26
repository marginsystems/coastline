import { isUnderRoof } from '../../../sim/world/roof-cover.ts';
import type { World } from '../../../sim/world/world.ts';

type Light = (x: number, y: number, z: number) => number;

export function litRoomIn(world: World, lampLight: Light): Light {
  const store = world.grocery?.store.footprint;
  return (x, y, z) => {
    const inStore = store && x > store.minX && x < store.maxX && z > store.minZ && z < store.maxZ;
    const lit = inStore ? 1 : lampLight(x, y, z);
    return lit > 0 && isUnderRoof(world, x, y, z) ? lit : 0;
  };
}
