import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CAR, createCar, driveCar, finishCarStep, IDLE_INPUT, type CarInput, type CarState } from '../car.ts';
import { createChassis } from '../chassis.ts';
import { DT, TICK_HZ } from '../clock.ts';
import { wrapAngle } from '../math.ts';
import { CAR_TUNES } from '../tuning.ts';
import { vehicleStockTune } from '../vehicle-catalog.ts';
import { CITY_HANDLING, cityGrip, createAir, DRIVE, handlingFor, placeCar, stepFreeCar, VEHICLE_HANDLING } from './drive.ts';
import { MALIBU } from './malibu.ts';
import { roadSample } from './roads.ts';
import { VEHICLES, type VehicleKind } from './vehicle-contact.ts';
import { buildWorld, type Surface } from './world.ts';

const BENCH = {
  kmhToMps: 1 / 3.6,
  mpsToKmh: 3.6,
  radToDeg: 180 / Math.PI,
  targetSpeedKmh: 100,
  accelMaxSeconds: 25,
  brakeMaxSeconds: 15,
  stopSpeedMps: 0.05,
  cruiseSpeedMps: 20,
  steadySeconds: 4,
  turnInSeconds: 0.25,
  handbrakeHoldSeconds: 0.75,
  handbrakeWindowSeconds: 1,
  kickSpeedMps: 22,
  kickWindowSeconds: 1,
  recoveryEntrySpeedMps: 26,
  recoverySlideSeconds: 0.6,
  recoveryMaxSeconds: 4,
  sandSeconds: 8,
  curbSpeedMps: 14,
  curbAngleRad: 0.5,
  curbAlongMetres: 426,
} as const;

const ALL_KINDS: readonly VehicleKind[] = ['coupe', 'gt', 'suv', 'supercar', 'sedan', 'cruiser', 'ambulance'];

interface VehicleBenchmark {
  readonly kind: VehicleKind;
  readonly zeroToHundredSec: number;
  readonly hundredToZeroMetres: number;
  readonly topSpeedKmh: number;
  readonly steadyRadiusMetres: number;
  readonly handbrakeRotationDeg: number;
  readonly trailTurnInYawRate: number;
  readonly throttleKickDrifted: boolean;
  readonly throttleKickMaxSlipDeg: number;
  readonly recoverySec: number;
  readonly sandSpeedKmh: number;
  readonly curbPeakStrike: number;
}

const world = buildWorld(MALIBU);

function freshCar(kind: VehicleKind): CarState {
  const car = createCar(world.loopTrack);
  car.structure = createChassis(kind);
  car.x = 0;
  car.z = 0;
  car.yaw = 0;
  car.vx = 0;
  car.vz = 0;
  car.speed = 0;
  car.forwardSpeed = 0;
  return car;
}

function stepKind(car: CarState, kind: VehicleKind, input: CarInput, surface: Surface = 'road'): void {
  const tune = vehicleStockTune(kind);
  const grip = cityGrip(surface, 0, false, kind);
  const handling = handlingFor(kind);
  const roughDrag = surface === 'sand' || surface === 'grass'
    ? (surface === 'sand' ? DRIVE.sandDrag : DRIVE.grassDrag) * (kind === 'suv' ? DRIVE.suvOffRoadDragScale : 1)
    : undefined;
  const drive = driveCar(car, input, surface !== 'road', DT, { tune, handling, vehicleGrip: grip, roughDrag });
  finishCarStep(car, input, surface !== 'road', drive, DT, true, tune);
}

test('sideways impacts settle to rest on every road vehicle with less grip on loose ground', () => {
  const skid = (kind: VehicleKind, surface: Surface): number => {
    const car = freshCar(kind);
    car.speed = car.vx = 1.9;
    for (let i = 0; i < TICK_HZ; i++) {
      const before = car.vx;
      stepKind(car, kind, IDLE_INPUT, surface);
      assert.ok(car.vx >= 0 && car.vx <= before);
    }
    assert.equal(car.speed, 0, kind + ' on ' + surface);
    return car.x;
  };
  for (const kind of Object.keys(VEHICLES) as VehicleKind[]) {
    if (kind === 'jet' || kind === 'ufo') continue;
    const road = skid(kind, 'road');
    assert.ok(road > 0 && road < skid(kind, 'sand'), kind);
    assert.ok(road < skid(kind, 'grass'), kind);
  }
});

