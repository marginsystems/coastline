import { strikeCar, type CarInput, type CarState } from './car.ts';
import { M } from './dmath.ts';
import { clamp, damp, wrapAngle } from './math.ts';
import type { CarTune } from './tuning.ts';
import { collideCar, type Air } from './world/drive.ts';
import { groundHeight, surfaceAt, surfaceBelow, type World as MalibuWorld } from './world/world.ts';
import { WORLD_PHYS } from './world.ts';

export const UFO_FLIGHT = {
  hoverClearance: 1.55,
  parkedHoverClearance: 1.15,
  hoverSpringRate: 7.2,
  maxSpeed: 74,
  boostMaxSpeed: 96,
  accelRate: 36,
  boostAccelRate: 54,
  brakeRate: 34,
  dragRate: 1.85,
  reverseMaxSpeed: 28,
  turnRate: 2.35,
  turnDamp: 7.5,
  climbSpeed: 26,
  descendSpeed: 24,
  vtolDamp: 6.2,
  unmannedSinkRate: 6.5,
  ceilingY: 260,
  waterFloorY: WORLD_PHYS.seaLevel + 0.25,
  maxTiltPitch: 0.24,
  maxTiltRoll: 0.34,
  tiltRate: 6.8,
  boostDrainRate: 0.14,
  boostRechargeRate: 0.28,
  worldBoundPad: 90,
  bobAmp: 0.08,
  bobFreq: 2.4,
  hardHitVy: 18,
  idleRpm: 0.24,
  rimProbeRadius: 1.5,
  surfaceLookAbove: 1.2,
} as const;

