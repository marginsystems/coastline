import * as THREE from 'three';
import { marketBodies } from './market-bodies.ts';
import { lerp } from '../../../sim/math.ts';
import type { World } from '../../../sim/world/world.ts';
import { GROCERY_INTERIOR } from './grocery-interior.ts';
import { buildGroceryLot, GROCERY_LOT_LOOK } from './grocery-lot.ts';
import { buildGroceryStore, GROCERY_STORE_LOOK } from './grocery-store.ts';

export interface GroceryView {
  readonly group: THREE.Group;
  readonly overlays: readonly THREE.Object3D[];
  update(x: number, z: number, seconds: number, day: number): void;
}

export function buildGrocery(world: World): GroceryView {
  const group = new THREE.Group();
  group.name = 'Saltgrass Market site';
  const plan = world.grocery;
  if (!plan) return { group, overlays: [], update: () => undefined };
  const moving = marketBodies(world, plan);
  const lot = buildGroceryLot(plan, moving);
  const store = buildGroceryStore(plan.store, moving, world.doors);
  moving.verify();
  group.add(lot.group, store.group);
  return {
    group,
    overlays: [...lot.overlays, ...store.overlays],
    update(x, z, seconds, day) {
      moving.update();
      lot.update(x, z);
      store.update(x, z, seconds);
      const night = 1 - day;
      lot.lamps.emissiveIntensity = lerp(GROCERY_LOT_LOOK.lamp.day, GROCERY_LOT_LOOK.lamp.night, night);
      const sign = lerp(GROCERY_STORE_LOOK.signDay, GROCERY_STORE_LOOK.signNight, night);
      store.sign.emissiveIntensity = sign;
      for (const material of lot.signs) material.emissiveIntensity = sign;
      const lit = lerp(GROCERY_INTERIOR.light.day, GROCERY_INTERIOR.light.night, night);
      for (const material of store.lit) material.emissiveIntensity = lit;
    },
  };
}
