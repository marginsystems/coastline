import { STREET_CROSSING } from '../../../sim/world/town.ts';
import type { World } from '../../../sim/world/world.ts';
import { onAnyRoad, roadSample } from '../../../sim/world/roads.ts';
import type { SceneryPlacement } from '../scenery-models.ts';
import { garageApronDistance } from './town-curbs.ts';

const SHOP_DELIVERY = { boxWidth: 0.62, frontage: 0.36, doorClearance: 0.6 };

const HYDRANTS = { every: 3, fromLamp: 3, setback: 1.8, width: 0.39, drivewayClearance: 2 };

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
  for (const { road, lamps } of world.lampRows) {
    if (road.kind !== 'street') continue;
    for (const [index, lamp] of lamps.entries()) {
      if (index % HYDRANTS.every !== 0) continue;
      const frame = roadSample(road, lamp.index);
      const lateral = Math.sign(lamp.lateral) * (road.halfWidth + HYDRANTS.setback);
      const x = frame.x + frame.nx * lateral + frame.tx * HYDRANTS.fromLamp;
      const z = frame.z + frame.nz * lateral + frame.tz * HYDRANTS.fromLamp;
      if (onAnyRoad(world.index, x, z, HYDRANTS.width / 2)) continue;
      if (world.garages.some((garage) => garageApronDistance(garage, x, z) < HYDRANTS.drivewayClearance)) continue;
      spots.push({ model: 'hydrant', x, z, y: STREET_CROSSING.walkY, yaw: lamp.yaw, width: HYDRANTS.width });
    }
  }
  return spots;
}