export function stepUfoFlight(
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

  const prevSpeed = car.forwardSpeed;
  const wantBoost = hasDriver && input.boost && car.boost > 0.04;
  if (wantBoost) {
    car.boosting = true;
    car.boost = Math.max(0, car.boost - UFO_FLIGHT.boostDrainRate * (tune.boostDrainScale ?? 1) * dt);
    car.boostCooldown = 0;
  } else {
    car.boosting = false;
    car.boost = Math.min(1, car.boost + UFO_FLIGHT.boostRechargeRate * (tune.boostRechargeScale ?? 1) * dt);
  }

  let fwd = car.forwardSpeed;
  if (!hasDriver) {
    fwd *= M.exp(-UFO_FLIGHT.dragRate * 2.2 * dt);
    if (Math.abs(fwd) < 0.08) fwd = 0;
    car.yawRate = damp(car.yawRate, 0, UFO_FLIGHT.turnDamp, dt);
  } else {
    const top = car.boosting ? UFO_FLIGHT.boostMaxSpeed : UFO_FLIGHT.maxSpeed;
    const accel = car.boosting ? UFO_FLIGHT.boostAccelRate : UFO_FLIGHT.accelRate;
    if (input.throttle > 0 || car.boosting) {
      const pull = car.boosting ? Math.max(1, input.throttle) : input.throttle;
      fwd = Math.min(top, fwd + accel * pull * dt);
    } else if (input.brake > 0) {
      if (fwd > 0.8) fwd = Math.max(0, fwd - UFO_FLIGHT.brakeRate * input.brake * dt);
      else fwd = Math.max(-UFO_FLIGHT.reverseMaxSpeed, fwd - UFO_FLIGHT.accelRate * 0.7 * input.brake * dt);
    } else {
      fwd *= M.exp(-UFO_FLIGHT.dragRate * dt);
      if (Math.abs(fwd) < 0.06) fwd = 0;
    }
    const targetYaw = input.steer * UFO_FLIGHT.turnRate;
    car.yawRate = damp(car.yawRate, targetYaw, UFO_FLIGHT.turnDamp, dt);
  }

  car.yaw = wrapAngle(car.yaw + car.yawRate * dt);
  car.steer = damp(car.steer, input.steer, 12, dt);
  car.wheelAngle = car.steer * 0.35;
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

  const pad = UFO_FLIGHT.worldBoundPad;
  const minX = world.map.bounds.minX + pad;
  const maxX = world.map.bounds.maxX - pad;
  const minZ = world.map.bounds.minZ + pad;
  const maxZ = world.map.bounds.maxZ - pad;
  if (car.x < minX || car.x > maxX || car.z < minZ || car.z > maxZ) {
    car.x = clamp(car.x, minX, maxX);
    car.z = clamp(car.z, minZ, maxZ);
    car.yaw = wrapAngle(M.atan2(-car.x, -car.z));
  }

  const probeY = air.y + UFO_FLIGHT.surfaceLookAbove;
  const rim = UFO_FLIGHT.rimProbeRadius;
  let rawGround = surfaceBelow(world, car.x, probeY, car.z, 300) ?? groundHeight(world, car.x, car.z);
  for (const [ox, oz] of [[rim, 0], [-rim, 0], [0, rim], [0, -rim]] as const) {
    const sample = surfaceBelow(world, car.x + ox, probeY, car.z + oz, 300);
    if (sample !== null && sample > rawGround) rawGround = sample;
  }
  const surface = surfaceAt(world, car.x, car.z);
  air.surface = surface;
  const baseFloor = surface === 'water' ? Math.max(rawGround, UFO_FLIGHT.waterFloorY) : rawGround;
  const hoverFloor = baseFloor + (hasDriver ? UFO_FLIGHT.hoverClearance : UFO_FLIGHT.parkedHoverClearance);

  if (!hasDriver) {
    if (air.y > hoverFloor + 0.15) {
      air.vy = damp(air.vy, -UFO_FLIGHT.unmannedSinkRate, 4, dt);
      air.y = Math.max(hoverFloor, air.y + air.vy * dt);
    } else {
      air.y = damp(air.y, hoverFloor, UFO_FLIGHT.hoverSpringRate, dt);
      air.vy = 0;
    }
  } else if (input.handbrake) {
    air.vy = damp(air.vy, UFO_FLIGHT.climbSpeed + (car.boosting ? 6 : 0), UFO_FLIGHT.vtolDamp, dt);
    air.y += air.vy * dt;
  } else if (input.dive) {
    air.vy = damp(air.vy, -UFO_FLIGHT.descendSpeed, UFO_FLIGHT.vtolDamp, dt);
    air.y += air.vy * dt;
  } else if (air.y > hoverFloor + 0.35) {
    air.vy = damp(air.vy, 0, UFO_FLIGHT.vtolDamp, dt);
    air.y += air.vy * dt;
  } else {
    air.y = damp(air.y, hoverFloor, UFO_FLIGHT.hoverSpringRate, dt);
    air.vy = 0;
  }

  if (air.y >= UFO_FLIGHT.ceilingY) {
    air.y = UFO_FLIGHT.ceilingY;
    if (air.vy > 0) air.vy = 0;
  }
  if (air.y < hoverFloor) {
    air.landed = Math.max(0, -air.vy);
    if (air.landed > UFO_FLIGHT.hardHitVy) strikeCar(car, air.landed * 0.35, 0, 0);
    air.y = hoverFloor;
    if (air.vy < 0) air.vy = 0;
  }

  air.airborne = air.y - baseFloor > UFO_FLIGHT.hoverClearance + 0.5;
  air.airSeconds = air.airborne ? air.airSeconds + dt : 0;

  const targetPitch = hasDriver ? clamp(fwd / UFO_FLIGHT.boostMaxSpeed * UFO_FLIGHT.maxTiltPitch, -UFO_FLIGHT.maxTiltPitch, UFO_FLIGHT.maxTiltPitch) : 0;
  const targetRoll = hasDriver ? clamp(-input.steer * UFO_FLIGHT.maxTiltRoll, -UFO_FLIGHT.maxTiltRoll, UFO_FLIGHT.maxTiltRoll) : 0;
  air.pitch = damp(air.pitch, targetPitch, UFO_FLIGHT.tiltRate, dt);
  air.roll = damp(air.roll, targetRoll, UFO_FLIGHT.tiltRate, dt);

  collideCar(car, world, air.y);
  car.speed = M.hypot(car.vx, car.vz);
  car.forwardSpeed = car.vx * M.sin(car.yaw) + car.vz * M.cos(car.yaw);
  air.waterSeconds = surface === 'water' && !air.airborne ? air.waterSeconds + dt : 0;
  car.onRoad = !air.airborne && surface === 'road';
  car.gear = clamp(1 + Math.floor(car.speed / 15), 1, 6);
  car.rpm = clamp(UFO_FLIGHT.idleRpm + car.speed / UFO_FLIGHT.boostMaxSpeed * 0.72 + (car.boosting ? 0.14 : 0), UFO_FLIGHT.idleRpm, 1);
  car.wheelSpin = car.boosting ? 0.5 : 0;
  if (car.boostCooldown > 0) car.boostCooldown = Math.max(0, car.boostCooldown - dt);
}
