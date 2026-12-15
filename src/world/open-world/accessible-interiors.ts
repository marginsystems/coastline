import * as THREE from 'three';
import { isUnderRoof } from '../../../sim/world/roof-cover.ts';
import type { World } from '../../../sim/world/world.ts';
import { buildDoorViews } from './door-views.ts';
import { buildHomeInteriorViews } from './home-interior-views.ts';
import { buildResidenceInteriorViews } from './residence-interior-views.ts';
import { buildShopInteriorViews } from './shop-interior-views.ts';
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
  const shops = buildShopInteriorViews(world);
  const residences = buildResidenceInteriorViews(world);
  group.add(doors.group, homes.group, standalones.group, shops.group, residences.group);
  return {
    group,
    update(x, z) {
      doors.update(x, z);
      shops.update(x, z);
      residences.update(x, z);
    },
    shelter(x, y, z) {
      return isUnderRoof(world, x, y, z) ? 1 : 0;
    },
    dispose() {
      doors.dispose();
      homes.dispose();
      standalones.dispose();
      shops.dispose();
      residences.dispose();
    },
  };
}
