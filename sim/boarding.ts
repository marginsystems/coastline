import type { SimEvent } from './combat.ts';
import { M } from './dmath.ts';
import { doorRoute, span, walkable } from './door-route.ts';
import { BTN, type InputFrame } from './input.ts';
import { clamp, lerp, wrapAngle } from './math.ts';
import { MOVE, type PlayerState } from './player.ts';
import { isSpecialVehicleId } from './vehicle-catalog.ts';
import { driverDoorWorld, driverSeatWorld, surfaceGroundAt, VEHICLE_SIM, vehicleEnterRadius, type Vehicle } from './vehicles.ts';
import { WORLD_PHYS, type World } from './world.ts';

export const BOARDING = {
  minDuration: 0.05,
  acceleration: 15,
  cornerSpeed: 2.25, cornerRadius: 1.06,
  turnSpeed: 7.5,
  turnTolerance: 0.02,
  doorTolerance: 0.12,
  stopDistance: 0.015,
  faceDoorDistance: 0.34,
  openFrom: 0.12,
  boardSlideStart: 0.36,
  seatedAt: 0.94,
  entryArcAft: 0.11,
  entryTurnEnd: 0.72,
  exitSlideStart: 0.24,
  exitDriverSideMinLateral: 0.5,
  exitRoofHeightDelta: 0.9,
  exitClearArcAft: 0.24,
  exitGroundedFrom: 0.84,
  exitYawAccel: 1.4,
  exitCarryVel: 0.18,
  movement: BTN.FWD | BTN.BACK | BTN.LEFT | BTN.RIGHT,
  cancel: BTN.JUMP_P | BTN.INTERACT_P | BTN.CROUCH_P,
} as const;

type Entry = Extract<PlayerState['mode'], { kind: 'entering-vehicle' }>;

export function boardProgress(m: Entry): number {
  return m.open ? BOARDING.boardSlideStart + m.progress * (1 - BOARDING.boardSlideStart) : m.progress;
}

export function eased(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
}

export function beginBoarding(
  actorId: number,
  p: PlayerState,
  v: Vehicle,
  vehicles: readonly Vehicle[],
  world: World,
  buttons: number,
  events?: SimEvent[],
): boolean {
  if (v.delivery || !p.alive || p.mantle || v.hp <= 0 || v.driverId !== null || v.reservedBy !== null
    || v.car.speed > VEHICLE_SIM.boardSpeedLimit) return false;
  const quickBoard = isSpecialVehicleId(v.kind) && (!p.swimming || v.kind === 'duck' || v.kind === 'ufo');
  if (quickBoard) {
    const reach = vehicleEnterRadius(v.kind) + 0.6;
    const maxHeight = v.kind === 'ufo' ? 3.8 : 2.6;
    if (span(p, v.car) > reach || Math.abs(v.air.y - p.y) > maxHeight) return false;
    v.driverId = actorId;
    const seat = driverSeatWorld(v);
    p.x = seat.x;
    p.y = seat.y;
    p.z = seat.z;
    p.vx = p.vy = p.vz = 0;
    p.yaw = v.car.yaw;
    p.pitch = 0;
    p.swimming = false;
    p.chute = 'none';
    p.sliding = p.crouched = p.sprinting = false;
    p.height = MOVE.standHeight;
    p.mode = { kind: 'driving', vehicleId: v.id };
    events?.push({ kind: 'enter-vehicle', actorId, vehicleId: v.id });
    return true;
  }
  if (!p.grounded || p.swimming || v.air.airborne || Math.abs(world.groundAt(p.x, p.z) - p.y) > MOVE.stepHeight) return false;
  const door = driverDoorWorld(v, world);
  const path = doorRoute(p, door, v, vehicles, world);
  if (!path) return false;
  let remaining = 0;
  for (const [i, pt] of path.entries()) remaining += span(path[i - 1] ?? p, pt);
  v.reservedBy = actorId;
  p.chute = 'none';
  p.sliding = p.crouched = p.sprinting = false;
  p.height = MOVE.standHeight;
  p.mode = {
    kind: 'entering-vehicle', vehicleId: v.id, phase: 'approach', progress: 0,
    duration: Math.max(BOARDING.minDuration, remaining / MOVE.approachSpeed),
    path, remaining, startYaw: p.yaw, doorX: door.x, doorY: door.y, doorZ: door.z,
    seat: { ...driverSeatWorld(v), yaw: v.car.yaw }, retreat: false,
    open: v.doorHold > 0, held: buttons & BOARDING.movement,
  };
  return true;
}