function measureVehicle(kind: VehicleKind): VehicleBenchmark {
  const targetMps = BENCH.targetSpeedKmh * BENCH.kmhToMps;

  let car = freshCar(kind);
  let zeroToHundredSec = 0;
  for (let i = 1; i <= TICK_HZ * BENCH.accelMaxSeconds; i++) {
    stepKind(car, kind, { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false });
    if (zeroToHundredSec === 0 && car.speed >= targetMps) zeroToHundredSec = i * DT;
  }
  const topSpeedKmh = car.speed * BENCH.mpsToKmh;

  car = freshCar(kind);
  car.vz = targetMps;
  car.speed = targetMps;
  car.forwardSpeed = targetMps;
  let hundredToZeroMetres = 0;
  for (let i = 0; i < TICK_HZ * BENCH.brakeMaxSeconds; i++) {
    const z0 = car.z;
    stepKind(car, kind, { throttle: 0, brake: 1, steer: 0, handbrake: false, boost: false });
    hundredToZeroMetres += Math.hypot(car.x, car.z - z0);
    if (car.speed < BENCH.stopSpeedMps) break;
  }

  car = freshCar(kind);
  car.vz = BENCH.cruiseSpeedMps;
  car.speed = BENCH.cruiseSpeedMps;
  car.forwardSpeed = BENCH.cruiseSpeedMps;
  for (let i = 0; i < TICK_HZ * BENCH.steadySeconds; i++) {
    const err = BENCH.cruiseSpeedMps - car.speed;
    const throttle = Math.max(0, Math.min(0.6, 0.15 + err * 0.4));
    const brake = err < -0.2 ? Math.min(1, (-err - 0.2) * 0.4) : 0;
    stepKind(car, kind, { throttle, brake, steer: 1, handbrake: false, boost: false });
  }
  const steadyRadiusMetres = car.speed / Math.max(1e-4, Math.abs(car.yawRate));

  car = freshCar(kind);
  car.vz = BENCH.cruiseSpeedMps;
  car.speed = BENCH.cruiseSpeedMps;
  car.forwardSpeed = BENCH.cruiseSpeedMps;
  let trailTurnInYawRate = 0;
  for (let i = 0; i < Math.round(TICK_HZ * BENCH.turnInSeconds); i++) {
    stepKind(car, kind, { throttle: 0, brake: 0.35, steer: 1, handbrake: false, boost: false });
    trailTurnInYawRate = Math.abs(car.yawRate);
  }

  car = freshCar(kind);
  car.vz = BENCH.cruiseSpeedMps;
  car.speed = BENCH.cruiseSpeedMps;
  car.forwardSpeed = BENCH.cruiseSpeedMps;
  let handbrakeYawRad = 0;
  const holdTicks = Math.round(TICK_HZ * BENCH.handbrakeHoldSeconds);
  for (let i = 0; i < Math.round(TICK_HZ * BENCH.handbrakeWindowSeconds); i++) {
    const prevYaw = car.yaw;
    stepKind(car, kind, { throttle: 0.5, brake: 0, steer: 1, handbrake: i < holdTicks, boost: false });
    handbrakeYawRad += Math.abs(wrapAngle(car.yaw - prevYaw));
  }
  const handbrakeRotationDeg = handbrakeYawRad * BENCH.radToDeg;

  car = freshCar(kind);
  car.vz = BENCH.kickSpeedMps;
  car.speed = BENCH.kickSpeedMps;
  car.forwardSpeed = BENCH.kickSpeedMps;
  let throttleKickDrifted = false;
  let maxSlipRad = 0;
  for (let i = 0; i < Math.round(TICK_HZ * BENCH.kickWindowSeconds); i++) {
    stepKind(car, kind, { throttle: 1, brake: 0, steer: 1, handbrake: false, boost: false });
    if (car.drifting) throttleKickDrifted = true;
    maxSlipRad = Math.max(maxSlipRad, Math.abs(car.slip));
  }
  const throttleKickMaxSlipDeg = maxSlipRad * BENCH.radToDeg;

  car = freshCar(kind);
  car.vz = BENCH.recoveryEntrySpeedMps;
  car.speed = BENCH.recoveryEntrySpeedMps;
  car.forwardSpeed = BENCH.recoveryEntrySpeedMps;
  for (let i = 0; i < Math.round(TICK_HZ * BENCH.recoverySlideSeconds); i++) {
    stepKind(car, kind, { throttle: 1, brake: 0, steer: 1, handbrake: true, boost: false });
  }
  let recoverySec = BENCH.recoveryMaxSeconds;
  for (let i = 1; i <= TICK_HZ * BENCH.recoveryMaxSeconds; i++) {
    stepKind(car, kind, { throttle: 0.3, brake: 0, steer: 0, handbrake: false, boost: false });
    if (!car.drifting && Math.abs(car.slip) < CAR.driftExitSlip) {
      recoverySec = i * DT;
      break;
    }
  }

  car = freshCar(kind);
  for (let i = 0; i < TICK_HZ * BENCH.sandSeconds; i++) {
    stepKind(car, kind, { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false }, 'sand');
  }
  const sandSpeedKmh = car.speed * BENCH.mpsToKmh;

  const road = world.roads.find((candidate) => candidate.id === 'street-120');
  assert.ok(road);
  const sample = roadSample(road, Math.round(BENCH.curbAlongMetres / road.spacing));
  const roadYaw = Math.atan2(sample.tx, sample.tz);
  const towardRight = Math.sign(Math.sin(roadYaw) * sample.nz - Math.cos(roadYaw) * sample.nx) || 1;
  const curbCar = createCar(world.loopTrack);
  curbCar.structure = createChassis(kind);
  const air = createAir();
  placeCar(
    curbCar,
    air,
    sample.x + sample.nx * (road.halfWidth - 3),
    sample.z + sample.nz * (road.halfWidth - 3),
    roadYaw - towardRight * BENCH.curbAngleRad,
  );
  curbCar.vx = Math.sin(curbCar.yaw) * BENCH.curbSpeedMps;
  curbCar.vz = Math.cos(curbCar.yaw) * BENCH.curbSpeedMps;
  curbCar.speed = BENCH.curbSpeedMps;
  curbCar.forwardSpeed = BENCH.curbSpeedMps;
  let curbPeakStrike = 0;
  for (let i = 0; i < TICK_HZ; i++) {
    stepFreeCar(curbCar, air, { throttle: 0.3, brake: 0, steer: 0, handbrake: false, boost: false }, world, DT, vehicleStockTune(kind));
    curbPeakStrike = Math.max(curbPeakStrike, air.curbStrike);
  }

  return {
    kind,
    zeroToHundredSec,
    hundredToZeroMetres,
    topSpeedKmh,
    steadyRadiusMetres,
    handbrakeRotationDeg,
    trailTurnInYawRate,
    throttleKickDrifted,
    throttleKickMaxSlipDeg,
    recoverySec,
    sandSpeedKmh,
    curbPeakStrike,
  };
}

