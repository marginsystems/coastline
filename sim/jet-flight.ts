import { strikeCar, type CarInput, type CarState } from './car.ts';
import type { SimEvent } from './combat.ts';
import { M } from './dmath.ts';
import { clamp, damp, wrapAngle } from './math.ts';
import { MOVE, type PlayerState } from './player.ts';
import type { CarTune } from './tuning.ts';
import { findSafeExitSpot, type Vehicle } from './vehicles.ts';
import { collideCar, type Air } from './world/drive.ts';
import { groundHeight, surfaceAt, surfaceBelow, type World as MalibuWorld } from './world/world.ts';
import { WORLD_PHYS, type World } from './world.ts';

export const JET_FLIGHT = {
  takeoffSpeed: 22,
  autoLiftBoostSpeed: 32,
  takeoffLiftVy: 11,
  cruiseSpeed: 52,
  minFlightSpeed: 24,
  maxSpeed: 88,
  boostMaxSpeed: 112,
  groundAccel: 26,
  airAccel: 30,
  boostAccel: 48,
  brakeDecel: 26,
  airBrakeDecel: 22,
  coastDecel: 4.5,
  reverseMaxSpeed: 8,
  reverseAccel: 10,
  groundTurnRate: 1.95,
  airTurnRate: 1.38,
  turnDamp: 6.5,
  climbRate: 24,
  diveRate: 28,
  boostClimbBonus: 6,
  glideDescent: 9.5,
  stallDescent: 7.5,
  unmannedSinkRate: 12,
  unmannedSlowRate: 0.45,
  maxPitch: 0.58,
  pitchRate: 4.5,
  maxBank: 0.72,
  bankRate: 5.5,
  levelRollRate: 9.5,
  ceilingY: 260,
  waterSkimY: WORLD_PHYS.seaLevel + 0.35,
  touchdownHardVy: 15,
  boostDrainRate: 0.16,
  boostRechargeRate: 0.24,
  worldBoundPad: 90,
  bailoutMinAltitude: 6,
  bailoutClearLift: 1.5,
  bailoutCarryVel: 0.35,
  bailoutUpVy: 4.2,
  gearMax: 6,
  idleRpm: 0.16,
  grazeMinSpeed: 14,
  flareHeight: 8,
  flareTargetVy: -3.2,
} as const;

export function shouldJetBailout(
  vehicle: Pick<Vehicle, 'kind' | 'car' | 'air'>,
  world: Pick<World, 'groundAt'> & Partial<Pick<World, 'groundBelow'>>,
): boolean {
  if ((vehicle.kind !== 'jet' && vehicle.kind !== 'ufo') || !vehicle.air.airborne) return false;
  const below = world.groundBelow?.(vehicle.car.x, vehicle.air.y + 0.5, vehicle.car.z, 300);
  const floor = Math.max(below ?? world.groundAt(vehicle.car.x, vehicle.car.z), WORLD_PHYS.seaLevel);
  return vehicle.air.y - floor >= JET_FLIGHT.bailoutMinAltitude;
}

function clearBailoutPosition(
  x: number,
  y: number,
  z: number,
  world: World,
): { readonly x: number; readonly y: number; readonly z: number } {
  const isClear = (px: number, py: number, pz: number): boolean =>
    world.blockedAt(px, py + 0.05, pz, MOVE.standHeight - 0.05) === null
    && world.pushCircleOut(px, pz, WORLD_PHYS.playerRadius, py + 0.05, MOVE.standHeight - 0.05) === null;
  let sx = x;
  let sy = y;
  let sz = z;
  for (let pass = 0; pass < 4; pass++) {
    if (isClear(sx, sy, sz)) return { x: sx, y: sy, z: sz };
    const push = world.pushCircleOut(sx, sz, WORLD_PHYS.playerRadius, sy + 0.05, MOVE.standHeight - 0.05);
    if (push) {
      sx += push.x;
      sz += push.z;
    }
    const hit = world.blockedAt(sx, sy + 0.05, sz, MOVE.standHeight - 0.05);
    if (hit) sy = Math.max(sy + 0.5, hit.maxY + 0.08);
  }
  while (sy < 300) {
    if (isClear(sx, sy, sz)) return { x: sx, y: sy, z: sz };
    const hit = world.blockedAt(sx, sy + 0.05, sz, MOVE.standHeight - 0.05);
    sy = hit ? Math.max(sy + 1, hit.maxY + 0.12) : sy + 1.5;
  }
  return { x: sx, y: 300, z: sz };
}