function guide(p: PlayerState, m: Entry, v: Vehicle, vehicles: readonly Vehicle[], world: World, dt: number): boolean {
  const door = driverDoorWorld(v, world);
  if (span(door, { x: m.doorX, z: m.doorZ }) > BOARDING.doorTolerance || Math.abs(door.y - m.doorY) > MOVE.stepHeight) return false;
  if (m.open) v.doorHold = VEHICLE_SIM.doorHoldSeconds;
  const corner = m.path.length > 1 ? m.path[0] : undefined;
  const cornerLimit = corner ? lerp(BOARDING.cornerSpeed, MOVE.approachSpeed, eased(span(p, corner) / BOARDING.cornerRadius)) : MOVE.approachSpeed;
  const headDist = m.path[0] ? span({ x: p.x, z: p.z }, m.path[0]) : 0;
  const maxSpeed = Math.min(cornerLimit, M.hypot(p.vx, p.vz) + dt * BOARDING.acceleration,
    Math.sqrt(2 * BOARDING.acceleration * Math.max(m.remaining, headDist)));
  let budget = dt * maxSpeed;
  let x = p.x, z = p.z;
  while (m.path.length) {
    const to = m.path[0];
    if (!to) break;
    const length = span({ x, z }, to);
    const step = Math.min(length, budget);
    const fraction = length > 0 ? step / length : 1;
    const next = { x: lerp(x, to.x, fraction), z: lerp(z, to.z, fraction) };
    if (length > 0 && !walkable(world, vehicles, { x, z }, next)) return false;
    x = next.x;
    z = next.z;
    budget -= step;
    m.remaining = Math.max(0, m.remaining - step);
    if (step >= length) m.path.shift();
    else break;
  }
  p.vx = (x - p.x) / dt;
  p.vz = (z - p.z) / dt;
  p.vy = 0;
  p.x = x;
  p.z = z;
  p.y = surfaceGroundAt(world, x, z);
  p.wishing = m.remaining > BOARDING.stopDistance;
  const inward = wrapAngle(v.car.yaw - M.PI * 0.5);
  const travel = M.atan2(p.vx, p.vz);
  const heading = travel + wrapAngle(inward - travel) * eased(1 - m.remaining / BOARDING.faceDoorDistance);
  const limit = BOARDING.turnSpeed * dt;
  p.yaw = wrapAngle(p.yaw + clamp(wrapAngle(heading - p.yaw), -limit, limit));
  m.progress = clamp(1 - m.remaining / (m.duration * MOVE.approachSpeed), 0, 1);
  if (!m.path.length && Math.abs(wrapAngle(inward - p.yaw)) < BOARDING.turnTolerance) {
    m.phase = 'board';
    m.duration = MOVE.boardSeconds * (m.open ? 1 - BOARDING.boardSlideStart : 1);
    m.progress = 0;
    p.vx = p.vz = 0;
  }
  return true;
}

function placeInDoorway(p: PlayerState, m: Entry): void {
  const t = clamp((boardProgress(m) - BOARDING.boardSlideStart) / (BOARDING.seatedAt - BOARDING.boardSlideStart), 0, 1);
  const seat = m.seat;
  const arc = -BOARDING.entryArcAft * M.sin(t * M.PI);
  p.x = lerp(m.doorX, seat.x, eased(t)) + M.sin(seat.yaw) * arc;
  p.z = lerp(m.doorZ, seat.z, eased(t)) + M.cos(seat.yaw) * arc;
  p.y = lerp(m.doorY, seat.y, eased(t));
  p.grounded = t === 0;
  p.yaw = wrapAngle(seat.yaw - M.PI * 0.5 * (1 - eased(t / BOARDING.entryTurnEnd)));
}

