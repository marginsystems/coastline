import { trafficPolicy } from './traffic-network.ts';
import { M } from '../dmath.ts';
import { integrateAckermannBody, type DriveCommand } from './ackermann-body.ts';
import { CITIZEN_SIM, type MaterializedCitizen } from './citizen-state.ts';
import { CITIZENS } from './citizens.ts';
import { projectedHit, type RoadUser } from './road-users.ts';
import { VEHICLES } from './vehicle-contact.ts';

const CHECK = {
  margin: 0.1,
  pedestrian: 0.65,
  horizon: 0.85,
  interval: 0.1,
  reach: 12,
  stopMargin: 0.35,
  slidingOverlap: 0.002,
} as const;

export function motionBlocked(a: MaterializedCitizen, cmd: DriveCommand, users: readonly RoadUser[], maxSpeed: number = CITIZENS.drivewaySpeedMs) {
  if (!cmd.throttle && a.speed < 0.01) return false;
  const hazards = users.filter(b => b.id !== a.id && M.hypot(a.x - b.x, a.z - b.z) <
    CHECK.reach + (CHECK.horizon + CHECK.interval) * (Math.abs(a.speed) + Math.max(Math.abs(b.speed ?? 0), M.hypot(b.vx ?? 0, b.vz ?? 0))));
  if (!hazards.length) return false;
  const body = { ...a };
  const horizon = Math.min(CHECK.horizon, CHECK.stopMargin + a.speed / CITIZEN_SIM.vehicleBrake);
  for (let t = CHECK.interval; t <= horizon + CHECK.interval; t += CHECK.interval) {
    integrateAckermannBody(body, cmd, CITIZEN_SIM.vehicleAccel, CITIZEN_SIM.vehicleBrake, maxSpeed, CHECK.interval);
    for (const b of hazards) {
      const pad = b.pedestrian ? CHECK.pedestrian : CHECK.margin;
      const hit = projectedHit(body.x, body.z, body.yaw, VEHICLES.sedan, b, t, pad);
      if (!hit) continue;
      const current = projectedHit(a.x, a.z, a.yaw, VEHICLES.sedan, b, 0, pad);
      if (!current || hit.overlap > current.overlap + CHECK.slidingOverlap || b.pedestrian) return true;
    }
  }
  return false;
}

export function yieldToParking(a: MaterializedCitizen, users: readonly RoadUser[], active: ReadonlyMap<number, MaterializedCitizen>): boolean {
  for (const b of users) {
    if (b.id === undefined || b.parked || b.pedestrian || b.id === a.id) continue;
    const other = active.get(b.id);
    if (!other || (other.phase !== 'parking-at-work' && other.phase !== 'parking-at-leisure')) continue;
    const stall = other.phase === 'parking-at-work' ? other.profile.workPark : other.profile.leisurePark;
    if (stall.kind !== 'curb') continue;
    const dx = stall.roadX - a.x, dz = stall.roadZ - a.z;
    const fx = M.sin(stall.roadYaw), fz = M.cos(stall.roadYaw);
    const ahead = dx * fx + dz * fz;
    if (trafficPolicy.parking(ahead, Math.abs(dx * fz - dz * fx), M.cos(a.yaw - stall.roadYaw), a.speed)) return true;
  }
  return false;
}