export function exitDrivenVehicle(
  actorId: number,
  player: PlayerState,
  vehicle: Vehicle | undefined,
  world: World,
  events: SimEvent[],
): void {
  if (!vehicle) {
    player.mode = { kind: 'on-foot' };
    return;
  }
  vehicle.driverId = null;
  if (shouldJetBailout(vehicle, world)) {
    const safe = clearBailoutPosition(vehicle.car.x, vehicle.air.y + JET_FLIGHT.bailoutClearLift, vehicle.car.z, world);
    player.x = safe.x;
    player.y = safe.y;
    player.z = safe.z;
    player.vx = vehicle.car.vx * JET_FLIGHT.bailoutCarryVel;
    player.vy = JET_FLIGHT.bailoutUpVy;
    player.vz = vehicle.car.vz * JET_FLIGHT.bailoutCarryVel;
    player.yaw = vehicle.car.yaw;
    player.pitch = -0.25;
    player.grounded = false;
    player.chute = 'dive';
    player.chuteLocked = false;
    player.mode = { kind: 'on-foot' };
    events.push({ kind: 'exit-vehicle', actorId, vehicleId: vehicle.id });
    return;
  }
  const exit = findSafeExitSpot(vehicle, world, MOVE.standHeight);
  const aircraftMidair = (vehicle.kind === 'ufo' || vehicle.kind === 'jet')
    && (exit.y < vehicle.air.y - 2.2 || world.blockedAt(exit.x, exit.y + 0.08, exit.z, MOVE.standHeight - 0.08) !== null);
  if (aircraftMidair) {
    const safe = clearBailoutPosition(vehicle.car.x, vehicle.air.y + JET_FLIGHT.bailoutClearLift, vehicle.car.z, world);
    player.x = safe.x;
    player.y = safe.y;
    player.z = safe.z;
    player.vx = vehicle.car.vx * JET_FLIGHT.bailoutCarryVel;
    player.vy = 0;
    player.vz = vehicle.car.vz * JET_FLIGHT.bailoutCarryVel;
    player.yaw = vehicle.car.yaw;
    player.pitch = MOVE.exitPitch;
    player.grounded = false;
    player.chute = 'none';
    player.chuteLocked = false;
    player.mode = { kind: 'on-foot' };
    events.push({ kind: 'exit-vehicle', actorId, vehicleId: vehicle.id });
    return;
  }
  player.mode = {
    kind: 'exiting-vehicle',
    vehicleId: vehicle.id,
    progress: 0,
    duration: MOVE.exitSeconds,
    exitX: exit.x,
    exitY: exit.y,
    exitZ: exit.z,
  };
}