export function stepVehicleTransition(
  actorId: number,
  p: PlayerState,
  vehicles: readonly Vehicle[],
  world: World,
  dt: number,
  events: SimEvent[],
  frame?: InputFrame,
): boolean {
  if (p.mode.kind === 'entering-vehicle') {
    const m = p.mode;
    const v = vehicles.find((cand) => cand.id === m.vehicleId);
    const buttons = frame?.b ?? 0;
    const interrupt = (buttons & ((BOARDING.movement & ~m.held) | BOARDING.cancel)) !== 0;
    m.held &= buttons;
    const atSeat = m.phase === 'board' && boardProgress(m) > BOARDING.boardSlideStart;
    if (!v || !p.alive || v.hp <= 0 || v.reservedBy !== actorId || v.driverId !== null || v.air.airborne
      || v.car.speed > VEHICLE_SIM.boardSpeedLimit || interrupt || m.retreat
      || (m.phase === 'approach' && !guide(p, m, v, vehicles, world, dt))) {
      p.wishing = false;
      p.vx = p.vy = p.vz = 0;
      if (atSeat && p.alive) {
        m.retreat = true;
        m.progress = Math.max(m.open ? 0 : BOARDING.boardSlideStart, m.progress - dt / m.duration);
        placeInDoorway(p, m);
        if (boardProgress(m) > BOARDING.boardSlideStart) return true;
        if (v && v.reservedBy === actorId) v.doorHold = VEHICLE_SIM.doorHoldSeconds;
      }
      if (v && v.reservedBy === actorId) v.reservedBy = null;
      p.mode = { kind: 'on-foot' };
      if (frame) p.yaw = frame.yaw;
      return true;
    }
    if (m.phase === 'approach') return true;
    m.progress = Math.min(1, m.progress + dt / m.duration);
    m.seat = { ...driverSeatWorld(v), yaw: v.car.yaw };
    placeInDoorway(p, m);
    if (m.progress >= 1) {
      v.driverId = actorId;
      v.reservedBy = null;
      v.doorHold = 0;
      p.mode = { kind: 'driving', vehicleId: v.id };
      events.push({ kind: 'enter-vehicle', actorId, vehicleId: v.id });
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
    m.progress += dt / Math.max(BOARDING.minDuration, m.duration);
    const u = clamp(m.progress, 0, 1);
    const sinYaw = M.sin(v.car.yaw);
    const cosYaw = M.cos(v.car.yaw);
    const exitLateral = (m.exitX - v.car.x) * cosYaw - (m.exitZ - v.car.z) * sinYaw;
    const clearDoor = exitLateral > BOARDING.exitDriverSideMinLateral
      && Math.abs(m.exitY - seat.y) < BOARDING.exitRoofHeightDelta;
    const slideU = clearDoor
      ? clamp((u - BOARDING.exitSlideStart) / (1 - BOARDING.exitSlideStart), 0, 1)
      : u;
    const ease = slideU * slideU * (3 - 2 * slideU);
    const aftArc = clearDoor ? -BOARDING.exitClearArcAft * M.sin(slideU * M.PI) : 0;
    p.x = lerp(seat.x, m.exitX, ease) + sinYaw * aftArc;
    p.z = lerp(seat.z, m.exitZ, ease) + cosYaw * aftArc;
    p.y = lerp(seat.y, m.exitY, ease);
    p.vx = 0;
    p.vy = 0;
    p.vz = 0;
    p.grounded = u >= BOARDING.exitGroundedFrom;
    p.yaw = wrapAngle(v.car.yaw + M.PI * 0.5 * M.sin(slideU * M.PI) * Math.sign(exitLateral));
    p.pitch = lerp(p.pitch, MOVE.exitPitch, clamp(u * BOARDING.exitYawAccel, 0, 1));
    if (u >= 1) {
      if (clearDoor) v.doorHold = VEHICLE_SIM.doorHoldSeconds;
      p.mode = { kind: 'on-foot' };
      p.x = m.exitX;
      const exitSurface = world.groundBelow(m.exitX, m.exitY + 0.5, m.exitZ, 2.0) ?? world.groundAt(m.exitX, m.exitZ);
      p.y = Math.max(exitSurface, surfaceGroundAt(world, m.exitX, m.exitZ), m.exitY);
      p.z = m.exitZ;
      const overlap = world.blockedAt(p.x, p.y + 0.05, p.z, p.height - 0.05);
      if (overlap) {
        const push = world.pushCircleOut(p.x, p.z, WORLD_PHYS.playerRadius, p.y + 0.05, p.height - 0.05);
        if (push) {
          p.x += push.x;
          p.z += push.z;
        }
        const still = world.blockedAt(p.x, p.y + 0.05, p.z, p.height - 0.05);
        if (still) p.y = Math.max(p.y, still.maxY + 0.05);
      }
      p.vx = v.car.vx * BOARDING.exitCarryVel;
      p.vz = v.car.vz * BOARDING.exitCarryVel;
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
