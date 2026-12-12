import * as THREE from 'three';
import type { GroceryPlan } from '../../../sim/world/grocery.ts';
import type { Fixture } from '../../../sim/world/grocery-store.ts';
import type { World } from '../../../sim/world/world.ts';
import { propInstances } from './prop-instances.ts';

export type MarketBodies = ReturnType<typeof marketBodies>;

export function marketBodies(world: World, plan: GroceryPlan) {
  const moving = propInstances(world);
  const bound = new Set<Fixture>();
  function owner(spot: Fixture) {
    const prop = plan.bodies.get(spot);
    if (!prop) throw new Error('No moving body for Saltgrass ' + spot.kind);
    bound.add(spot);
    return prop;
  }
  return {
    batch(mesh: THREE.InstancedMesh, spots: readonly Fixture[]) {
      if (spots.length !== 0 && mesh.count === 0) throw new Error('Empty ' + mesh.name);
      return moving.batch(mesh, spots.map((spot) => ({ prop: owner(spot) })));
    },
    single<T extends THREE.Object3D>(mesh: T, spot: Fixture): T {
      const prop = owner(spot);
      mesh.updateMatrix();
      const rest = mesh.matrix.clone();
      mesh.matrixAutoUpdate = false;
      moving.link(prop, (delta) => {
        mesh.matrix.multiplyMatrices(delta, rest);
        mesh.matrixWorldNeedsUpdate = true;
      });
      return mesh;
    },
    nearby(spots: readonly Fixture[], x: number, z: number, reach: number) {
      return spots.some((spot) => {
        const prop = plan.bodies.get(spot);
        const pose = (prop && world.looseMotions.get(prop)) ?? spot;
        return (pose.x - x) ** 2 + (pose.z - z) ** 2 < reach ** 2;
      });
    },
    verify() {
      for (const spot of plan.bodies.keys()) {
        if (!bound.has(spot)) throw new Error('Unbound Saltgrass ' + spot.kind);
      }
    },
    update: moving.update,
  };
}