export function stepJetFlight(
  car: CarState,
  air: Air,
  input: CarInput,
  world: MalibuWorld,
  dt: number,
  tune: CarTune,
  hasDriver: boolean,
): void {
  car.impact = 0;
  car.wallContact = false;
  car.wallNx = 0;
  car.wallNz = 0;
  air.landed = 0;
  air.curb = 0;
  air.curbPitch = 0;
  air.curbStrike = 0;
  air.surface = surfaceAt(world, car.x, car.z);

  const prevSpeed = car.forwardSpeed;
  const wantBoost = hasDriver && input.boost && car.boost > 0.04 && (input.throttle > 0 || air.airborne);
  if (wantBoost) {
    car.boosting = true;
    car.boost = Math.max(0, car.boost - JET_FLIGHT.boostDrainRate * (tune.boostDrainScale ?? 1) * dt);
    car.boostCooldown = 0;
  } else {
    car.boosting = false;
    car.boost = Math.min(1, car.boost + JET_FLIGHT.boostRechargeRate * (tune.boostRechargeScale ?? 1) * dt);
  }

  const maxSpeed = car.boosting ? JET_FLIGHT.boostMaxSpeed : JET_FLIGHT.maxSpeed;
  let fwd = car.forwardSpeed;

  if (!hasDriver) {
    if (air.airborne) {
      fwd = Math.max(0, fwd * M.exp(-JET_FLIGHT.unmannedSlowRate * dt));
      air.vy = damp(air.vy, -JET_FLIGHT.unmannedSinkRate, 3.2, dt);
      air.roll = damp(air.roll, 0, JET_FLIGHT.levelRollRate, dt);
      car.yawRate = damp(car.yawRate, 0, JET_FLIGHT.turnDamp, dt);
    } else {
      fwd = fwd > 0 ? Math.max(0, fwd - JET_FLIGHT.brakeDecel * dt) : Math.min(0, fwd + JET_FLIGHT.brakeDecel * dt);
      car.yawRate = damp(car.yawRate, 0, JET_FLIGHT.turnDamp, dt);
      air.roll = damp(air.roll, 0, JET_FLIGHT.levelRollRate, dt);
    }
  } else if (air.airborne) {
    if (car.boosting) {
      fwd = Math.min(maxSpeed, fwd + JET_FLIGHT.boostAccel * dt);
    } else if (input.throttle > 0) {
      fwd = Math.min(JET_FLIGHT.maxSpeed, fwd + JET_FLIGHT.airAccel * input.throttle * dt);
    } else if (input.brake > 0) {
      fwd = Math.max(JET_FLIGHT.minFlightSpeed * 0.65, fwd - JET_FLIGHT.airBrakeDecel * input.brake * dt);
    } else if (fwd > JET_FLIGHT.cruiseSpeed) {
      fwd = Math.max(JET_FLIGHT.cruiseSpeed, fwd - JET_FLIGHT.coastDecel * dt);
    } else if (fwd < JET_FLIGHT.cruiseSpeed) {
      fwd = Math.min(JET_FLIGHT.cruiseSpeed, fwd + JET_FLIGHT.airAccel * 0.45 * dt);
    }

    const targetYaw = input.steer * JET_FLIGHT.airTurnRate;
    car.yawRate = damp(car.yawRate, targetYaw, JET_FLIGHT.turnDamp, dt);
    air.roll = damp(air.roll, -input.steer * JET_FLIGHT.maxBank, JET_FLIGHT.bankRate, dt);

    let targetVy = 0;
    if (input.handbrake) {
      targetVy = JET_FLIGHT.climbRate + (car.boosting ? JET_FLIGHT.boostClimbBonus : 0);
    } else if (input.dive) {
      targetVy = -JET_FLIGHT.diveRate;
    } else if (input.brake > 0) {
      const approxGround = Math.max(surfaceBelow(world, car.x, air.y + 1.0, car.z, 300) ?? groundHeight(world, car.x, car.z), JET_FLIGHT.waterSkimY);
      const flare = air.y - approxGround < JET_FLIGHT.flareHeight;
      targetVy = flare ? JET_FLIGHT.flareTargetVy : -JET_FLIGHT.glideDescent * input.brake;
    } else if (fwd < JET_FLIGHT.minFlightSpeed) {
      targetVy = -JET_FLIGHT.stallDescent;
    }
    air.vy = damp(air.vy, targetVy, JET_FLIGHT.pitchRate, dt);
  } else {
    if (car.boosting) {
      fwd = Math.min(maxSpeed, fwd + JET_FLIGHT.boostAccel * dt);
    } else if (input.throttle > 0) {
      fwd = Math.min(JET_FLIGHT.maxSpeed, fwd + JET_FLIGHT.groundAccel * input.throttle * dt);
    } else if (input.brake > 0) {
      if (fwd > 0.6) fwd = Math.max(0, fwd - JET_FLIGHT.brakeDecel * input.brake * dt);
      else fwd = Math.max(-JET_FLIGHT.reverseMaxSpeed, fwd - JET_FLIGHT.reverseAccel * input.brake * dt);
    } else if (fwd > 0) {
      fwd = Math.max(0, fwd - JET_FLIGHT.coastDecel * dt);
    } else if (fwd < 0) {
      fwd = Math.min(0, fwd + JET_FLIGHT.brakeDecel * 0.5 * dt);
    }

    const steerFactor = clamp(Math.abs(fwd) / 8, 0.25, 1) * (fwd < -0.2 ? -1 : 1);
    const targetYaw = input.steer * JET_FLIGHT.groundTurnRate * steerFactor;
    car.yawRate = damp(car.yawRate, targetYaw, JET_FLIGHT.turnDamp, dt);
    air.roll = damp(air.roll, 0, JET_FLIGHT.levelRollRate, dt);

    const pullUp = fwd >= JET_FLIGHT.takeoffSpeed && (input.handbrake || (car.boosting && fwd >= JET_FLIGHT.autoLiftBoostSpeed));
    if (pullUp) {
      air.airborne = true;
      air.airSeconds = dt;
      air.vy = JET_FLIGHT.takeoffLiftVy;
    }
  }

  car.yaw = wrapAngle(car.yaw + car.yawRate * dt);
  car.steer = damp(car.steer, input.steer, 12, dt);
  car.wheelAngle = car.steer * 0.42;
  car.forwardSpeed = fwd;
  car.vx = M.sin(car.yaw) * fwd;
  car.vz = M.cos(car.yaw) * fwd;
  car.speed = Math.abs(fwd);
  car.longAccel = dt > 0 ? (fwd - prevSpeed) / dt : 0;
  car.latAccel = car.yawRate * fwd;
  car.drifting = false;
  car.slip = 0;

  car.x += car.vx * dt;
  car.z += car.vz * dt;
  car.distance += car.speed * dt;

  const pad = JET_FLIGHT.worldBoundPad;
  const minX = world.map.bounds.minX + pad;
  const maxX = world.map.bounds.maxX - pad;
  const minZ = world.map.bounds.minZ + pad;
  const maxZ = world.map.bounds.maxZ - pad;
  if (car.x < minX || car.x > maxX || car.z < minZ || car.z > maxZ) {
    car.x = clamp(car.x, minX, maxX);
    car.z = clamp(car.z, minZ, maxZ);
    car.yaw = wrapAngle(M.atan2(-car.x, -car.z));
  }

  const rawGround = surfaceBelow(world, car.x, air.y + 1.0, car.z, 300) ?? groundHeight(world, car.x, car.z);
  const surface = surfaceAt(world, car.x, car.z);
  air.surface = surface;
  const floor = surface === 'water' ? Math.max(rawGround, JET_FLIGHT.waterSkimY) : rawGround;

  if (air.airborne) {
    air.airSeconds += dt;
    air.y += air.vy * dt;
    if (air.y >= JET_FLIGHT.ceilingY) {
      air.y = JET_FLIGHT.ceilingY;
      if (air.vy > 0) air.vy = 0;
    }
    if (air.y <= floor) {
      air.landed = Math.max(0, -air.vy);
      if (air.landed > JET_FLIGHT.touchdownHardVy) strikeCar(car, air.landed * 0.45, 0, 0);
      air.y = floor;
      air.vy = 0;
      air.airborne = false;
      air.airSeconds = 0;
    }
  } else {
    air.y = floor;
    air.vy = 0;
  }

  const targetPitch = air.airborne
    ? clamp(-M.atan2(air.vy, Math.max(12, car.speed)), -JET_FLIGHT.maxPitch, JET_FLIGHT.maxPitch)
    : 0;
  air.pitch = damp(air.pitch, targetPitch, JET_FLIGHT.pitchRate, dt);

  collideCar(car, world, air.y);
  car.speed = M.hypot(car.vx, car.vz);
  car.forwardSpeed = car.vx * M.sin(car.yaw) + car.vz * M.cos(car.yaw);
  if (air.airborne && car.wallContact && car.forwardSpeed < JET_FLIGHT.grazeMinSpeed) {
    const outX = -car.wallNx;
    const outZ = -car.wallNz;
    if (M.hypot(outX, outZ) > 0.1) {
      car.yaw = wrapAngle(M.atan2(outX, outZ));
    }
    car.forwardSpeed = Math.max(JET_FLIGHT.grazeMinSpeed, car.speed);
    car.vx = M.sin(car.yaw) * car.forwardSpeed;
    car.vz = M.cos(car.yaw) * car.forwardSpeed;
    car.speed = car.forwardSpeed;
  }
  air.waterSeconds = surface === 'water' && !air.airborne ? air.waterSeconds + dt : 0;
  car.onRoad = !air.airborne && surface === 'road';
  car.gear = clamp(1 + Math.floor(car.speed / 16), 1, JET_FLIGHT.gearMax);
  car.rpm = clamp(0.2 + car.speed / JET_FLIGHT.boostMaxSpeed * 0.8 + (car.boosting ? 0.12 : 0), 0.18, 1);
  car.wheelSpin = car.boosting ? 0.6 : 0;
  if (car.boostCooldown > 0) car.boostCooldown = Math.max(0, car.boostCooldown - dt);
  if (car.speed < 0.05 && !air.airborne && !hasDriver) {
    car.vx = car.vz = car.speed = car.forwardSpeed = 0;
    car.gear = 1;
    car.rpm = JET_FLIGHT.idleRpm;
  }
}
