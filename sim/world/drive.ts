import { CAR, COASTING, driveCar, finishCarStep, followTrack, strikeCar, type CarDrive, type CarHandling, type CarInput, type CarState, type VehicleGrip } from '../car.ts';
import { clamp, damp, lerp, wrapAngle } from '../math.ts';
import { CAR_TUNES, type CarTune } from '../tuning.ts';
import { BENCH_FALL } from './cafe-patio.ts';
import { STOREFRONT, type Storefront } from './storefront.ts';
import { BARREL_FALL } from './beach-barrels.ts';
import { SIGN_FALL } from './beach-signs.ts';
import { createLampFall, LAMP_FALL } from './lamp-fall.ts';
import { HYDRANT_FALL } from './hydrant-fall.ts';
import { createSignalFall } from './traffic-signals.ts';
import { hullReach, VEHICLES } from './vehicle-contact.ts';
import { cafeDeckAt, groundHeight, pushOutOfBlocks, surfaceAt, type Push, type Surface, type World } from './world.ts';

export interface Air {
  y: number;
  vy: number;
  airborne: boolean;
  airSeconds: number;
  landed: number;
  surface: Surface;
  waterSeconds: number;
  pitch: number;
}

export const DRIVE = {
  gravity: 22,
  earthGravity: 9.81,
  airDensity: 1.225,
  wetGrip: 0.81,
  slideCorneringScale: 2.4,
  garageTyreGain: [1.06, 1.12],
  surfaceGrip: { road: 1, grass: 0.69, sand: 0.66, water: 0.39 },
  rollingSurface: { road: 1, grass: 2.4, sand: 3.2, water: 4 },
  stepUp: 0.7,
  takeOffDrop: 0.06,
  airYawDamping: 0.6,
  airSteerYawRate: 0.5,
  airDrag: 0.02,
  airAccelRate: 8,
  hardLanding: 7,
  waterDrag: 2.6,
  sandDrag: 0.16,
  grassDrag: 0.22,
  bodyOffsets: [1.25, -1.25],
  bodyRadius: 1.05,
  contactPasses: 3,
  wallRestitution: 0.25,
  wallScrub: 0.02,
  spinFromImpact: 0.05,
  maxBounceYawKick: 1.8,
  loopReach: 30,
  pitchPerClimb: 0.9,
  pitchDampRate: 12,
  maxPitch: 0.45,
} as const;

export function cityGrip(surface: Surface, wetness: number, garageTyres = false): VehicleGrip {
  const { friction, rolling, wheelbase, steerAngle, dragArea, mass } = VEHICLES.coupe;
  return {
    slideCorneringScale: DRIVE.slideCorneringScale,
    tyreAcceleration: friction * DRIVE.earthGravity * DRIVE.surfaceGrip[surface] * lerp(1, DRIVE.wetGrip, clamp(wetness, 0, 1))
      * (garageTyres && surface === 'road' ? lerp(...DRIVE.garageTyreGain, clamp(wetness, 0, 1)) : 1),
    rollingAcceleration: rolling * DRIVE.earthGravity * DRIVE.rollingSurface[surface],
    dragFactor: DRIVE.airDensity * dragArea / (2 * mass),
    wheelbase, steerAngle,
  };
}

export const CITY_HANDLING: CarHandling = {
  handbrakeDecel: 16,
  handbrakeGrip: 2.6,
  powerSlideGrip: 5.8,
  slideSpeedKeep: 0.86,
  driftYawRate: 2.1,
  driftLateralLimit: 54,
  carveYawRate: 0.15,
  handbrakeYawRate: 2.9,
  handbrakeYawLimit: 72,
};

export function createAir(): Air {
  return { y: 0, vy: 0, airborne: false, airSeconds: 0, landed: 0, surface: 'road', waterSeconds: 0, pitch: 0 };
}

export function placeCar(car: CarState, air: Air, x: number, z: number, yaw: number): void {
  car.x = x;
  car.z = z;
  car.yaw = yaw;
  car.vx = 0;
  car.vz = 0;
  car.yawRate = 0;
  car.steer = 0;
  car.wheelAngle = 0;
  car.kick = 0;
  car.powerOverHold = 0;
  car.grip = CAR.gripFull;
  car.drifting = false;
  car.slip = 0;
  car.speed = 0;
  car.forwardSpeed = 0;
  car.boosting = false;
  car.boostCooldown = 0;
  car.boostRechargeTime = 0;
  car.impact = 0;
  car.wallContact = false;
  car.wallNx = 0;
  car.wallNz = 0;
  car.longAccel = 0;
  car.latAccel = 0;
  air.y = 0;
  air.vy = 0;
  air.airborne = false;
  air.airSeconds = 0;
  air.waterSeconds = 0;
  air.pitch = 0;
  air.landed = 0;
}

