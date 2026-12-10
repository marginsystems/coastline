import type { World } from '../../../sim/world/world.ts';
import type { SceneryPlacement } from '../scenery-models.ts';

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
  spots.push(...world.scenery.hydrants);
  return spots;
}
