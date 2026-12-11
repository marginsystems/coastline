import type { SimEvent } from './combat.ts';
import { M } from './dmath.ts';
import { clamp, lerp, wrapAngle } from './math.ts';
import { MOVE, type PlayerState } from './player.ts';
import { driverDoorWorld, driverSeatWorld, type Vehicle } from './vehicles.ts';
import type { World } from './world.ts';

export function stepVehicleTransition(
  actorId: number,
  p: PlayerState,
  vehicles: readonly Vehicle[],
  world: World,
  dt: number,
  events: SimEvent[],
): boolean {
  if (p.mode.kind === 'entering-vehicle') {
    const m = p.mode;
    const v = vehicles.find((cand) => cand.id === m.vehicleId);
    if (!v || !p.alive || v.hp <= 0 || (v.driverId !== null && v.driverId !== actorId)) {
      if (v && v.reservedBy === actorId) v.reservedBy = null;
      p.mode = { kind: 'on-foot' };
      return true;
    }
    const door = driverDoorWorld(v, world);
    const seat = driverSeatWorld(v);
    m.doorX = door.x;
    m.doorY = door.y;
    m.doorZ = door.z;
    m.progress += dt / Math.max(0.05, m.duration);
    const u = clamp(m.progress, 0, 1);

    if (m.phase === 'approach') {
      const prevX = p.x;
      const prevZ = p.z;
      const ease = u * u * (3 - 2 * u);
      p.x = lerp(m.startX, door.x, ease);
      p.z = lerp(m.startZ, door.z, ease);
      p.y = world.groundAt(p.x, p.z);
      p.vx = (p.x - prevX) / dt;
      p.vz = (p.z - prevZ) / dt;
      p.vy = 0;
      p.grounded = true;
      const toDoorYaw = M.hypot(door.x - m.startX, door.z - m.startZ) > 0.15
        ? M.atan2(door.x - m.startX, door.z - m.startZ)
        : wrapAngle(v.car.yaw - M.PI * 0.5);
      const faceInYaw = wrapAngle(v.car.yaw - M.PI * 0.5);
      const blendYaw = u > 0.72 ? clamp((u - 0.72) / 0.28, 0, 1) : 0;
      p.yaw = wrapAngle(toDoorYaw + wrapAngle(faceInYaw - toDoorYaw) * blendYaw);
      if (u >= 1) {
        m.phase = 'board';
        m.progress = 0;
        m.duration = MOVE.boardSeconds;
        m.startX = p.x;
        m.startY = p.y;
        m.startZ = p.z;
        m.startYaw = p.yaw;
      }
    } else {
      const slideU = clamp((u - 0.18) / 0.82, 0, 1);
      const ease = slideU * slideU * (3 - 2 * slideU);
      p.x = lerp(door.x, seat.x, ease);
      p.z = lerp(door.z, seat.z, ease);
      p.y = lerp(door.y, seat.y, ease);
      p.vx = 0;
      p.vy = 0;
      p.vz = 0;
      p.grounded = false;
      const faceInYaw = wrapAngle(v.car.yaw - M.PI * 0.5);
      p.yaw = wrapAngle(faceInYaw + wrapAngle(v.car.yaw - faceInYaw) * ease);
      if (u >= 1) {
        v.driverId = actorId;
        v.reservedBy = null;
        p.mode = { kind: 'driving', vehicleId: v.id };
        p.x = seat.x;
        p.y = seat.y;
        p.z = seat.z;
        p.yaw = v.car.yaw;
        events.push({ kind: 'enter-vehicle', actorId, vehicleId: v.id });
      }
    }
    return true;
  }

  if (p.mode.kind === 'exiting-vehicle') {
    const m = p.mode;
    const v = vehicles.find((cand) => cand.id === m.vehicleId);
    if (!v || !p.alive) {
      p.mode = { kind: 'on-foot' };
      return true;
    }
    const seat = driverSeatWorld(v);
    m.progress += dt / Math.max(0.05, m.duration);
    const u = clamp(m.progress, 0, 1);
    const ease = u * u * (3 - 2 * u);
    p.x = lerp(seat.x, m.exitX, ease);
    p.z = lerp(seat.z, m.exitZ, ease);
    p.y = lerp(seat.y, m.exitY, ease);
    p.vx = 0;
    p.vy = 0;
    p.vz = 0;
    p.grounded = u >= 0.82;
    p.yaw = wrapAngle(v.car.yaw + wrapAngle(wrapAngle(v.car.yaw + M.PI * 0.5) - v.car.yaw) * clamp(u * 1.4, 0, 1));
    p.pitch = lerp(p.pitch, MOVE.exitPitch, clamp(u * 1.4, 0, 1));
    if (u >= 1) {
      p.mode = { kind: 'on-foot' };
      p.x = m.exitX;
      p.y = Math.max(world.groundAt(m.exitX, m.exitZ), m.exitY);
      p.z = m.exitZ;
      p.vx = v.car.vx * 0.18;
      p.vz = v.car.vz * 0.18;
      p.vy = 0;
      p.grounded = true;
      p.yaw = v.car.yaw;
      p.pitch = MOVE.exitPitch;
      events.push({ kind: 'exit-vehicle', actorId, vehicleId: v.id });
    }
    return true;
  }

  return false;
}
