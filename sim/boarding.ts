import type { SimEvent } from './combat.ts';
import { M } from './dmath.ts';
import { doorRoute, span, walkable } from './door-route.ts';
import { BTN, type InputFrame } from './input.ts';
import { clamp, lerp, wrapAngle } from './math.ts';
import { MOVE, type BoardingOccupant, type DoorSide, type PlayerState } from './player.ts';
import { isSpecialVehicleId, vehicleSeatLayout } from './vehicle-catalog.ts';
import { carLocalToWorld, doorWorld, driverDoorWorld, driverSeatWorld, seatWorld, surfaceGroundAt, VEHICLE_SIM, vehicleEnterRadius, type Vehicle } from './vehicles.ts';
import { WORLD_PHYS, type World } from './world.ts';

export const BOARDING = {
  minDuration: 0.05,
  acceleration: 15,
  cornerSpeed: 2.25, cornerRadius: 1.06,
  turnSpeed: 7.5,
  turnTolerance: 0.02,
  doorTolerance: 0.12,
  driverSideBias: 0.35,
  crossSeatSeconds: 0.75,
  doorReplanDist: 0.65,
  doorReplanYaw: 0.25,
  maxApproachStretch: 11.0,
  interceptSpeedLimit: VEHICLE_SIM.interceptSpeedLimit,
  closeInterceptDist: 2.8,
  interceptBrakeRate: 11.0,
  ejectDuration: 0.78,
  ejectOpenEnd: 0.28,
  ejectPullEnd: 0.92,
  ejectPullLocalX: 2.25,
  ejectPullLocalZ: -1.18,
  ejectPlayerStepBack: 0.22,
  ejectArcAft: 0.22,
  ejectTurnScale: 0.65,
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

export interface BoardingHooks {
  onEjectStart?(vehicleId: number, occupant: BoardingOccupant, events: SimEvent[]): void;
  onEjectComplete?(vehicleId: number, occupant: BoardingOccupant, events: SimEvent[]): void;
  onEnterComplete?(vehicleId: number): void;
  onAbort?(vehicleId: number, occupant: BoardingOccupant | undefined, phase: 'approach' | 'eject' | 'board', events: SimEvent[]): void;
}

type Entry = Extract<PlayerState['mode'], { kind: 'entering-vehicle' }>;

export function boardProgress(m: Entry): number {
  return m.open ? BOARDING.boardSlideStart + m.progress * (1 - BOARDING.boardSlideStart) : m.progress;
}

export function eased(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
}

function pathRemaining(from: { readonly x: number; readonly z: number }, path: readonly { readonly x: number; readonly z: number }[]): number {
  let rem = 0;
  for (let i = 0; i < path.length; i++) {
    const pt = path[i];
    if (!pt) continue;
    rem += span(i === 0 ? from : (path[i - 1] ?? from), pt);
  }
  return rem;
}

function dampVehicleToRest(v: Vehicle, dt: number, rate: number): void {
  const speed = M.hypot(v.car.vx, v.car.vz);
  if (speed <= 0.05) {
    v.car.vx = 0;
    v.car.vz = 0;
    v.car.speed = 0;
    v.car.forwardSpeed = 0;
    return;
  }
  const next = Math.max(0, speed - rate * dt);
  const scale = next / speed;
  v.car.vx *= scale;
  v.car.vz *= scale;
  v.car.speed = next;
  v.car.forwardSpeed *= scale;
}

export function beginBoarding(
  actorId: number,
  p: PlayerState,
  v: Vehicle,
  vehicles: readonly Vehicle[],
  world: World,
  buttons: number,
  events?: SimEvent[],
  occupant?: BoardingOccupant,
): boolean {
  if (v.delivery || !p.alive || p.mantle || v.hp <= 0 || v.driverId !== null || v.reservedBy !== null) return false;
  const quickBoard = isSpecialVehicleId(v.kind) && (!p.swimming || v.kind === 'duck' || v.kind === 'ufo');
  if (quickBoard) {
    if (v.car.speed > VEHICLE_SIM.boardSpeedLimit) return false;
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
  if (v.car.speed > BOARDING.interceptSpeedLimit) return false;
  if (!p.grounded || p.swimming || v.air.airborne || Math.abs(world.groundAt(p.x, p.z) - p.y) > MOVE.stepHeight) return false;
  const entry = chooseEntryDoor(p, v, vehicles, world, occupant);
  if (!entry) return false;
  const { door, path, remaining, side } = entry;
  v.reservedBy = actorId;
  p.chute = 'none';
  p.sliding = p.crouched = p.sprinting = false;
  p.height = MOVE.standHeight;
  p.mode = {
    kind: 'entering-vehicle', vehicleId: v.id, phase: 'approach', progress: 0,
    duration: Math.max(BOARDING.minDuration, remaining / MOVE.approachSpeed),
    path, remaining, startYaw: p.yaw, doorX: door.x, doorY: door.y, doorZ: door.z, side, cross: 0,
    vehicleYaw: v.car.yaw,
    seat: { ...driverSeatWorld(v), yaw: v.car.yaw }, retreat: false,
    open: side > 0 && v.doorHold > 0, held: buttons & BOARDING.movement,
    occupant,
  };
  return true;
}

interface EntryDoor {
  readonly side: DoorSide;
  readonly door: { readonly x: number; readonly y: number; readonly z: number };
  readonly path: { readonly x: number; readonly z: number }[];
  readonly remaining: number;
}

export function chooseEntryDoor(
  p: PlayerState,
  v: Vehicle,
  vehicles: readonly Vehicle[],
  world: World,
  occupant?: BoardingOccupant,
): EntryDoor | null {
  const sides: readonly DoorSide[] = occupant || vehicleSeatLayout(v.kind).centered ? [1] : [1, -1];
  let best: EntryDoor | null = null;
  for (const side of sides) {
    const door = doorWorld(v, world, side);
    if (side < 0 && (world.isDeepWater(door.x, door.z) || Math.abs(door.y - p.y) > MOVE.stepHeight * 2.5)) continue;
    const path = doorRoute(p, door, v, vehicles, world);
    if (!path) continue;
    const remaining = pathRemaining(p, path);
    const cost = side > 0 ? remaining - BOARDING.driverSideBias : remaining;
    const bestCost = best ? (best.side > 0 ? best.remaining - BOARDING.driverSideBias : best.remaining) : Infinity;
    if (cost < bestCost) best = { side, door, path, remaining };
  }
  return best;
}

function refreshLiveDoor(
  p: PlayerState,
  m: Entry,
  v: Vehicle,
  vehicles: readonly Vehicle[],
  world: World,
): boolean {
  const door = doorWorld(v, world, m.side);
  if (world.isDeepWater(door.x, door.z) || Math.abs(door.y - p.y) > MOVE.stepHeight * 2.5) return false;
  const playerToDoor = span(p, door);
  if (playerToDoor > BOARDING.maxApproachStretch) return false;

  const drift = span(door, { x: m.doorX, z: m.doorZ });
  const yawDrift = Math.abs(wrapAngle(v.car.yaw - (m.vehicleYaw ?? v.car.yaw)));

  if (drift > BOARDING.doorReplanDist || yawDrift > BOARDING.doorReplanYaw) {
    let replanned = doorRoute(p, door, v, vehicles, world);
    if (!replanned && playerToDoor < 2.4) {
      const others = vehicles.filter((cand) => cand !== v);
      if (walkable(world, others, { x: p.x, z: p.z }, door)) replanned = [door];
    }
    if (!replanned) return false;
    m.path = replanned;
    m.remaining = pathRemaining(p, replanned);
    m.doorX = door.x;
    m.doorY = door.y;
    m.doorZ = door.z;
    m.vehicleYaw = v.car.yaw;
    m.seat = { ...driverSeatWorld(v), yaw: v.car.yaw };
    return true;
  }

  if (drift > 1e-4) {
    m.doorX = door.x;
    m.doorY = door.y;
    m.doorZ = door.z;
    m.vehicleYaw = v.car.yaw;
    m.seat = { ...driverSeatWorld(v), yaw: v.car.yaw };
    if (m.path.length > 0) {
      m.path[m.path.length - 1] = { x: door.x, z: door.z };
    } else if (playerToDoor > BOARDING.stopDistance) {
      m.path.push({ x: door.x, z: door.z });
    }
    m.remaining = pathRemaining(p, m.path);
  }
  return true;
}

function guide(
  p: PlayerState,
  m: Entry,
  v: Vehicle,
  vehicles: readonly Vehicle[],
  world: World,
  dt: number,
  events: SimEvent[],
  hooks?: BoardingHooks,
): boolean {
  if (!refreshLiveDoor(p, m, v, vehicles, world)) return false;
  if (m.open) v.doorHold = VEHICLE_SIM.doorHoldSeconds;
  const distToDoor = span(p, { x: m.doorX, z: m.doorZ });
  if (distToDoor < BOARDING.closeInterceptDist && v.car.speed > 0.05) {
    dampVehicleToRest(v, dt, BOARDING.interceptBrakeRate);
  }
  const corner = m.path.length > 1 ? m.path[0] : undefined;
  const cornerLimit = corner ? lerp(BOARDING.cornerSpeed, MOVE.approachSpeed, eased(span(p, corner) / BOARDING.cornerRadius)) : MOVE.approachSpeed;
  const headDist = m.path[0] ? span({ x: p.x, z: p.z }, m.path[0]) : 0;
  const maxSpeed = Math.min(cornerLimit, M.hypot(p.vx, p.vz) + dt * BOARDING.acceleration,
    Math.sqrt(2 * BOARDING.acceleration * Math.max(m.remaining, headDist)));
  let budget = dt * maxSpeed;
  let x = p.x, z = p.z;
  const isMovingChase = v.car.speed > 0.35 && distToDoor < 2.4;
  const walkCars = isMovingChase ? vehicles.filter((cand) => cand !== v) : vehicles;
  while (m.path.length) {
    const to = m.path[0];
    if (!to) break;
    const length = span({ x, z }, to);
    const step = Math.min(length, budget);
    const fraction = length > 0 ? step / length : 1;
    const next = { x: lerp(x, to.x, fraction), z: lerp(z, to.z, fraction) };
    if (length > 0 && !walkable(world, walkCars, { x, z }, next)) return false;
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
  const inward = wrapAngle(v.car.yaw - m.side * M.PI * 0.5);
  const travel = M.atan2(p.vx, p.vz);
  const heading = travel + wrapAngle(inward - travel) * eased(1 - m.remaining / BOARDING.faceDoorDistance);
  const limit = BOARDING.turnSpeed * dt;
  p.yaw = wrapAngle(p.yaw + clamp(wrapAngle(heading - p.yaw), -limit, limit));
  m.progress = clamp(1 - m.remaining / (m.duration * MOVE.approachSpeed), 0, 1);

  if (m.occupant && !m.occupant.committed) {
    const seat = driverSeatWorld(v);
    m.occupant.x = seat.x;
    m.occupant.y = seat.y;
    m.occupant.z = seat.z;
    m.occupant.yaw = v.car.yaw;
  }

  if (!m.path.length && Math.abs(wrapAngle(inward - p.yaw)) < BOARDING.turnTolerance) {
    v.car.vx = v.car.vz = v.car.speed = v.car.forwardSpeed = 0;
    p.vx = p.vz = 0;
    const door = doorWorld(v, world, m.side);
    m.doorX = door.x;
    m.doorY = door.y;
    m.doorZ = door.z;
    m.seat = { ...driverSeatWorld(v), yaw: v.car.yaw };
    if (m.occupant && !m.occupant.committed) {
      m.phase = 'eject';
      m.duration = BOARDING.ejectDuration;
      m.progress = 0;
      m.occupant.progress = 0;
      hooks?.onEjectStart?.(v.id, m.occupant, events);
    } else {
      m.phase = 'board';
      m.duration = MOVE.boardSeconds * (m.open ? 1 - BOARDING.boardSlideStart : 1);
      m.progress = 0;
    }
  }
  return true;
}

function stepEject(
  p: PlayerState,
  m: Entry,
  v: Vehicle,
  world: World,
  dt: number,
  events: SimEvent[],
  hooks?: BoardingHooks,
): void {
  dampVehicleToRest(v, dt, BOARDING.interceptBrakeRate * 2);
  const door = driverDoorWorld(v, world);
  const seat = driverSeatWorld(v);
  m.doorX = door.x;
  m.doorY = door.y;
  m.doorZ = door.z;
  m.seat = { ...seat, yaw: v.car.yaw };
  m.progress = Math.min(1, m.progress + dt / Math.max(BOARDING.minDuration, m.duration));

  const pullU = clamp(
    (m.progress - BOARDING.ejectOpenEnd) / Math.max(0.05, BOARDING.ejectPullEnd - BOARDING.ejectOpenEnd),
    0,
    1,
  );
  const stepBack = -BOARDING.ejectPlayerStepBack * M.sin(pullU * M.PI);
  p.x = door.x + M.sin(v.car.yaw) * stepBack;
  p.z = door.z + M.cos(v.car.yaw) * stepBack;
  p.y = surfaceGroundAt(world, p.x, p.z);
  p.vx = p.vy = p.vz = 0;
  p.grounded = true;
  p.wishing = false;
  p.yaw = wrapAngle(v.car.yaw - M.PI * 0.5);

  const occ = m.occupant;
  if (occ) {
    occ.progress = pullU;
    const pullSpot = carLocalToWorld(v.car, v.air.y, BOARDING.ejectPullLocalX, 0, BOARDING.ejectPullLocalZ);
    const pullY = surfaceGroundAt(world, pullSpot.x, pullSpot.z);
    const e = eased(pullU);
    const aftArc = -BOARDING.ejectArcAft * M.sin(pullU * M.PI);
    occ.x = lerp(seat.x, pullSpot.x, e) + M.sin(v.car.yaw) * aftArc;
    occ.z = lerp(seat.z, pullSpot.z, e) + M.cos(v.car.yaw) * aftArc;
    occ.y = lerp(seat.y, pullY, e);
    occ.yaw = wrapAngle(v.car.yaw + M.PI * BOARDING.ejectTurnScale * e);
  }

  if (m.progress >= 1) {
    if (occ && !occ.committed) {
      occ.committed = true;
      hooks?.onEjectComplete?.(v.id, occ, events);
    }
    m.open = true;
    v.doorHold = VEHICLE_SIM.doorHoldSeconds;
    m.phase = 'board';
    m.progress = 0;
    m.duration = MOVE.boardSeconds * (1 - BOARDING.boardSlideStart);
  }
}

function placeInDoorway(p: PlayerState, m: Entry, v?: Vehicle): void {
  const t = clamp((boardProgress(m) - BOARDING.boardSlideStart) / (BOARDING.seatedAt - BOARDING.boardSlideStart), 0, 1);
  const seat = m.seat;
  const near = m.side < 0 && v ? seatWorld(v, -1) : seat;
  const cross = eased(m.cross);
  const sx = lerp(near.x, seat.x, cross), sy = lerp(near.y, seat.y, cross), sz = lerp(near.z, seat.z, cross);
  const arc = -BOARDING.entryArcAft * M.sin(t * M.PI);
  p.x = lerp(m.doorX, sx, eased(t)) + M.sin(seat.yaw) * arc;
  p.z = lerp(m.doorZ, sz, eased(t)) + M.cos(seat.yaw) * arc;
  p.y = lerp(m.doorY, sy, eased(t));
  p.grounded = t === 0;
  p.yaw = wrapAngle(seat.yaw - m.side * M.PI * 0.5 * (1 - eased(t / BOARDING.entryTurnEnd)));
}

export function stepVehicleTransition(
  actorId: number,
  p: PlayerState,
  vehicles: readonly Vehicle[],
  world: World,
  dt: number,
  events: SimEvent[],
  frame?: InputFrame,
  hooks?: BoardingHooks,
): boolean {
  if (p.mode.kind === 'entering-vehicle') {
    const m = p.mode;
    const v = vehicles.find((cand) => cand.id === m.vehicleId);
    const buttons = frame?.b ?? 0;
    const interrupt = (buttons & ((BOARDING.movement & ~m.held) | BOARDING.cancel)) !== 0;
    m.held &= buttons;
    const atSeat = m.phase === 'board' && boardProgress(m) > BOARDING.boardSlideStart;
    if (!v || !p.alive || v.hp <= 0 || v.reservedBy !== actorId || v.driverId !== null || v.air.airborne
      || v.car.speed > BOARDING.interceptSpeedLimit || interrupt || m.retreat
      || (m.phase === 'approach' && !guide(p, m, v, vehicles, world, dt, events, hooks))) {
      p.wishing = false;
      p.vx = p.vy = p.vz = 0;
      if (atSeat && p.alive) {
        m.retreat = true;
        if (m.cross > 0) m.cross = Math.max(0, m.cross - dt / BOARDING.crossSeatSeconds);
        else m.progress = Math.max(m.open ? 0 : BOARDING.boardSlideStart, m.progress - dt / m.duration);
        placeInDoorway(p, m, v);
        if (boardProgress(m) > BOARDING.boardSlideStart) return true;
        if (v && v.reservedBy === actorId && m.side > 0) v.doorHold = VEHICLE_SIM.doorHoldSeconds;
      }
      if (v && v.reservedBy === actorId) v.reservedBy = null;
      hooks?.onAbort?.(m.vehicleId, m.occupant, m.phase, events);
      p.mode = { kind: 'on-foot' };
      if (frame) p.yaw = frame.yaw;
      return true;
    }
    if (m.phase === 'approach') return true;
    if (m.phase === 'eject') {
      stepEject(p, m, v, world, dt, events, hooks);
      return true;
    }
    dampVehicleToRest(v, dt, BOARDING.interceptBrakeRate * 1.5);
    const liveDoor = doorWorld(v, world, m.side);
    m.doorX = liveDoor.x;
    m.doorY = liveDoor.y;
    m.doorZ = liveDoor.z;
    if (m.progress >= 1 && m.side < 0) m.cross = Math.min(1, m.cross + dt / BOARDING.crossSeatSeconds);
    m.progress = Math.min(1, m.progress + dt / m.duration);
    m.seat = { ...driverSeatWorld(v), yaw: v.car.yaw };
    placeInDoorway(p, m, v);
    if (m.progress >= 1 && (m.side > 0 || m.cross >= 1)) {
      v.driverId = actorId;
      v.reservedBy = null;
      v.doorHold = 0;
      p.mode = { kind: 'driving', vehicleId: v.id };
      hooks?.onEnterComplete?.(v.id);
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