function bounce(car: CarState, push: Push): void {
  car.x += push.x;
  car.z += push.z;
  car.wallContact = true;
  const into = -(car.vx * push.nx + car.vz * push.nz);
  if (into <= 0) return;
  strikeCar(car, into, -push.nx, -push.nz);
  car.vx += push.nx * into * (1 + DRIVE.wallRestitution);
  car.vz += push.nz * into * (1 + DRIVE.wallRestitution);
  const scrub = clamp(1 - into * DRIVE.wallScrub, 0.55, 1);
  car.vx *= scrub;
  car.vz *= scrub;
  const side = Math.sin(car.yaw) * push.nz - Math.cos(car.yaw) * push.nx;
  car.yawRate += clamp(side * into * DRIVE.spinFromImpact, -DRIVE.maxBounceYawKick, DRIVE.maxBounceYawKick);
}

export function collideCar(car: CarState, world: World, bottom: number): void {
  const body = { ...VEHICLES.coupe, yaw: car.yaw };
  const reach = Math.hypot(body.halfWidth, body.halfLength);
  for (let pass = 0; pass < DRIVE.contactPasses; pass++) {
    const push = pushOutOfBlocks(world, car.x, car.z, reach, bottom, body.height, body);
    if (!push) break;
    const closing = -(car.vx * push.nx + car.vz * push.nz);
    if (push.sign && closing >= SIGN_FALL.breakSpeed) {
      world.signFalls.set(push.sign, { x: -push.nx, z: -push.nz, elapsed: 0 });
      car.x += push.x;
      car.z += push.z;
      strikeCar(car, closing * SIGN_FALL.impactDamage, -push.nx, -push.nz);
      const lost = closing * (1 - SIGN_FALL.retainedSpeed);
      car.vx += push.nx * lost;
      car.vz += push.nz * lost;
      continue;
    }
    if (push.mast && closing >= LAMP_FALL.breakSpeed) {
      world.signalFalls.set(push.mast, createSignalFall(push.mast, car.vx, car.vz, closing));
      car.x += push.x;
      car.z += push.z;
      strikeCar(car, closing * LAMP_FALL.impactDamage, -push.nx, -push.nz);
      const lost = closing * (1 - LAMP_FALL.retainedSpeed);
      car.vx += push.nx * lost;
      car.vz += push.nz * lost;
      continue;
    }
    if (push.barrel && closing >= BARREL_FALL.breakSpeed) {
      world.barrelFalls.set(push.barrel, { x: -push.nx, z: -push.nz, elapsed: 0 });
      strikeCar(car, closing * BARREL_FALL.impactDamage, -push.nx, -push.nz);
      const lost = closing * (1 - BARREL_FALL.retainedSpeed);
      car.vx += push.nx * lost;
      car.vz += push.nz * lost;
      continue;
    }
    if (push.hydrant && closing >= HYDRANT_FALL.breakSpeed) {
      const speed = Math.hypot(car.vx, car.vz);
      world.hydrantFalls.set(push.hydrant, { x: car.vx / speed, z: car.vz / speed, elapsed: 0 });
      strikeCar(car, closing * HYDRANT_FALL.impactDamage, -push.nx, -push.nz);
      const lost = closing * (1 - HYDRANT_FALL.retainedSpeed);
      car.vx += push.nx * lost;
      car.vz += push.nz * lost;
      continue;
    }
    if (push.bench && closing >= BENCH_FALL.breakSpeed) {
      const direction = Math.abs(car.vz) < closing * 0.1 ? push.bench.outward : car.vz < 0 ? -1 : 1;
      world.benchFalls.set(push.bench, { direction, elapsed: 0 });
      strikeCar(car, closing * BENCH_FALL.impactDamage, -push.nx, -push.nz);
      const lost = closing * (1 - BENCH_FALL.retainedSpeed);
      car.vx += push.nx * lost;
      car.vz += push.nz * lost;
      continue;
    }
    if (push.lamp && closing >= LAMP_FALL.breakSpeed) {
      world.lampFalls.set(push.lamp, createLampFall(car.vx, car.vz, closing));
      strikeCar(car, closing * LAMP_FALL.impactDamage, -push.nx, -push.nz);
      const lost = closing * (1 - LAMP_FALL.retainedSpeed);
      car.vx += push.nx * lost;
      car.vz += push.nz * lost;
      continue;
    }
    car.wallNx = -push.nx;
    car.wallNz = -push.nz;
    bounce(car, push);
  }
}

