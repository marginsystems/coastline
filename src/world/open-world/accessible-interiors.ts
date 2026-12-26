import * as THREE from 'three';
import { isUnderRoof } from '../../../sim/world/roof-cover.ts';
import type { GlassImpact } from '../../../sim/world/storefront.ts';
import type { World } from '../../../sim/world/world.ts';
import { setRoomLight } from '../../character/room-fill.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { freezeStaticTransforms } from '../../three-kit/freeze-static.ts';
import { buildDoorViews } from './door-views.ts';
import { createGlassShards } from './glass-shards.ts';
import { buildHomeInteriorViews } from './home-interior-views.ts';
import { buildHospitalInteriorViews } from './hospital-interior-views.ts';
import { buildInteriorLightRig } from './interior-lights.ts';
import { setInteriorNight } from './interior-materials.ts';
import { buildInteriorPropViews } from './interior-prop-views.ts';
import { litRoomIn } from './lit-room.ts';
import { buildOfficeFloorViews } from './office-floor-views.ts';
import { buildResidenceInteriorViews } from './residence-interior-views.ts';
import { buildShopInteriorViews } from './shop-interior-views.ts';
import { buildStandaloneInteriorViews } from './standalone-interior-views.ts';

export interface AccessibleInteriorsView {
  readonly group: THREE.Group;
  setNight(night: number): void;
  spawnGlassShatter(x: number, y: number, z: number, yaw: number, width: number, height: number, nx: number, nz: number): void;
  update(x: number, z: number, y?: number, seconds?: number): void;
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
  const hospitals = buildHospitalInteriorViews(world);
  const props = buildInteriorPropViews(world);
  const lights = buildInteriorLightRig([
    ...homes.lamps,
    ...standalones.lamps,
    ...shops.lamps,
    ...offices.lamps,
    ...residences.lamps,
    ...hospitals.lamps,
  ]);
  const glassBursts = [211, 463, 787].map((seed) => ({
    ...createGlassShards(seed, 28, 'away-from-wall'),
    start: -10,
    width: 1.2,
    height: 2.2,
    impact: null as GlassImpact | null,
  }));
  let nextBurst = 0;
  let clockSeconds = 0;
  let nightShare = 0;
  const litRoom = litRoomIn(world, lights.roomLight);
  setRoomLight((x, y, z) => nightShare > 0 ? nightShare * litRoom(x, y, z) : 0);
  const geometryGroups = [doors.group, homes.group, standalones.group, shops.group, offices.group, residences.group, hospitals.group, props.group];
  for (const part of geometryGroups) {
    part.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.layers.set(UNREFLECTED_LAYER);
    });
  }
  for (const staticInterior of [homes.group, standalones.group, shops.group, offices.group, residences.group, hospitals.group, props.group]) {
    freezeStaticTransforms(staticInterior);
  }
  group.add(...geometryGroups, ...glassBursts.map((b) => b.mesh), lights.group);
  return {
    group,
    setNight(night) {
      nightShare = night;
      setInteriorNight(night);
      lights.setNight(night);
    },
    spawnGlassShatter(x, y, z, yaw, width, height, nx, nz) {
      const burst = glassBursts[nextBurst];
      nextBurst = (nextBurst + 1) % glassBursts.length;
      if (!burst) return;
      const bottom = Math.max(0, y - height * 0.5);
      burst.mesh.position.set(x + nx * 0.02, bottom, z + nz * 0.02);
      burst.mesh.rotation.y = yaw;
      burst.mesh.updateMatrix();
      burst.mesh.updateMatrixWorld(true);
      burst.start = clockSeconds;
      burst.width = Math.max(0.4, width);
      burst.height = Math.max(0.6, height);
      burst.impact = {
        u: 0,
        y: Math.max(0.1, y - bottom),
        inwardSpeed: 9.5,
        lateralSpeed: 2.2,
      };
    },
    update(x, z, y = 0, seconds = clockSeconds) {
      clockSeconds = seconds;
      doors.update(x, z);
      standalones.update(x, z);
      shops.update(x, z);
      offices.update(x, z);
      residences.update(x, z);
      hospitals.update(x, z);
      homes.update(x, z);
      props.update(x, z);
      lights.update(x, y, z, isUnderRoof(world, x, y, z));
      for (const burst of glassBursts) {
        burst.update(clockSeconds - burst.start, burst.impact, burst.width, burst.height);
      }
    },
    shelter(x, y, z) {
      return isUnderRoof(world, x, y, z) ? 1 : 0;
    },
    dispose() {
      setRoomLight(null);
      doors.dispose();
      homes.dispose();
      standalones.dispose();
      shops.dispose();
      offices.dispose();
      residences.dispose();
      hospitals.dispose();
      props.dispose();
      lights.dispose();
      for (const burst of glassBursts) {
        burst.mesh.geometry.dispose();
        if (burst.mesh.material instanceof THREE.Material) burst.mesh.material.dispose();
      }
    },
  };
}
