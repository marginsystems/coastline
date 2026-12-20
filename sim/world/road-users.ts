import { M } from '../dmath.ts';
import { clamp } from '../math.ts';
import { onAnyRoad } from './roads.ts';
import { type Footprint, obbOverlap, VEHICLES } from './vehicle-contact.ts';
import { pushOutOfBlocks } from './world-collision.ts';
import type { World } from './world.ts';

export const TRAFFIC_PLAN = {
  horizon: 3.5, clearance: 0.27, stopped: 0.45, wait: 1.8,
  passOffset: 3.15, passSpeed: 4, setup: 13.5, returnGap: 5.8, reverseSpeed: 1.45,
  sirenReach: 35, yieldShift: 1.35, range: 100,
} as const;

export interface RoadUser {
  readonly labPlayer?: boolean;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly yaw?: number;
  readonly speed?: number;
  readonly vx?: number;
  readonly vz?: number;
  readonly halfWidth?: number;
  readonly halfLength?: number;
  readonly parked?: boolean;
  readonly priority?: boolean;
  readonly pedestrian?: boolean;
  readonly id?: number;
}

export interface TrafficContext {
  readonly lab?: import('./driving-lab.ts').DrivingLab;
  readonly driver?: import('./citizen-state.ts').MaterializedCitizen;
  readonly users: readonly RoadUser[];
  readonly world?: World;
}

export interface DriverPose {
  x: number;
  z: number;
  yaw: number;
  speed: number;
}

export function vehicleUser(car: DriverPose, shape: Pick<Footprint, "halfWidth" | "halfLength"> = VEHICLES.sedan, priority = false): RoadUser {
  return { x: car.x, z: car.z, yaw: car.yaw, speed: car.speed, radius: shape.halfWidth,
    halfWidth: shape.halfWidth, halfLength: shape.halfLength, priority };
}

export function townUser(car: DriverPose & { readonly ambulance?: boolean }): RoadUser {
  return car.ambulance ? vehicleUser(car, VEHICLES.ambulance, true) : vehicleUser(car);
}

export function citizenUsers(active: Iterable<DriverPose & { id: number; inVehicle: boolean; indoor: boolean; vx: number; vz: number }>): RoadUser[] {
  const users: RoadUser[] = [];
  for (const a of active) {
    if (a.indoor) continue;
    const body = a.inVehicle ? vehicleUser(a) : { x: a.x, z: a.z, radius: 0.5, pedestrian: true };
    users.push({ ...body, id: a.id, vx: a.vx, vz: a.vz });
  }
  return users;
}

export function projectedHit(x: number, z: number, yaw: number, shape: Pick<Footprint, 'halfWidth' | 'halfLength'>, other: RoadUser, t: number, padding = 0) {
  const angle = other.yaw ?? 0;
  const ox = other.x + (other.vx ?? M.sin(angle) * (other.speed ?? 0)) * t;
  const oz = other.z + (other.vz ?? M.cos(angle) * (other.speed ?? 0)) * t;
  if (Math.abs(x - ox) > 10 || Math.abs(z - oz) > 10) return null;
  return obbOverlap(x, z, yaw, shape.halfWidth + padding, shape.halfLength + padding,
    ox, oz, angle, other.halfWidth ?? other.radius, other.halfLength ?? other.radius);
}

export function paved(world: World | undefined, x: number, z: number, width: number): boolean {
  return !world || (!!onAnyRoad(world.index, x, z, -width) && !pushOutOfBlocks(world, x, z, width, 0, VEHICLES.sedan.height));
}

export function trafficPace(car: DriverPose, shape: Pick<Footprint, "halfWidth" | "halfLength">, users: readonly RoadUser[], brake: number, desired: number, selfId?: number): number {
  const sign = desired < 0 ? -1 : 1;
  const fx = M.sin(car.yaw) * sign, fz = M.cos(car.yaw) * sign;
  const v = Math.max(2, Math.abs(car.speed), Math.min(6, Math.abs(desired)));
  let limit = Math.abs(desired);
  const range = 6 + v * 0.5 + v * v / (2 * brake);
  for (const other of users) {
    if (selfId !== undefined && other.id === selfId) continue;
    const dx = other.x - car.x, dz = other.z - car.z;
    if (dx * dx + dz * dz > (range + 45) ** 2 || dx * fx + dz * fz < -1) continue;
    for (let d = 0; d <= range; d += 1) {
      if (!projectedHit(car.x + fx * d, car.z + fz * d, car.yaw, shape, other, d / v, TRAFFIC_PLAN.clearance)) continue;
      limit = Math.min(limit, Math.sqrt(2 * brake * Math.max(0, d - 1.5 - v * 0.25)));
      break;
    }
  }
  return sign * clamp(limit, 0, Math.abs(desired));
}

export function indexTraffic(users: readonly RoadUser[]) {
  const cells = new Map<number, RoadUser[]>();
  const size = 50;
  const key = (x: number, z: number) => x * 65536 + z;
  for (const user of users) {
    const k = key(Math.floor(user.x / size), Math.floor(user.z / size));
    const cell = cells.get(k);
    if (cell) cell.push(user);
    else cells.set(k, [user]);
  }
  return (x: number, z: number, range: number): RoadUser[] => {
    const out: RoadUser[] = [];
    const endX = Math.floor((x + range) / size), endZ = Math.floor((z + range) / size);
    for (let i = Math.floor((x - range) / size); i <= endX; i++) {
      for (let j = Math.floor((z - range) / size); j <= endZ; j++) {
        const cell = cells.get(key(i, j));
        if (cell) for (const b of cell) if ((b.x - x) ** 2 + (b.z - z) ** 2 <= range ** 2) out.push(b);
      }
    }
    return out;
  };
}
