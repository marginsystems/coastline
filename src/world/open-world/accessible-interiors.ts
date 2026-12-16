import * as THREE from 'three';
import { isUnderRoof } from '../../../sim/world/roof-cover.ts';
import type { World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { buildDoorViews } from './door-views.ts';
import { buildHomeInteriorViews } from './home-interior-views.ts';
import { buildInteriorLightRig } from './interior-lights.ts';
import { buildInteriorPropViews } from './interior-prop-views.ts';
import { buildOfficeFloorViews } from './office-floor-views.ts';
import { buildResidenceInteriorViews } from './residence-interior-views.ts';
import { buildShopInteriorViews } from './shop-interior-views.ts';
import { buildStandaloneInteriorViews } from './standalone-interior-views.ts';

export interface AccessibleInteriorsView {
  readonly group: THREE.Group;
  update(x: number, z: number, y?: number): void;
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
  const offices = buildOfficeFloorViews(world);
  const residences = buildResidenceInteriorViews(world);
  const props = buildInteriorPropViews(world);
  const lights = buildInteriorLightRig([
    ...homes.lamps,
    ...standalones.lamps,
    ...shops.lamps,
    ...offices.lamps,
    ...residences.lamps,
  ]);
  const geometryGroups = [doors.group, homes.group, standalones.group, shops.group, offices.group, residences.group, props.group];
  for (const part of geometryGroups) {
    part.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.layers.set(UNREFLECTED_LAYER);
    });
  }
  group.add(...geometryGroups, lights.group);
  return {
    group,
    update(x, z, y = 0) {
      doors.update(x, z);
      shops.update(x, z);
      offices.update(x, z);
      residences.update(x, z);
      props.update(x, z);
      lights.update(x, y, z, isUnderRoof(world, x, y, z));
    },
    shelter(x, y, z) {
      return isUnderRoof(world, x, y, z) ? 1 : 0;
    },
    dispose() {
      doors.dispose();
      homes.dispose();
      standalones.dispose();
      shops.dispose();
      offices.dispose();
      residences.dispose();
      props.dispose();
      lights.dispose();
    },
  };
}
