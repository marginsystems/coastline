import * as THREE from 'three';
import { isUnderRoof } from '../../../sim/world/roof-cover.ts';
import type { World } from '../../../sim/world/world.ts';
import { buildDoorViews } from './door-views.ts';
import { buildHomeInteriorViews } from './home-interior-views.ts';
import { buildStandaloneInteriorViews } from './standalone-interior-views.ts';

export interface AccessibleInteriorsView {
  readonly group: THREE.Group;
  update(x: number, z: number): void;
  shelter(x: number, y: number, z: number): number;
  dispose(): void;
}

export function buildAccessibleInteriors(world: World): AccessibleInteriorsView {
  const group = new THREE.Group();
  group.name = 'Accessible building interiors and doors';
  const doors = buildDoorViews(world.doors, world.storefronts, world.looseMotions);
  const homes = buildHomeInteriorViews(world);
  const standalones = buildStandaloneInteriorViews(world);
  group.add(doors.group, homes.group, standalones.group);
  return {
    group,
    update(x, z) {
      doors.update(x, z);
    },
    shelter(x, y, z) {
      return isUnderRoof(world, x, y, z) ? 1 : 0;
    },
    dispose() {
      doors.dispose();
      homes.dispose();
      standalones.dispose();
    },
  };
}
