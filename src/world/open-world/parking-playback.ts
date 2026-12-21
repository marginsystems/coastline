import { parkingKey, type ParkingPose } from '../../../net/citizen-wire.ts';
import type { TrafficPlayback } from '../../../net/contact-playback.ts';
import type { ParkedDestinationCar } from '../../../sim/world/citizen-steps.ts';
import type { World } from '../../../sim/world/world.ts';
import { CITIZEN_SHOT } from './citizen-activity-queries.ts';

export function stepParkingPlayback(
  view: TrafficPlayback,
  displaced: Map<number, ParkingPose>,
  parked: readonly ParkedDestinationCar[],
  world: World,
  visible: (index: number) => boolean,
): boolean {
  let refresh = false;
  for (const [id] of view.upcomingParking?.() ?? []) {
    if (displaced.has(id)) continue;
    const index = -CITIZEN_SHOT.drivewayIdOffset - id;
    const origin = id >= 0 ? parked.find(car => car.citizenId === id)
      : world.houseLots[index]?.car && visible(index) ? world.houseLots[index]?.car : undefined;
    if (!origin) continue;
    displaced.set(id, [id, origin.x, origin.z, origin.yaw, 0, 0]);
    if (id < 0) refresh = true;
  }
  for (const [id, x, z, yaw, vx, vz] of displaced.values()) {
    const pose = view(parkingKey(id), { x, z, yaw, speed: Math.hypot(vx, vz), steer: 0 });
    displaced.set(id, [id, pose.x, pose.z, pose.yaw, vx, vz]);
  }
  return refresh;
}
