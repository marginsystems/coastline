import { reliefSlope } from './relief.ts';
import { CAR, COASTING, driveCar, finishCarStep, followTrack, strikeCar, type CarDrive, type CarHandling, type CarInput, type CarState, type VehicleGrip } from '../car.ts';
import { M } from '../dmath.ts';
import { clamp, damp, lerp, wrapAngle } from '../math.ts';
import { CAR_TUNES, type CarTune } from '../tuning.ts';
import { STOREFRONT, type Storefront } from './storefront.ts';
import { breakOnImpact } from './breakables.ts';
import { dragUnderCar, ROLL_OVER } from './roll-over.ts';
import { hullReach, VEHICLES, type VehicleKind } from './vehicle-contact.ts';
import { cafeDeckAt, groundHeight, pushOutOfBlocks, surfaceAt, type Push, type Surface, type World } from './world.ts';
import { createWheelRide, resetWheelRide, rideCurbs, type WheelRide } from './wheel-ground.ts';

export interface Air extends WheelRide {
  y: number;
  vy: number;
  airborne: boolean;
  airSeconds: number;
  landed: number;
  surface: Surface;
  waterSeconds: number;
  pitch: number;
  rapierOffsets?: [number, number, number, number];
}

export const DRIVE = {
  gradePull: 9.8,
  gradeFromSpeed: 1.5,
  gravity: 22,
  earthGravity: 9.81,
  airDensity: 1.225,
  wetGrip: 0.81,
  slideCorneringScale: 2.4,
  garageTyreGain: [1.06, 1.12],
  surfaceGrip: { road: 1, grass: 0.69, sand: 0.66, water: 0.39 },
  suvOffRoadGrip: { grass: 0.94, sand: 0.92 },
  rollingSurface: { road: 1, grass: 2.4, sand: 3.2, water: 4 },
  suvOffRoadRollingScale: 0.52,
  suvOffRoadDragScale: 0.45,
  duckWaterGrip: 0.90,
  duckWaterRollingScale: 0.95,
  duckWaterHeight: -0.18,
  duckBobAmp: 0.045,
  duckBobFreq: 2.6,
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

export function cityGrip(surface: Surface, wetness: number, garageTyres = false, kind: VehicleKind = 'coupe'): VehicleGrip {
  const { friction, rolling, wheelbase, steerAngle, dragArea, mass, topSpeed, boostTopSpeed } = VEHICLES[kind];
  const suvOffRoad = kind === 'suv' && (surface === 'sand' || surface === 'grass');
  const duckWater = kind === 'duck' && surface === 'water';
  const surfaceGrip = suvOffRoad ? DRIVE.suvOffRoadGrip[surface] : duckWater ? DRIVE.duckWaterGrip : DRIVE.surfaceGrip[surface];
  const rollingScale = suvOffRoad
    ? DRIVE.rollingSurface[surface] * DRIVE.suvOffRoadRollingScale
    : duckWater
      ? DRIVE.duckWaterRollingScale
      : DRIVE.rollingSurface[surface];
  return {
    slideCorneringScale: DRIVE.slideCorneringScale,
    tyreAcceleration: friction * DRIVE.earthGravity * surfaceGrip * lerp(1, DRIVE.wetGrip, clamp(wetness, 0, 1))
      * (garageTyres && surface === 'road' ? lerp(...DRIVE.garageTyreGain, clamp(wetness, 0, 1)) : 1),
    rollingAcceleration: rolling * DRIVE.earthGravity * rollingScale,
    dragFactor: DRIVE.airDensity * dragArea / (2 * mass),
    wheelbase, steerAngle, topSpeed, boostTopSpeed,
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

export const VEHICLE_HANDLING: Record<VehicleKind, CarHandling> = {
  coupe: CITY_HANDLING,
  vantage: {
    handbrakeDecel: 16.5,
    handbrakeGrip: 1.7,
    powerSlideGrip: 3.7,
    slideSpeedKeep: 0.90,
    driftYawRate: 2.65,
    driftLateralLimit: 64,
    carveYawRate: 0.22,
    handbrakeYawRate: 3.5,
    handbrakeYawLimit: 85,
    steerInRate: 17.5,
    steerHighSpeedRate: 13.5,
    steerOutRate: 18,
    yawResponse: 20.5,
    driftYawResponse: 10.6,
    handbrakeYawResponse: 12.0,
    maxYawRate: 3.2,
    driftEnterSlip: 0.28,
    gripLossRate: 13.5,
    gripRecoveryRate: 2.1,
    slideCatchRate: 6.4,
    selfAlign: 0.36,
    driftThrust: 0.62,
    loadShiftYawGain: 0.9,
    kickThrottle: 0.86,
    kickSteer: 0.86,
    kickSeconds: 0.95,
  },
  gt4rs: {
    handbrakeDecel: 18.5,
    handbrakeGrip: 1.45,
    powerSlideGrip: 3.1,
    slideSpeedKeep: 0.91,
    driftYawRate: 2.8,
    driftLateralLimit: 68,
    carveYawRate: 0.24,
    handbrakeYawRate: 3.65,
    handbrakeYawLimit: 90,
    steerInRate: 19.5,
    steerHighSpeedRate: 15.0,
    steerOutRate: 19,
    yawResponse: 22.5,
    driftYawResponse: 11.8,
    handbrakeYawResponse: 12.8,
    maxYawRate: 3.35,
    driftEnterSlip: 0.32,
    gripLossRate: 15.5,
    gripRecoveryRate: 1.85,
    slideCatchRate: 5.5,
    selfAlign: 0.32,
    driftThrust: 0.64,
    loadShiftYawGain: 0.95,
    kickThrottle: 0.88,
    kickSteer: 0.88,
    kickSeconds: 1.05,
  },
  gts911: {
    handbrakeDecel: 17,
    handbrakeGrip: 1.65,
    powerSlideGrip: 3.55,
    slideSpeedKeep: 0.90,
    driftYawRate: 2.68,
    driftLateralLimit: 65,
    carveYawRate: 0.23,
    handbrakeYawRate: 3.55,
    handbrakeYawLimit: 86,
    steerInRate: 18.5,
    steerHighSpeedRate: 14.2,
    steerOutRate: 18.2,
    yawResponse: 21.5,
    driftYawResponse: 10.8,
    handbrakeYawResponse: 12.2,
    maxYawRate: 3.22,
    driftEnterSlip: 0.27,
    gripLossRate: 13.0,
    gripRecoveryRate: 2.25,
    slideCatchRate: 6.8,
    selfAlign: 0.40,
    driftThrust: 0.64,
    loadShiftYawGain: 1.02,
    kickThrottle: 0.84,
    kickSteer: 0.84,
    kickSeconds: 0.85,
  },
  gt: {
    handbrakeDecel: 15,
    handbrakeGrip: 2.0,
    powerSlideGrip: 4.5,
    slideSpeedKeep: 0.90,
    driftYawRate: 2.55,
    driftLateralLimit: 62,
    carveYawRate: 0.24,
    handbrakeYawRate: 3.45,
    handbrakeYawLimit: 82,
    steerInRate: 19,
    steerHighSpeedRate: 14.5,
    steerOutRate: 17.5,
    yawResponse: 22,
    driftYawResponse: 9.4,
    handbrakeYawResponse: 11.5,
    maxYawRate: 3.15,
    driftEnterSlip: 0.24,
    gripLossRate: 11.5,
    gripRecoveryRate: 2.6,
    slideCatchRate: 8.5,
    selfAlign: 0.48,
    driftThrust: 0.64,
    loadShiftYawGain: 1.1,
    kickThrottle: 0.80,
    kickSteer: 0.80,
    kickSeconds: 0.65,
  },
  suv: {
    handbrakeDecel: 13.5,
    handbrakeGrip: 3.4,
    powerSlideGrip: 6.8,
    slideSpeedKeep: 0.80,
    driftYawRate: 1.55,
    driftLateralLimit: 40,
    carveYawRate: 0.08,
    handbrakeYawRate: 2.05,
    handbrakeYawLimit: 50,
    steerInRate: 8.0,
    steerHighSpeedRate: 6.2,
    steerOutRate: 10.5,
    yawResponse: 9.5,
    driftYawResponse: 5.0,
    handbrakeYawResponse: 6.2,
    maxYawRate: 2.15,
    driftEnterSlip: 0.36,
    gripLossRate: 8.0,
    gripRecoveryRate: 2.8,
    slideCatchRate: 7.5,
    selfAlign: 0.72,
    driftThrust: 0.44,
    loadShiftYawGain: 0.35,
    loadShiftGripLoss: 0.55,
    kickSeconds: 2.6,
  },
  supercar: {
    handbrakeDecel: 18,
    handbrakeGrip: 1.35,
    powerSlideGrip: 2.9,
    slideSpeedKeep: 0.88,
    driftYawRate: 2.75,
    driftLateralLimit: 66,
    carveYawRate: 0.20,
    handbrakeYawRate: 3.6,
    handbrakeYawLimit: 88,
    steerInRate: 15,
    steerHighSpeedRate: 12,
    steerOutRate: 18,
    yawResponse: 18.5,
    driftYawResponse: 12,
    handbrakeYawResponse: 12.5,
    maxYawRate: 3.25,
    driftEnterSlip: 0.36,
    gripLossRate: 18,
    gripRecoveryRate: 1.25,
    slideCatchRate: 3.8,
    selfAlign: 0.22,
    driftThrust: 0.56,
    loadShiftYawGain: 0.72,
    kickThrottle: 0.92,
    kickSteer: 0.92,
    kickSeconds: 1.45,
  },
  sedan: {
    handbrakeDecel: 14,
    handbrakeGrip: 3.3,
    powerSlideGrip: 6.9,
    slideSpeedKeep: 0.81,
    driftYawRate: 1.65,
    driftLateralLimit: 42,
    carveYawRate: 0.09,
    handbrakeYawRate: 2.25,
    handbrakeYawLimit: 56,
    steerInRate: 9.2,
    steerHighSpeedRate: 7.4,
    steerOutRate: 11.5,
    yawResponse: 10.8,
    driftYawResponse: 5.8,
    handbrakeYawResponse: 7.0,
    maxYawRate: 2.3,
    driftEnterSlip: 0.38,
    gripLossRate: 8.5,
    gripRecoveryRate: 3.0,
    slideCatchRate: 8.5,
    selfAlign: 0.78,
    driftThrust: 0.42,
    loadShiftYawGain: 0.32,
    loadShiftGripLoss: 0.45,
    kickSeconds: 2.8,
  },
  cruiser: {
    handbrakeDecel: 19,
    handbrakeGrip: 2.5,
    powerSlideGrip: 5.9,
    slideSpeedKeep: 0.84,
    driftYawRate: 2.0,
    driftLateralLimit: 50,
    carveYawRate: 0.14,
    handbrakeYawRate: 2.85,
    handbrakeYawLimit: 68,
    steerInRate: 11.2,
    steerHighSpeedRate: 9.0,
    steerOutRate: 14,
    yawResponse: 13.5,
    driftYawResponse: 7.0,
    handbrakeYawResponse: 9.2,
    maxYawRate: 2.65,
    driftEnterSlip: 0.33,
    gripLossRate: 10,
    gripRecoveryRate: 2.7,
    slideCatchRate: 8.0,
    selfAlign: 0.65,
    driftThrust: 0.48,
    loadShiftYawGain: 0.78,
    kickSeconds: 1.9,
  },
  ambulance: {
    handbrakeDecel: 10.5,
    handbrakeGrip: 3.9,
    powerSlideGrip: 7.4,
    slideSpeedKeep: 0.74,
    driftYawRate: 1.25,
    driftLateralLimit: 32,
    carveYawRate: 0.05,
    handbrakeYawRate: 1.65,
    handbrakeYawLimit: 40,
    steerInRate: 6.8,
    steerHighSpeedRate: 5.2,
    steerOutRate: 9.0,
    yawResponse: 7.8,
    driftYawResponse: 4.2,
    handbrakeYawResponse: 5.0,
    maxYawRate: 1.75,
    driftEnterSlip: 0.40,
    gripLossRate: 7.5,
    gripRecoveryRate: 2.6,
    slideCatchRate: 7.0,
    selfAlign: 0.70,
    driftThrust: 0.34,
    loadShiftYawGain: 0.25,
    loadShiftGripLoss: 0.50,
    kickSeconds: 3.4,
  },
  jet: {
    handbrakeDecel: 20,
    handbrakeGrip: 3.2,
    powerSlideGrip: 6.5,
    slideSpeedKeep: 0.88,
    driftYawRate: 1.7,
    driftLateralLimit: 48,
    carveYawRate: 0.12,
    handbrakeYawRate: 2.2,
    handbrakeYawLimit: 58,
    steerInRate: 10.5,
    steerHighSpeedRate: 8.5,
    steerOutRate: 14,
    yawResponse: 12,
    maxYawRate: 2.2,
  },
  cart: {
    handbrakeDecel: 14,
    handbrakeGrip: 1.65,
    powerSlideGrip: 4.0,
    slideSpeedKeep: 0.89,
    driftYawRate: 3.25,
    driftLateralLimit: 72,
    carveYawRate: 0.34,
    handbrakeYawRate: 4.35,
    handbrakeYawLimit: 96,
    steerInRate: 24,
    steerHighSpeedRate: 18,
    steerOutRate: 20,
    yawResponse: 25,
    driftYawResponse: 12.5,
    handbrakeYawResponse: 14,
    maxYawRate: 4.2,
    driftEnterSlip: 0.19,
    gripLossRate: 13.5,
    gripRecoveryRate: 3.6,
    slideCatchRate: 9.5,
    selfAlign: 0.42,
    driftThrust: 0.72,
    loadShiftYawGain: 1.25,
    kickThrottle: 0.72,
    kickSteer: 0.72,
    kickSeconds: 0.48,
  },
  banana: {
    handbrakeDecel: 13,
    handbrakeGrip: 1.45,
    powerSlideGrip: 3.1,
    slideSpeedKeep: 0.93,
    driftYawRate: 2.95,
    driftLateralLimit: 70,
    carveYawRate: 0.28,
    handbrakeYawRate: 3.9,
    handbrakeYawLimit: 92,
    steerInRate: 17.5,
    steerHighSpeedRate: 14,
    steerOutRate: 15.5,
    yawResponse: 18,
    driftYawResponse: 10.5,
    handbrakeYawResponse: 12.5,
    maxYawRate: 3.55,
    driftEnterSlip: 0.18,
    gripLossRate: 14,
    gripRecoveryRate: 2.4,
    slideCatchRate: 8.2,
    selfAlign: 0.46,
    driftThrust: 0.74,
    loadShiftYawGain: 1.05,
    kickThrottle: 0.74,
    kickSteer: 0.74,
    kickSeconds: 0.55,
  },
  duck: {
    handbrakeDecel: 13,
    handbrakeGrip: 2.8,
    powerSlideGrip: 5.4,
    slideSpeedKeep: 0.85,
    driftYawRate: 2.15,
    driftLateralLimit: 50,
    carveYawRate: 0.16,
    handbrakeYawRate: 2.8,
    handbrakeYawLimit: 66,
    steerInRate: 11.5,
    steerHighSpeedRate: 9.0,
    steerOutRate: 12.5,
    yawResponse: 12.5,
    driftYawResponse: 7.4,
    handbrakeYawResponse: 8.6,
    maxYawRate: 2.7,
    driftEnterSlip: 0.28,
    gripLossRate: 9.5,
    gripRecoveryRate: 3.2,
    slideCatchRate: 8.5,
    selfAlign: 0.68,
    driftThrust: 0.58,
    loadShiftYawGain: 0.55,
    kickSeconds: 1.6,
  },
  ufo: {
    handbrakeDecel: 22,
    handbrakeGrip: 3.4,
    powerSlideGrip: 6.4,
    slideSpeedKeep: 0.92,
    driftYawRate: 2.2,
    driftLateralLimit: 58,
    carveYawRate: 0.18,
    handbrakeYawRate: 2.6,
    handbrakeYawLimit: 68,
    steerInRate: 14,
    steerHighSpeedRate: 11,
    steerOutRate: 16,
    yawResponse: 15,
    maxYawRate: 2.6,
  },
  couch: {
    handbrakeDecel: 16,
    handbrakeGrip: 1.75,
    powerSlideGrip: 4.1,
    slideSpeedKeep: 0.90,
    driftYawRate: 2.65,
    driftLateralLimit: 58,
    carveYawRate: 0.24,
    handbrakeYawRate: 3.4,
    handbrakeYawLimit: 80,
    steerInRate: 14.5,
    steerHighSpeedRate: 11.5,
    steerOutRate: 13.5,
    yawResponse: 15.5,
    driftYawResponse: 9.2,
    handbrakeYawResponse: 10.8,
    maxYawRate: 3.15,
    driftEnterSlip: 0.21,
    gripLossRate: 12.0,
    gripRecoveryRate: 2.8,
    slideCatchRate: 8.8,
    selfAlign: 0.56,
    driftThrust: 0.68,
    loadShiftYawGain: 0.85,
    kickThrottle: 0.78,
    kickSteer: 0.76,
    kickSeconds: 0.75,
  },
};

export function handlingFor(kind: VehicleKind): CarHandling {
  return VEHICLE_HANDLING[kind];
}

export function createAir(): Air {
  return { y: 0, vy: 0, airborne: false, airSeconds: 0, landed: 0, surface: 'road', waterSeconds: 0, pitch: 0, ...createWheelRide() };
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
  air.rapierOffsets = undefined;
  resetWheelRide(air);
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
  const body = { ...VEHICLES[car.structure?.kind ?? 'coupe'], yaw: car.yaw, clearance: ROLL_OVER.clearance };
  const reach = Math.hypot(body.halfWidth, body.halfLength);
  for (let pass = 0; pass < DRIVE.contactPasses; pass++) {
    const push = pushOutOfBlocks(world, car.x, car.z, reach, bottom, body.height, body);
    if (!push) break;
    if (breakOnImpact(world, car, push)) continue;
    car.wallNx = -push.nx;
    car.wallNz = -push.nz;
    bounce(car, push);
  }
  if (world.looseMotions.size > 0) dragUnderCar(world, car, bottom);
}

function strikeStorefront(car: CarState, world: World, x0: number, z0: number, yaw0: number, y0: number, y: number): Storefront | null {
  const body = VEHICLES[car.structure?.kind ?? 'coupe'];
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
  air.rapierOffsets = undefined;
  air.y -= air.curb;
  const x0 = car.x, z0 = car.z, yaw0 = car.yaw, y0 = air.y;
  const groundBefore = groundHeight(world, x0, z0);
  car.impact = 0;
  car.wallContact = false;
  car.wallNx = 0;
  car.wallNz = 0;
  air.surface = surfaceAt(world, car.x, car.z);
  const kind: VehicleKind = car.structure?.kind ?? 'coupe';
  const duckFloat = kind === 'duck' && air.surface === 'water';
  const offRoad = air.surface !== 'road' && !duckFloat;
  let drive: CarDrive = COASTING;
  air.landed = 0;
  if (air.airborne) {
    fly(car, input, dt);
    air.airSeconds += dt;
  } else {
    const baseRoughDrag = air.surface === 'sand' ? DRIVE.sandDrag : DRIVE.grassDrag;
    const roughDrag = kind === 'suv' && (air.surface === 'sand' || air.surface === 'grass')
      ? baseRoughDrag * DRIVE.suvOffRoadDragScale
      : baseRoughDrag;
    drive = driveCar(car, input, offRoad, dt, {
      tune, handling: handlingFor(kind), vehicleGrip: cityGrip(air.surface, wetness, tune.roadTyres, kind),
      roughDrag,
    });
    if (car.speed > DRIVE.gradeFromSpeed && !duckFloat) {
      const slope = reliefSlope(car.x, car.z);
      car.vx -= slope.x * DRIVE.gradePull * dt;
      car.vz -= slope.z * DRIVE.gradePull * dt;
    }
    if (air.surface === 'water' && !duckFloat) {
      const keep = Math.exp(-DRIVE.waterDrag * dt);
      car.vx *= keep;
      car.vz *= keep;
    }
  }
  const rawGround = car.x === x0 && car.z === z0 ? groundBefore : groundHeight(world, car.x, car.z);
  const ground = duckFloat ? Math.max(rawGround, DRIVE.duckWaterHeight) : rawGround;
  if (!air.airborne && !duckFloat && ground - groundBefore > DRIVE.stepUp) {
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
  const thump = rideCurbs(car, air, world, !air.airborne, dt);
  air.landed = Math.max(air.landed, thump);
  air.y += air.curb;
  const climb = car.speed > 1 ? air.vy / Math.max(car.speed, 1) : 0;
  const waveBob = duckFloat && !air.airborne ? M.sin(air.waterSeconds * DRIVE.duckBobFreq + car.distance * 0.14) * DRIVE.duckBobAmp : 0;
  const targetPitch = clamp(-climb * DRIVE.pitchPerClimb + air.curbPitch + waveBob, -DRIVE.maxPitch, DRIVE.maxPitch);
  air.pitch = damp(air.pitch, targetPitch, DRIVE.pitchDampRate, dt);
  if (duckFloat && !air.airborne) {
    air.roll = damp(air.roll, M.cos(air.waterSeconds * DRIVE.duckBobFreq * 0.8 + car.distance * 0.1) * DRIVE.duckBobAmp * 1.4, DRIVE.pitchDampRate, dt);
  }
  const shattered = strikeStorefront(car, world, x0, z0, yaw0, y0, air.y);
  collideCar(car, world, air.y);
  air.waterSeconds = air.surface === 'water' && !air.airborne ? air.waterSeconds + dt : 0;
  const hint = Math.abs(car.lateral) < DRIVE.loopReach ? car.trackIndex : null;
  followTrack(car, world.loopTrack, hint);
  if (air.airborne) car.drifting = false;
  finishCarStep(car, input, offRoad, drive, dt, !air.airborne && (air.surface !== 'water' || duckFloat), tune);
  if (air.airborne || air.surface === 'sand' || air.surface === 'grass') car.onRoad = false;
  return shattered;
}
