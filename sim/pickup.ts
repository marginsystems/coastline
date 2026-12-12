import { isRecallSpotClear } from './bounties.ts';
import { IDLE_INPUT } from './car.ts';
import { M } from './dmath.ts';
import { clamp, wrapAngle } from './math.ts';
import { spawnVehicles, type Vehicle } from './vehicles.ts';
import type { World } from './world.ts';
import { roadSample } from './world/roads.ts';
import { nearestRoadTo } from './world/world.ts';

const PICKUP = {
  id: 30001, lane: 0.51, distances: [0, 4, -4, 8, -8, 13, -13], approach: [28, 21, 15],
  maxWalk: 30, minApproach: 11, speed: 8, slow: 3.8, brake: 0.78, arrival: 0.7,
  turn: 2.9, headingLimit: 1.12, acceleration: 0.34, timeout: 18, stopped: 0.15, holdSpeed: 0.58,
  gap: 4.95, margin: 1.82, pedestrianGap: 3.25, maxBend: 0.13,
} as const;

type Position = { readonly x: number; readonly z: number };
type Visibility = (x: number, y: number, z: number) => boolean;
const distance = (a: Position, b: Position) => M.hypot(a.x - b.x, a.z - b.z);

export function pickupRoute(world: World, vehicles: readonly Vehicle[], player: Position, visible: Visibility) {
  const hit = nearestRoadTo(world.malibu, player.x, player.z);
  if (!hit) return null;
  const { road, index, lateral } = hit;
  const pointAt = (along: number, lane: number) => {
    const sample = roadSample(road, index + Math.round(along / road.spacing));
    return { x: sample.x + sample.nx * lane, z: sample.z + sample.nz * lane };
  };
  const clear = (point: Position) => isRecallSpotClear(point.x, point.z, player.x, player.z, world, PICKUP.id, vehicles);
  const near = lateral < 0 ? -1 : 1;
  for (const offset of PICKUP.distances) for (const side of [near, -near]) {
    const lane = road.halfWidth * side * PICKUP.lane;
    const stop = pointAt(offset, lane);
    if (distance(stop, player) > PICKUP.maxWalk || !clear(stop)) continue;
    for (const length of PICKUP.approach) for (const direction of [side, -side]) {
      const start = pointAt(offset + length * direction, lane);
      const run = distance(start, stop);
      if (run < PICKUP.minApproach || visible(start.x, world.groundAt(start.x, start.z), start.z) || !clear(start)) continue;
      let legal = true;
      for (let i = 1; i < Math.ceil(run); i++) {
        const x = start.x + (stop.x - start.x) * i / run, z = start.z + (stop.z - start.z) * i / run;
        if (!clear({ x, z }) || distance({ x, z }, pointAt(offset + length * direction * (1 - i / run), lane)) > road.halfWidth * PICKUP.maxBend + road.spacing) {
          legal = false;
          break;
        }
      }
      if (legal) return { start, stop, yaw: M.atan2(stop.x - start.x, stop.z - start.z), road: road.name };
    }
  }
  return null;
}

export function createPickup(world: World, vehicles: Vehicle[]) {
  let order: { car: Vehicle; stop: Position; road: string; seconds: number; braking: boolean } | null = null;
  const clear = () => {
    if (order) delete order.car.delivery;
    order = null;
  };
  return {
    get active() { return order; },
    request(player: Position, visible: Visibility, nearby: readonly Vehicle[]) {
      if (order) return false;
      const previous = vehicles.findIndex(v => v.id === PICKUP.id);
      const old = vehicles[previous];
      if (old && (old.driverId !== null || old.reservedBy !== null || old.hp <= 0 || old.car.speed > PICKUP.stopped
        || distance(old.car, player) < PICKUP.maxWalk || visible(old.car.x, old.air.y, old.car.z))) return false;
      const route = pickupRoute(world, nearby, player, visible);
      if (!route) return false;
      const [vehicle] = spawnVehicles([{ ...route.start, yaw: route.yaw, kind: 'coupe', paint: 'silver' }], world);
      if (!vehicle) return false;
      const car: Vehicle = { ...vehicle, id: PICKUP.id, delivery: IDLE_INPUT };
      if (old) vehicles[previous] = car;
      else vehicles.push(car);
      order = { car, stop: route.stop, road: route.road, seconds: 0, braking: false };
      return true;
    },
    cancel() {
      if (order) order.braking = true;
    },
    step(dt: number, people: readonly Position[], nearby: readonly Vehicle[]) {
      if (!order) return;
      const v = order.car, c = v.car;
      if (!vehicles.includes(v) || v.driverId !== null || v.reservedBy !== null || v.hp <= 0 || v.air.airborne) {
        clear();
        return 'cancelled';
      }
      order.seconds += dt;
      const remaining = distance(c, order.stop);
      const angle = wrapAngle(M.atan2(order.stop.x - c.x, order.stop.z - c.z) - c.yaw);
      if (order.seconds > PICKUP.timeout || Math.abs(angle) > PICKUP.headingLimit || c.wallContact) order.braking = true;
      const fx = M.sin(c.yaw), fz = M.cos(c.yaw);
      const blocked = (p: Position, gap: number) => {
        const dx = p.x - c.x, dz = p.z - c.z;
        const ahead = dx * fx + dz * fz;
        return ahead > 0 && ahead < gap + c.speed * c.speed / (2 * PICKUP.slow) && Math.abs(dx * fz - dz * fx) < PICKUP.margin;
      };
      const stop = order.braking || remaining <= PICKUP.arrival;
      if (stop && c.speed < PICKUP.stopped) {
        c.speed = c.forwardSpeed = c.vx = c.vz = 0;
        clear();
        return remaining <= PICKUP.arrival ? 'arrived' : 'cancelled';
      }
      const wait = people.some(p => blocked(p, PICKUP.pedestrianGap)) || nearby.some(o => o !== v && blocked(o.car, PICKUP.gap));
      const speed = stop || wait ? 0 : Math.min(PICKUP.speed, Math.sqrt(2 * PICKUP.slow * remaining));
      v.delivery = {
        ...IDLE_INPUT, steer: clamp(angle * PICKUP.turn, -1, 1),
        throttle: clamp((speed - c.speed) * PICKUP.acceleration, 0, 1),
        handbrake: speed === 0 && c.forwardSpeed <= PICKUP.holdSpeed,
        brake: c.forwardSpeed <= PICKUP.holdSpeed ? 0 : speed === 0 ? PICKUP.brake : clamp((c.speed - speed) * PICKUP.brake, 0, PICKUP.brake),
      };
      return wait ? 'waiting' : 'driving';
    },
  };
}
