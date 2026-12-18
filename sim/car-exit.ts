import { DT } from './clock.ts';
import type { SimEvent } from './combat.ts';
import { M } from './dmath.ts';
import { BTN, type InputFrame } from './input.ts';
import { exitDrivenVehicle } from './jet-flight.ts';
import { launchPlayerRagdoll, stepPlayerRagdoll, type PlayerState } from './player.ts';
import { isSpecialVehicleId } from './vehicle-catalog.ts';
import { driverDoorWorld, driverSeatWorld, VEHICLE_SIM, type Vehicle } from './vehicles.ts';
import type { World } from './world.ts';

export const CAR_EXIT = {
  bailoutSpeed: 8.5,
  restSpeed: VEHICLE_SIM.boardSpeedLimit,
  brakeAbove: 0.5,
  stopTimeout: 6,
  bailPush: 3.4,
  bailLift: 1.5,
  bailRagdollSeconds: 1.7,
  keep: BTN.LEFT | BTN.RIGHT | BTN.ACTIVE | BTN.HORN,
} as const;

export type CarExitStart = 'exit' | 'stopping' | 'bailout';

function canStop(v: Vehicle): boolean {
  return !isSpecialVehicleId(v.kind) && v.hp > 0 && !v.air.airborne;
}

function leaveMovingCar(actorId: number, p: PlayerState, v: Vehicle, world: World, events: SimEvent[]): CarExitStart {
  if (bailOutOfCar(actorId, p, v, world, events)) return 'bailout';
  exitDrivenVehicle(actorId, p, v, world, events);
  return 'exit';
}

export function requestCarExit(actorId: number, p: PlayerState, v: Vehicle | undefined, world: World, events: SimEvent[]): CarExitStart {
  if (!v || isSpecialVehicleId(v.kind) || p.mode.kind !== 'driving' || v.car.speed <= CAR_EXIT.restSpeed) {
    exitDrivenVehicle(actorId, p, v, world, events);
    return 'exit';
  }
  if (v.car.speed >= CAR_EXIT.bailoutSpeed || !canStop(v)) return leaveMovingCar(actorId, p, v, world, events);
  p.mode = { kind: 'driving', vehicleId: v.id, stopping: 0 };
  return 'stopping';
}

export function bailOutOfCar(actorId: number, p: PlayerState, v: Vehicle, world: World, events: SimEvent[]): boolean {
  const seat = driverSeatWorld(v);
  const door = driverDoorWorld(v, world);
  const rx = M.cos(v.car.yaw), rz = -M.sin(v.car.yaw);
  const side = (door.x - seat.x) * rx + (door.z - seat.z) * rz < 0 ? -1 : 1;
  const nx = rx * side, nz = rz * side;
  v.driverId = null;
  p.mode = { kind: 'on-foot' };
  p.x = seat.x;
  p.y = seat.y;
  p.z = seat.z;
  p.yaw = v.car.yaw;
  p.pitch = 0;
  p.gesture = null;
  p.wishing = false;
  launchPlayerRagdoll(p, v.car.vx + nx * CAR_EXIT.bailPush, CAR_EXIT.bailLift, v.car.vz + nz * CAR_EXIT.bailPush, CAR_EXIT.bailRagdollSeconds);
  if (!p.ragdoll) {
    v.driverId = actorId;
    p.mode = { kind: 'driving', vehicleId: v.id };
    return false;
  }
  p.ragdoll.source = v.id;
  v.coasting = true;
  v.doorHold = VEHICLE_SIM.doorHoldSeconds;
  stepPlayerRagdoll(p, world, DT);
  events.push({ kind: 'exit-vehicle', actorId, vehicleId: v.id });
  return true;
}

export function stoppingFrame(v: Vehicle, frame: InputFrame): InputFrame {
  const fwd = v.car.forwardSpeed;
  const pedal = fwd > CAR_EXIT.brakeAbove ? BTN.BACK : fwd < -CAR_EXIT.brakeAbove ? BTN.FWD : BTN.JUMP;
  return { ...frame, b: (frame.b & CAR_EXIT.keep) | pedal };
}

export function stepStoppingExit(
  actorId: number,
  p: PlayerState,
  v: Vehicle,
  frame: InputFrame,
  world: World,
  events: SimEvent[],
  dt: number,
): InputFrame | null {
  if (p.mode.kind !== 'driving' || p.mode.stopping === undefined) return frame;
  const elapsed = p.mode.stopping + dt;
  if (v.car.speed <= CAR_EXIT.restSpeed) {
    exitDrivenVehicle(actorId, p, v, world, events);
    return null;
  }
  if (elapsed >= CAR_EXIT.stopTimeout || !canStop(v)) {
    leaveMovingCar(actorId, p, v, world, events);
    return null;
  }
  p.mode = { kind: 'driving', vehicleId: v.id, stopping: elapsed };
  return stoppingFrame(v, frame);
}

export function driveOrLeave(
  actorId: number,
  p: PlayerState,
  v: Vehicle,
  frame: InputFrame,
  interact: boolean,
  world: World,
  events: SimEvent[],
  dt: number,
): InputFrame | null {
  if (p.mode.kind !== 'driving') return null;
  if (p.mode.stopping !== undefined && interact) {
    p.mode = { kind: 'driving', vehicleId: v.id };
    return frame;
  }
  if (p.mode.stopping !== undefined) return stepStoppingExit(actorId, p, v, frame, world, events, dt);
  if (!interact) return frame;
  return requestCarExit(actorId, p, v, world, events) === 'stopping' ? stoppingFrame(v, frame) : null;
}