test('every VehicleKind owns a distinct drive spec and handling profile while coupe stays exact reference', () => {
  assert.equal(handlingFor('coupe'), CITY_HANDLING);
  assert.equal(VEHICLE_HANDLING.coupe, CITY_HANDLING);
  assert.equal(VEHICLES.coupe.topSpeed, CAR.topSpeed);
  assert.equal(VEHICLES.coupe.boostTopSpeed, CAR.boostTopSpeed);
  assert.equal(VEHICLES.coupe.curbScale, 1);
  assert.equal(vehicleStockTune('coupe'), CAR_TUNES.street);

  const gripFingerprints = new Set<string>();
  const handlingFingerprints = new Set<string>();
  for (const kind of ALL_KINDS) {
    const grip = cityGrip('road', 0, false, kind);
    assert.equal(grip.topSpeed, VEHICLES[kind].topSpeed);
    assert.equal(grip.boostTopSpeed, VEHICLES[kind].boostTopSpeed);
    assert.equal(grip.wheelbase, VEHICLES[kind].wheelbase);
    assert.equal(grip.steerAngle, VEHICLES[kind].steerAngle);
    gripFingerprints.add(JSON.stringify(grip));
    handlingFingerprints.add(JSON.stringify(handlingFor(kind)));
  }
  assert.equal(gripFingerprints.size, ALL_KINDS.length);
  assert.equal(handlingFingerprints.size, ALL_KINDS.length);
});

