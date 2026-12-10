import * as THREE from 'three';
import { fallenHydrantPose, HYDRANT_FALL } from '../../../sim/world/hydrant-fall.ts';
import type { World } from '../../../sim/world/world.ts';
import { sceneryModels, type SceneryPlacement } from '../scenery-models.ts';

const SHOP_DELIVERY = { boxWidth: 0.62, frontage: 0.36, doorClearance: 0.6 };

export function streetProps(world: World): SceneryPlacement[] {
  const spots: SceneryPlacement[] = [];
  for (const block of world.blocks) {
    const building = block.streetBuilding;
    if (!building) continue;
    const { model, x, z, yaw, width, depth } = building;
    spots.push({ model, x, z, yaw, width, y: 0 });
    if (model === 'brick-shop') {
      spots.push({ model: 'delivery-box', x: x + width * SHOP_DELIVERY.frontage, y: 0, z: z + depth / 2 + SHOP_DELIVERY.doorClearance,
        yaw, width: SHOP_DELIVERY.boxWidth });
    }
  }
  return spots;
}

export function buildHydrants(world: World) {
  const views = new Map<SceneryPlacement, { setTransform(matrix: THREE.Matrix4): void; elapsed: number }>();
  const group = sceneryModels(world.scenery.hydrants, false, {
    reach: HYDRANT_FALL.reach,
    register(spot, setTransform) {
      views.set(spot, { setTransform, elapsed: 0 });
    },
  });
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), size = new THREE.Vector3();
  const orientation = new THREE.Quaternion();
  return {
    group,
    update() {
      for (const [hydrant, fall] of world.hydrantFalls) {
        const view = views.get(hydrant);
        if (!view || view.elapsed === fall.elapsed) continue;
        const { pivot, rotation } = fallenHydrantPose(hydrant, fall);
        position.set(pivot.x, pivot.y, pivot.z);
        orientation.set(rotation.x, rotation.y, rotation.z, rotation.w);
        matrix.compose(position, orientation, size.setScalar(hydrant.width));
        view.setTransform(matrix);
        view.elapsed = fall.elapsed;
      }
    },
  };
}