function strikeStorefront(car: CarState, world: World, x0: number, z0: number, yaw0: number, y0: number, y: number): Storefront | null {
  const body = VEHICLES.coupe;
  for (const storefront of world.storefronts.values()) {
    if (storefront.impact) continue;
    const { x, z, nx, nz, width } = storefront;
    const inwardSpeed = -(car.vx * nx + car.vz * nz);
    if (inwardSpeed < STOREFRONT.breakSpeed) continue;
    const before = (x0 - x) * nx + (z0 - z) * nz - hullReach({ ...body, yaw: yaw0 }, nx, nz);
    const after = (car.x - x) * nx + (car.z - z) * nz - hullReach({ ...body, yaw: car.yaw }, nx, nz);
    if (before < 0 || after >= 0) continue;
    const t = before / (before - after);
    const u = (x0 - x + (car.x - x0) * t) * nz - (z0 - z + (car.z - z0) * t) * nx;
    const lateralReach = hullReach({ ...body, yaw: yaw0 + wrapAngle(car.yaw - yaw0) * t }, nz, -nx);
    const bottom = y0 + (y - y0) * t;
    if (Math.abs(u) + lateralReach > width / 2 || bottom + body.height >= STOREFRONT.height) continue;
    storefront.impact = { u, inwardSpeed, lateralSpeed: car.vx * nz - car.vz * nx };
    const resistance = inwardSpeed * (1 - STOREFRONT.normalSpeedRetained);
    car.vx += nx * resistance;
    car.vz += nz * resistance;
    return storefront;
  }
  return null;
}

function fly(car: CarState, input: CarInput, dt: number): void {
  car.yawRate *= Math.exp(-DRIVE.airYawDamping * dt);
  car.yawRate += input.steer * DRIVE.airSteerYawRate * dt;
  car.yaw = wrapAngle(car.yaw + car.yawRate * dt);
  const keep = Math.exp(-DRIVE.airDrag * dt);
  car.vx *= keep;
  car.vz *= keep;
  car.longAccel = damp(car.longAccel, 0, DRIVE.airAccelRate, dt);
  car.x += car.vx * dt;
  car.z += car.vz * dt;
}

export function stepFreeCar(car: CarState, air: Air, input: CarInput, world: World, dt: number, tune: CarTune = CAR_TUNES.street, wetness = 0): Storefront | null {
  const x0 = car.x, z0 = car.z, yaw0 = car.yaw, y0 = air.y;
  const groundBefore = groundHeight(world, x0, z0);
  car.impact = 0;
  car.wallContact = false;
  car.wallNx = 0;
  car.wallNz = 0;
  air.surface = surfaceAt(world, car.x, car.z);
  const offRoad = air.surface !== 'road';
  let drive: CarDrive = COASTING;
  air.landed = 0;
  if (air.airborne) {
    fly(car, input, dt);
    air.airSeconds += dt;
  } else {
    drive = driveCar(car, input, offRoad, dt, {
      tune, handling: CITY_HANDLING, vehicleGrip: cityGrip(air.surface, wetness, tune.roadTyres),
      roughDrag: air.surface === 'sand' ? DRIVE.sandDrag : DRIVE.grassDrag,
    });
    if (air.surface === 'water') {
      const keep = Math.exp(-DRIVE.waterDrag * dt);
      car.vx *= keep;
      car.vz *= keep;
    }
  }
  const ground = groundHeight(world, car.x, car.z);
  if (!air.airborne && ground - groundBefore > DRIVE.stepUp) {
    car.x = x0;
    car.z = z0;
    const nx = car.vx, nz = car.vz, n = Math.hypot(nx, nz) || 1;
    bounce(car, { x: 0, z: 0, nx: -nx / n, nz: -nz / n, depth: 0 });
  } else if (air.airborne) {
    air.vy -= DRIVE.gravity * dt;
    air.y += air.vy * dt;
    if (air.y <= ground) {
      air.landed = Math.max(0, -air.vy);
      if (air.landed > DRIVE.hardLanding) strikeCar(car, air.landed * 0.5, 0, 0);
      air.y = ground;
      air.vy = 0;
      air.airborne = false;
    }
  } else if (ground < air.y - DRIVE.takeOffDrop && air.vy > 0.5) {
    air.airborne = true;
    air.airSeconds = dt;
    air.y += air.vy * dt;
  } else {
    const steppedOntoDeck = ground > groundBefore && ground === cafeDeckAt(world, car.x, car.z)?.maxY;
    air.vy = steppedOntoDeck ? 0 : (ground - air.y) / dt;
    air.y = ground;
  }
  const climb = car.speed > 1 ? air.vy / Math.max(car.speed, 1) : 0;
  const targetPitch = clamp(-climb * DRIVE.pitchPerClimb, -DRIVE.maxPitch, DRIVE.maxPitch);
  air.pitch = damp(air.pitch, targetPitch, DRIVE.pitchDampRate, dt);
  const shattered = strikeStorefront(car, world, x0, z0, yaw0, y0, air.y);
  collideCar(car, world, air.y);
  air.waterSeconds = air.surface === 'water' && !air.airborne ? air.waterSeconds + dt : 0;
  const hint = Math.abs(car.lateral) < DRIVE.loopReach ? car.trackIndex : null;
  followTrack(car, world.loopTrack, hint);
  if (air.airborne) car.drifting = false;
  finishCarStep(car, input, offRoad, drive, dt, !air.airborne && air.surface !== 'water');
  if (air.airborne || air.surface === 'sand' || air.surface === 'grass') car.onRoad = false;
  return shattered;
}