test('coupe handling trace is identical whether stepped with default CITY_HANDLING or handlingFor coupe', () => {
  const a = freshCar('coupe');
  const b = freshCar('coupe');
  const grip = cityGrip('road', 0, false, 'coupe');
  for (let i = 0; i < TICK_HZ * 3; i++) {
    const input: CarInput = {
      throttle: i < 180 ? 1 : 0.6,
      brake: i >= 240 && i < 270 ? 0.5 : 0,
      steer: i >= 120 && i < 280 ? 0.85 : 0,
      handbrake: i >= 180 && i < 210,
      boost: i >= 60 && i < 90,
    };
    const da = driveCar(a, input, false, DT, { tune: CAR_TUNES.street, handling: CITY_HANDLING, vehicleGrip: grip });
    finishCarStep(a, input, false, da, DT, true, CAR_TUNES.street);
    const db = driveCar(b, input, false, DT, { tune: vehicleStockTune('coupe'), handling: handlingFor('coupe'), vehicleGrip: grip });
    finishCarStep(b, input, false, db, DT, true, vehicleStockTune('coupe'));
  }
  assert.equal(a.x, b.x);
  assert.equal(a.z, b.z);
  assert.equal(a.yaw, b.yaw);
  assert.equal(a.speed, b.speed);
  assert.equal(a.slip, b.slip);
});

