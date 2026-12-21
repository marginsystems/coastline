import type { CitizenVehicleCollider, CitizenVehicleImpact } from '../../../sim/citizen-contacts.ts';
import { returnToTraffic, type ContactReturn } from '../../../sim/world/contact-return.ts';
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

const PARKING = { drag: 2.35, hold: 0.65, minimum: 0.35 } as const;
interface SlidingCar {
  origin: ParkingPose;
  x: number; z: number; yaw: number;
  vx: number; vz: number; spin: number; hold: number;
  handoff: ContactReturn;
}

export function createParkingMotion() {
  const local = new Map<number, SlidingCar>();
  const displaced = new Map<number, ParkingPose>();
  const server = new Map<number, ParkingPose>();
  function receive(rows: readonly ParkingPose[] = []) {
    const removed = new Set(displaced.keys());
    server.clear();
    displaced.clear();
    for (const pose of rows) server.set(pose[0], pose);
    for (const [id, pose] of server) displaced.set(id, pose);
    for (const [id, car] of local) displaced.set(id, [id, car.x, car.z, car.yaw, car.vx, car.vz]);
    let refresh = false;
    for (const id of displaced.keys()) if (!removed.delete(id) && id < 0) refresh = true;
    return refresh || [...removed].some(id => id < 0);
  }
  function strike(car: CitizenVehicleCollider, hit: CitizenVehicleImpact) {
    const id = car.id;
    if (hit.closingSpeed < PARKING.minimum || car.movable === false) return false;
    const prior = local.get(id);
    const origin: ParkingPose = prior?.origin ?? [id, car.x - hit.pushX, car.z - hit.pushZ, car.yaw, 0, 0];
    local.set(id, { origin, x: car.x, z: car.z, yaw: car.yaw, vx: car.vx, vz: car.vz, spin: hit.npcDyawRate, hold: PARKING.hold, handoff: {} });
    displaced.set(id, [id, car.x, car.z, car.yaw, car.vx, car.vz]);
    return !prior && id < 0;
  }
  function advance(view: TrafficPlayback, dt: number) {
    let refresh = false;
    for (const [id, car] of local) {
      const row = server.get(id);
      if (car.hold > 0) {
        const drag = Math.exp(-PARKING.drag * dt);
        car.hold -= dt;
        car.vx *= drag; car.vz *= drag; car.spin *= drag;
        car.x += car.vx * dt; car.z += car.vz * dt; car.yaw += car.spin * dt;
      } else {
        const [, x, z, yaw, vx, vz] = row ?? car.origin;
        const target = view(parkingKey(id), { x, z, yaw, speed: Math.hypot(vx, vz), steer: 0 });
        car.vx = vx; car.vz = vz;
        if (!returnToTraffic(car.handoff, car, target, dt)) {
          local.delete(id);
          if (row) displaced.set(id, [id, target.x, target.z, target.yaw, vx, vz]);
          else { displaced.delete(id); if (id < 0) refresh = true; }
          continue;
        }
      }
      displaced.set(id, [id, car.x, car.z, car.yaw, car.vx, car.vz]);
    }
    return refresh;
  }
  return { displaced, receive, strike, advance, clear() { local.clear(); displaced.clear(); server.clear(); } };
}