test('all seven vehicles meet 0-100, 100-0, steady cornering radius, handbrake rotation, and feel targets', () => {
  const results = new Map<VehicleKind, VehicleBenchmark>();
  for (const kind of ALL_KINDS) {
    results.set(kind, measureVehicle(kind));
  }

  const coupe = results.get('coupe');
  const gt = results.get('gt');
  const suv = results.get('suv');
  const supercar = results.get('supercar');
  const sedan = results.get('sedan');
  const cruiser = results.get('cruiser');
  const ambulance = results.get('ambulance');
  assert.ok(coupe && gt && suv && supercar && sedan && cruiser && ambulance);

  for (const row of results.values()) {
    assert.ok(row.zeroToHundredSec > 1.5 && row.zeroToHundredSec < 8, `${row.kind} 0-100 out of bounds: ${row.zeroToHundredSec}`);
    assert.ok(row.hundredToZeroMetres > 20 && row.hundredToZeroMetres < 80, `${row.kind} 100-0 out of bounds: ${row.hundredToZeroMetres}`);
    assert.ok(row.steadyRadiusMetres > 20 && row.steadyRadiusMetres < 90, `${row.kind} radius out of bounds: ${row.steadyRadiusMetres}`);
    assert.ok(row.handbrakeRotationDeg > 20 && row.handbrakeRotationDeg < 220, `${row.kind} handbrake rotation out of bounds: ${row.handbrakeRotationDeg}`);
  }

  assert.ok(supercar.topSpeedKmh > gt.topSpeedKmh && gt.topSpeedKmh > coupe.topSpeedKmh && coupe.topSpeedKmh > suv.topSpeedKmh);
  assert.ok(cruiser.topSpeedKmh > coupe.topSpeedKmh && suv.topSpeedKmh > sedan.topSpeedKmh && sedan.topSpeedKmh > ambulance.topSpeedKmh);

  assert.ok(supercar.zeroToHundredSec < gt.zeroToHundredSec && gt.zeroToHundredSec < coupe.zeroToHundredSec);
  assert.ok(coupe.zeroToHundredSec < cruiser.zeroToHundredSec && cruiser.zeroToHundredSec < suv.zeroToHundredSec);
  assert.ok(suv.zeroToHundredSec < sedan.zeroToHundredSec && sedan.zeroToHundredSec < ambulance.zeroToHundredSec);

  assert.ok(gt.hundredToZeroMetres < coupe.hundredToZeroMetres - 6);
  assert.ok(supercar.hundredToZeroMetres < coupe.hundredToZeroMetres - 6);
  assert.ok(cruiser.hundredToZeroMetres < coupe.hundredToZeroMetres - 5);
  assert.ok(suv.hundredToZeroMetres > coupe.hundredToZeroMetres + 3);
  assert.ok(sedan.hundredToZeroMetres > coupe.hundredToZeroMetres + 5);
  assert.ok(ambulance.hundredToZeroMetres > sedan.hundredToZeroMetres + 12);

  assert.ok(supercar.steadyRadiusMetres < gt.steadyRadiusMetres && gt.steadyRadiusMetres < coupe.steadyRadiusMetres);
  assert.ok(coupe.steadyRadiusMetres < suv.steadyRadiusMetres && suv.steadyRadiusMetres < sedan.steadyRadiusMetres && sedan.steadyRadiusMetres < ambulance.steadyRadiusMetres);

  assert.ok(gt.handbrakeRotationDeg > coupe.handbrakeRotationDeg + 35);
  assert.ok(supercar.handbrakeRotationDeg > coupe.handbrakeRotationDeg + 35);
  assert.ok(suv.handbrakeRotationDeg < coupe.handbrakeRotationDeg - 40);
  assert.ok(sedan.handbrakeRotationDeg < coupe.handbrakeRotationDeg - 30);
  assert.ok(ambulance.handbrakeRotationDeg < suv.handbrakeRotationDeg - 10);

  assert.ok(gt.trailTurnInYawRate > coupe.trailTurnInYawRate * 1.4);
  assert.ok(gt.trailTurnInYawRate > supercar.trailTurnInYawRate);
  assert.equal(gt.throttleKickDrifted, true);
  assert.equal(coupe.throttleKickDrifted, false);
  assert.equal(sedan.throttleKickDrifted, false);

  const gtModulated = freshCar('gt');
  gtModulated.vz = BENCH.kickSpeedMps;
  gtModulated.speed = BENCH.kickSpeedMps;
  gtModulated.forwardSpeed = BENCH.kickSpeedMps;
  let gtModDrifted = false;
  for (let i = 0; i < Math.round(TICK_HZ * BENCH.kickWindowSeconds); i++) {
    stepKind(gtModulated, 'gt', { throttle: 0.45, brake: 0, steer: 1, handbrake: false, boost: false });
    if (gtModulated.drifting) gtModDrifted = true;
  }
  assert.equal(gtModDrifted, false);

  for (const kind of ALL_KINDS) {
    if (kind === 'supercar') continue;
    const other = results.get(kind);
    assert.ok(other);
    assert.ok(supercar.recoverySec > other.recoverySec, `supercar recovery (${supercar.recoverySec}) should exceed ${kind} (${other.recoverySec})`);
  }

  for (const kind of ALL_KINDS) {
    if (kind === 'suv') continue;
    const other = results.get(kind);
    assert.ok(other);
    assert.ok(suv.sandSpeedKmh > other.sandSpeedKmh + 8, `suv sand speed (${suv.sandSpeedKmh}) should beat ${kind} (${other.sandSpeedKmh})`);
    assert.ok(suv.curbPeakStrike < other.curbPeakStrike * 0.72, `suv curb strike (${suv.curbPeakStrike}) should be softer than ${kind} (${other.curbPeakStrike})`);
  }
});
