import { CHASSIS, createChassis, stepChassis } from './chassis.ts';
import { clamp } from './math.ts';
import { M } from './dmath.ts';
import { createCar, IDLE_INPUT, strikeCar, type CarInput, type CarState } from './car.ts';
import { stepJetFlight } from './jet-flight.ts';
import { stepManualDrive, type ManualDriveState } from './manual-drive.ts';
import type { CarTune } from './tuning.ts';
import type { DoorSide } from './player.ts';
import { stepUfoFlight } from './ufo-flight.ts';
import { PLAYER_VEHICLES, vehicleExitDoorLocal, vehicleMaxHp, vehicleSeatLayout, vehicleStockTune, type PlayerVehicleId } from './vehicle-catalog.ts';
import { createAir, placeCar, stepFreeCar, type Air } from './world/drive.ts';
import { GARAGE_ECONOMY } from './world/garage-upgrades.ts';
import { curbHeightAt } from './world/street-edge.ts';
import { roadSample } from './world/roads.ts';
import type { Storefront } from './world/storefront.ts';
import { exchangeMomentum, obbOverlap, VEHICLES, type VehicleKind } from './world/vehicle-contact.ts';
import { resetWheelRide } from './world/wheel-ground.ts';
import { nearestRoadTo } from './world/world.ts';
import { WORLD_PHYS, type VehicleSpawn, type World } from './world.ts';

export const VEHICLE_SIM = {
  parkingDecel: 5.85,
  coastBrake: 0.08,
  coastSettleSpeed: 1,
  enterRadius: 4.5,
  enterWingMargin: 1.8,
  doorLocalX: 1.52,
  doorLocalZ: -0.57,
  doorHoldSeconds: 2.2,
  boardSpeedLimit: 0.45,
  interceptSpeedLimit: 6.0,
  seatLocalX: 0.42,
  seatLocalY: 0,
  seatLocalZ: 0.05,
  exitFallbackLocal: [
    [1.68, -0.57],
    [-1.68, -0.1],
    [0, -3.2],
    [0, 3.2],
    [0, 0],
  ] as readonly (readonly [number, number])[],
  roofExitLift: 0.1,
  exitProbeLift: 0.08,
  exitFootprint: 0.224, exitLevelTolerance: 0.066, exitAdjust: [-0.2, 0.24],
  exitDropTolerance: 0.2,
  maxHp: 350,
  wreckRespawnSeconds: 22,
  wreckClearRadius: 18,
  spawnVehicleClearRadius: 6,
  resetLaneFactor: 0.45,
  resetStepMetres: 7,
  resetMinSpacing: 0.5,
  resetCarProbeRadius: 1.6,
  resetCarProbeLift: 0.25,
  resetCarProbeHeight: 1.8,
  resetSlotMultipliers: [0, 1, -1, 2, -2, 3, -3] as readonly number[],
  resetLaneSigns: [-1, 1] as readonly number[],
  resetLateralSentinel: 1e6,
} as const;

export interface GaragePerformanceFlags {
  readonly ecu: boolean;
  readonly roadTyres: boolean;
  readonly brakes?: boolean;
  readonly nitro?: boolean;
  readonly armor?: boolean;
}

export function applyGaragePerformance(base: CarTune, upgrades: GaragePerformanceFlags): CarTune {
  if (!upgrades.ecu && !upgrades.roadTyres && !upgrades.brakes && !upgrades.nitro && !upgrades.armor) return base;
  return {
    ...base,
    accelScale: base.accelScale * (upgrades.ecu ? GARAGE_ECONOMY.ecuPull : 1),
    roadTyres: Boolean(base.roadTyres) || upgrades.roadTyres,
    brakeScale: (base.brakeScale ?? 1) * (upgrades.brakes ? GARAGE_ECONOMY.brakeScale : 1),
    boostScale: (base.boostScale ?? 1) * (upgrades.nitro ? GARAGE_ECONOMY.boostScale : 1),
    boostDrainScale: (base.boostDrainScale ?? 1) * (upgrades.nitro ? GARAGE_ECONOMY.boostDrainScale : 1),
    boostRechargeScale: (base.boostRechargeScale ?? 1) * (upgrades.nitro ? GARAGE_ECONOMY.boostRechargeScale : 1),
    armorScale: (base.armorScale ?? 1) * (upgrades.armor ? GARAGE_ECONOMY.armorScale : 1),
  };
}

export interface Vehicle {
  readonly id: number;
  kind: VehicleKind;
  readonly spawn: VehicleSpawn;
  readonly livery?: number | null;
  paint: string;
  tune: CarTune;
  delivery?: CarInput;
  driverId: number | null;
  reservedBy: number | null;
  doorHold: number;
  empStallTimer?: number;
  coasting?: boolean;
  hp: number;
  wreckTimer: number;
  readonly car: CarState;
  readonly air: Air;
}

export function driverlessInput(vehicle: Vehicle): CarInput {
  const speed = vehicle.car.speed;
  if (vehicle.coasting && vehicle.hp > 0 && speed > VEHICLE_SIM.coastSettleSpeed) return { ...IDLE_INPUT, brake: VEHICLE_SIM.coastBrake };
  vehicle.coasting = false;
  return { ...IDLE_INPUT, brake: speed > 0.15 ? 0.95 : 0, handbrake: vehicle.hp <= 0 || speed < 6 };
}

export function carLocalToWorld(car: Pick<CarState, 'x' | 'z' | 'yaw'>, airY: number, lx: number, ly: number, lz: number): { readonly x: number; readonly y: number; readonly z: number } {
  const s = M.sin(car.yaw);
  const c = M.cos(car.yaw);
  return {
    x: car.x + lx * c + lz * s,
    y: airY + ly,
    z: car.z - lx * s + lz * c,
  };
}

export function surfaceGroundAt(world: Pick<World, 'groundAt'> & Partial<Pick<World, 'malibu'>>, x: number, z: number): number {
  const base = world.groundAt(x, z);
  const curb = world.malibu ? curbHeightAt(world.malibu, x, z) : 0;
  return curb > 0 ? Math.max(base, curb) : base;
}

export function doorWorld(vehicle: Vehicle, world: World, side: DoorSide): { readonly x: number; readonly y: number; readonly z: number } {
  const { doorX, doorZ } = vehicleExitDoorLocal(vehicle.kind);
  const pt = carLocalToWorld(vehicle.car, vehicle.air.y, side * doorX, 0, doorZ);
  return { x: pt.x, y: surfaceGroundAt(world, pt.x, pt.z), z: pt.z };
}

export function driverDoorWorld(vehicle: Vehicle, world: World): { readonly x: number; readonly y: number; readonly z: number } {
  return doorWorld(vehicle, world, 1);
}

export function swapVehicleClass(vehicle: Vehicle, kind: PlayerVehicleId, world: World): void {
  const prevMax = vehicleMaxHp(vehicle.kind);
  const nextMax = PLAYER_VEHICLES[kind].maxHp;
  const hpRatio = prevMax > 0 ? clamp(vehicle.hp / prevMax, 0, 1) : 1;
  vehicle.kind = kind;
  vehicle.car.structure = createChassis(kind);
  vehicle.hp = vehicle.hp <= 0 ? 0 : Math.max(1, Math.round(nextMax * hpRatio));
  if (hpRatio >= 1) vehicle.car.damage = 0;
  resetWheelRide(vehicle.air);
  vehicle.air.y = world.groundAt(vehicle.car.x, vehicle.car.z);
  vehicle.air.vy = 0;
  vehicle.air.airborne = false;
  vehicle.air.airSeconds = 0;
  vehicle.air.pitch = 0;
  vehicle.air.landed = 0;
}

export function driverSeatWorld(vehicle: Vehicle): { readonly x: number; readonly y: number; readonly z: number } {
  return seatWorld(vehicle, 1);
}

export function seatWorld(vehicle: Vehicle, side: DoorSide): { readonly x: number; readonly y: number; readonly z: number } {
  const seat = vehicleSeatLayout(vehicle.kind);
  return carLocalToWorld(vehicle.car, vehicle.air.y, seat.centered ? seat.seatX : side * seat.seatX, seat.seatY, seat.seatZ);
}

export function spawnVehicles(spawns: readonly VehicleSpawn[], world: World): Vehicle[] {
  return spawns.map((spec, idx) => {
    const car = createCar(world.malibu.loopTrack);
    const air = createAir();
    car.structure = createChassis(spec.kind);
    placeCar(car, air, spec.x, spec.z, spec.yaw);
    air.y = world.groundAt(spec.x, spec.z);
    return {
      id: idx + 1,
      kind: spec.kind,
      spawn: spec,
      paint: spec.paint,
      tune: vehicleStockTune(spec.kind),
      driverId: null,
      reservedBy: null,
      doorHold: 0,
      empStallTimer: 0,
      hp: vehicleMaxHp(spec.kind),
      wreckTimer: 0,
      car,
      air,
    };
  });
}

export function stepVehicle(
  vehicle: Vehicle,
  input: CarInput,
  world: World,
  dt: number,
  wetness = 0,
  manualDrive?: ManualDriveState,
  onLaunchFired?: () => void,
): Storefront | null {
  const car = vehicle.car;
  const air = vehicle.air;
  car.armorScale = vehicle.tune.armorScale ?? 1;
  if (car.structure) {
    car.structure.speedBefore = car.forwardSpeed;
    stepChassis(car.structure, car.speed, dt, car, world.groundAt(car.x, car.z), true, air.y, world.groundAt);
  }
  const wrecked = vehicle.hp <= 0;
  vehicle.empStallTimer = Math.max(0, (vehicle.empStallTimer ?? 0) - dt);
  const empStalled = (vehicle.empStallTimer ?? 0) > 0;
  if (vehicle.driverId !== null) vehicle.coasting = false;
  vehicle.doorHold = wrecked || (car.speed > VEHICLE_SIM.boardSpeedLimit && !vehicle.coasting) || vehicle.driverId !== null
    ? 0 : Math.max(0, vehicle.doorHold - dt);
  const delivery = !wrecked && !empStalled && vehicle.driverId === null && vehicle.reservedBy === null ? vehicle.delivery : undefined;
  const active = delivery !== undefined || (!wrecked && vehicle.driverId !== null) || car.speed > 0.12 || air.airborne;
  if (!active) {
    car.impact = 0;
    car.wallContact = false;
    air.landed = 0;
    return null;
  }
  if (!delivery && vehicle.driverId === null && !vehicle.coasting && !air.airborne && car.speed > 0) {
    const keep = Math.max(0, 1 - dt * VEHICLE_SIM.parkingDecel / car.speed);
    car.vx *= keep;
    car.vz *= keep;
  }
  const normal: CarInput = delivery ?? (!wrecked && vehicle.driverId !== null
    ? input
    : driverlessInput(vehicle));
  const effective: CarInput = empStalled
    ? { ...normal, throttle: 0, boost: false, brake: Math.max(normal.brake, car.speed > 0.25 ? 0.55 : 0) }
    : normal;
  if (vehicle.kind === 'jet') {
    stepJetFlight(car, air, effective, world.malibu, dt, vehicle.tune, !wrecked && vehicle.driverId !== null);
    return null;
  }
  if (vehicle.kind === 'ufo') {
    stepUfoFlight(car, air, effective, world.malibu, dt, vehicle.tune, !wrecked && vehicle.driverId !== null);
    return null;
  }
  const mStep = manualDrive && !wrecked && vehicle.driverId !== null
    ? stepManualDrive(manualDrive, {
      speed: car.speed,
      forwardSpeed: car.forwardSpeed,
      throttle: effective.throttle,
      brake: effective.brake,
      handbrake: effective.handbrake,
      airborne: air.airborne,
      dt,
    })
    : null;
  if (mStep?.launchFired) onLaunchFired?.();
  const driveInput: CarInput = mStep?.launchStaging
    ? { ...effective, throttle: 0, brake: 0, handbrake: true, boost: false }
    : effective;
  const driveTune: CarTune = mStep && mStep.accelScale !== 1
    ? { ...vehicle.tune, accelScale: vehicle.tune.accelScale * mStep.accelScale }
    : vehicle.tune;
  const storefront = stepFreeCar(car, air, driveInput, world.malibu, dt, driveTune, wetness);
  if (mStep) {
    if (mStep.overrideGear !== null) car.gear = mStep.overrideGear;
    if (mStep.overrideRpm !== null && (mStep.launchStaging || car.forwardSpeed >= -0.5)) {
      car.rpm = mStep.overrideRpm;
    }
  }
  return storefront;
}

export function stepVehicleWrecks(
  vehicles: readonly Vehicle[],
  observers: readonly { readonly x: number; readonly z: number }[],
  world: World,
  dt: number,
): number[] {
  const respawned: number[] = [];
  for (const v of vehicles) {
    if (v.hp > 0) {
      v.wreckTimer = 0;
      continue;
    }
    v.driverId = null;
    v.reservedBy = null;
    v.wreckTimer += dt;
    if (v.wreckTimer < VEHICLE_SIM.wreckRespawnSeconds) continue;
    const wreckWatched = observers.some((o) => M.hypot(o.x - v.car.x, o.z - v.car.z) < VEHICLE_SIM.wreckClearRadius);
    if (wreckWatched) continue;
    const spawnWatched = observers.some((o) => M.hypot(o.x - v.spawn.x, o.z - v.spawn.z) < VEHICLE_SIM.wreckClearRadius);
    if (spawnWatched) continue;
    const spawnOccupied = vehicles.some(
      (o) => o.id !== v.id && M.hypot(o.car.x - v.spawn.x, o.car.z - v.spawn.z) < VEHICLE_SIM.spawnVehicleClearRadius,
    );
    if (spawnOccupied) continue;
    placeCar(v.car, v.air, v.spawn.x, v.spawn.z, v.spawn.yaw);
    v.air.y = world.groundAt(v.spawn.x, v.spawn.z);
    v.hp = vehicleMaxHp(v.kind);
    v.car.damage = 0;
    v.car.structure = createChassis(v.kind);
    v.wreckTimer = 0;
    respawned.push(v.id);
  }
  return respawned;
}

export function resolveVehicleContacts(vehicles: readonly Vehicle[], skip?: (a: Vehicle, b: Vehicle) => boolean): void {
  for (let i = 0; i < vehicles.length; i++) {
    const a = vehicles[i];
    if (!a) continue;
    const specA = VEHICLES[a.kind];
    for (let j = i + 1; j < vehicles.length; j++) {
      const b = vehicles[j];
      if (!b) continue;
      if (Math.abs(a.car.x - b.car.x) > 8 || Math.abs(a.car.z - b.car.z) > 8) continue;
      const specB = VEHICLES[b.kind];
      if (a.air.y >= b.air.y + specB.height || b.air.y >= a.air.y + specA.height) continue;
      if (skip?.(a, b)) continue;
      const hit = obbOverlap(
        a.car.x, a.car.z, a.car.yaw, specA.halfWidth, specA.halfLength,
        b.car.x, b.car.z, b.car.yaw, specB.halfWidth, specB.halfLength,
      );
      if (!hit) continue;
      const closing = exchangeMomentum(a.car, b.car, specA.mass, specB.mass, hit);
      a.car.speed = M.hypot(a.car.vx, a.car.vz);
      b.car.speed = M.hypot(b.car.vx, b.car.vz);
      if (closing > 3) {
        const lateral = (a.car.x - b.car.x) * hit.nz - (a.car.z - b.car.z) * hit.nx;
        const bias = clamp(lateral / (specA.halfWidth + specB.halfWidth), -1, 1);
        const forceA = closing * specB.mass / (specA.mass + specB.mass);
        const forceB = closing - forceA;
        const spin = (force: number) => clamp(bias * force * CHASSIS.spinShare, -CHASSIS.maxRotation, CHASSIS.maxRotation);
        a.car.yawRate += spin(forceA);
        b.car.yawRate += spin(forceB);
        strikeCar(a.car, forceA, -hit.nx, -hit.nz, bias);
        strikeCar(b.car, forceB, hit.nx, hit.nz, bias);
      }
    }
  }
}

export function vehicleEnterRadius(kind: VehicleKind): number {
  const spec = VEHICLES[kind];
  return Math.max(VEHICLE_SIM.enterRadius, Math.max(spec.halfWidth, spec.halfLength) + VEHICLE_SIM.enterWingMargin);
}

export function nearestEnterableVehicle(vehicles: readonly Vehicle[], x: number, y: number, z: number): Vehicle | null {
  let best: Vehicle | null = null;
  let bestD2 = Infinity;
  for (const v of vehicles) {
    if (v.delivery || v.hp <= 0 || v.driverId !== null || v.reservedBy !== null || v.car.speed > VEHICLE_SIM.interceptSpeedLimit) continue;
    if (v.air.airborne && v.kind !== 'ufo') continue;
    const maxHeightGap = v.kind === 'ufo' ? 3.8 : 2.6;
    if (Math.abs(v.air.y - y) > maxHeightGap) continue;
    const dx = v.car.x - x;
    const dz = v.car.z - z;
    const d2 = dx * dx + dz * dz;
    const reach = vehicleEnterRadius(v.kind);
    if (d2 < reach * reach && d2 < bestD2) {
      bestD2 = d2;
      best = v;
    }
  }
  return best;
}

export type ExitWorldQuery = Pick<World, 'groundAt' | 'isDeepWater' | 'blockedAt' | 'pushCircleOut'> & Partial<Pick<World, 'malibu' | 'groundBelow'>>;

export function findSafeExitSpot(vehicle: Vehicle, world: ExitWorldQuery, playerHeight: number): { readonly x: number; readonly y: number; readonly z: number } {
  const { exitFallbacks } = vehicleExitDoorLocal(vehicle.kind);
  const roofY = vehicle.air.y + VEHICLES[vehicle.kind].height + VEHICLE_SIM.roofExitLift;
  const isClear = (x: number, bottomY: number, z: number): boolean => {
    const probeY = bottomY + VEHICLE_SIM.exitProbeLift;
    if (world.blockedAt(x, probeY, z, playerHeight)) return false;
    return world.pushCircleOut(x, z, WORLD_PHYS.playerRadius, probeY, playerHeight) === null;
  };
  const surfaceAt = (x: number, z: number): number => {
    const base = surfaceGroundAt(world, x, z);
    const below = world.groundBelow?.(x, vehicle.air.y + 1.2, z, 300);
    if (below !== null && below !== undefined && below > base + 0.05) return below;
    return base;
  };
  const level = (lx: number, lz: number, base: number): boolean => {
    if (!world.malibu) return true;
    const radius = VEHICLE_SIM.exitFootprint;
    for (const dx of [-radius, radius]) {
      for (const dz of [-radius, radius]) {
        const foot = carLocalToWorld(vehicle.car, vehicle.air.y, lx + dx, 0, lz + dz);
        const curbOrGround = curbHeightAt(world.malibu, foot.x, foot.z) || world.groundAt(foot.x, foot.z);
        const below = world.groundBelow?.(foot.x, base + 0.8, foot.z, 2.0);
        const surface = below !== null && below !== undefined && below > curbOrGround + 0.05 ? below : curbOrGround;
        if (Math.abs(surface - base) > VEHICLE_SIM.exitLevelTolerance) return false;
      }
    }
    return true;
  };
  for (const allowWater of [false, true]) {
    for (const [lx, lz] of exitFallbacks) {
      if (lx === 0 && lz === 0) continue;
      const pt = carLocalToWorld(vehicle.car, vehicle.air.y, lx, 0, lz);
      if (!allowWater && world.isDeepWater(pt.x, pt.z)) continue;
      const ground = surfaceAt(pt.x, pt.z);
      if (vehicle.air.y - ground > VEHICLE_SIM.exitDropTolerance + 2.2) continue;
      if (isClear(pt.x, ground, pt.z)) {
        if (lx > 0 && !level(lx, lz, ground)) {
          for (const offset of VEHICLE_SIM.exitAdjust) {
            const other = carLocalToWorld(vehicle.car, vehicle.air.y, lx + offset, 0, lz);
            const y = surfaceAt(other.x, other.z);
            if (world.isDeepWater(other.x, other.z) || Math.abs(y - ground) > WORLD_PHYS.sidewalkCurbHeight + 0.02) continue;
            if (!level(lx + offset, lz, y) || !isClear(other.x, y, other.z)) continue;
            return { x: other.x, y, z: other.z };
          }
        }
        return { x: pt.x, y: ground, z: pt.z };
      }
    }
  }
  const underVehicle = surfaceAt(vehicle.car.x, vehicle.car.z);
  if (underVehicle <= vehicle.air.y + 0.8 && vehicle.air.y - underVehicle <= VEHICLE_SIM.exitDropTolerance + 2.2 && isClear(vehicle.car.x, underVehicle, vehicle.car.z)) {
    return { x: vehicle.car.x, y: underVehicle, z: vehicle.car.z };
  }
  if (isClear(vehicle.car.x, roofY, vehicle.car.z)) {
    return { x: vehicle.car.x, y: roofY, z: vehicle.car.z };
  }
  const hit = world.blockedAt(vehicle.car.x, roofY + VEHICLE_SIM.exitProbeLift, vehicle.car.z, playerHeight);
  const safeY = hit ? Math.max(roofY + VEHICLE_SIM.roofExitLift, hit.maxY + 0.08) : roofY + VEHICLE_SIM.roofExitLift;
  return { x: vehicle.car.x, y: safeY, z: vehicle.car.z };
}

export const findVehicleExitSpot = findSafeExitSpot;

function isResetSpotClear(
  x: number,
  z: number,
  world: World,
  vehicleId: number,
  others: readonly Vehicle[],
): boolean {
  if (world.isDeepWater(x, z)) return false;
  for (const other of others) {
    if (other.id === vehicleId) continue;
    if (M.hypot(other.car.x - x, other.car.z - z) < VEHICLE_SIM.spawnVehicleClearRadius) return false;
  }
  const y = world.groundAt(x, z);
  const probeY = y + VEHICLE_SIM.resetCarProbeLift;
  if (world.blockedAt(x, probeY, z, VEHICLE_SIM.resetCarProbeHeight) !== null) return false;
  if (world.pushCircleOut(x, z, VEHICLE_SIM.resetCarProbeRadius, probeY, VEHICLE_SIM.resetCarProbeHeight) !== null) return false;
  return true;
}

export function resetVehicleToRoad(vehicle: Vehicle, world: World, others: readonly Vehicle[] = []): void {
  const hit = nearestRoadTo(world.malibu, vehicle.car.x, vehicle.car.z);
  if (!hit) return;
  const step = Math.max(1, Math.round(VEHICLE_SIM.resetStepMetres / Math.max(VEHICLE_SIM.resetMinSpacing, hit.road.spacing)));
  const laneMag = hit.road.halfWidth * VEHICLE_SIM.resetLaneFactor;
  for (const mul of VEHICLE_SIM.resetSlotMultipliers) {
    const sample = roadSample(hit.road, hit.index + step * mul);
    for (const laneSign of VEHICLE_SIM.resetLaneSigns) {
      const lane = laneSign * laneMag;
      const x = sample.x + sample.nx * lane;
      const z = sample.z + sample.nz * lane;
      if (!isResetSpotClear(x, z, world, vehicle.id, others)) continue;
      const yaw = M.atan2(sample.tx * -laneSign, sample.tz * -laneSign);
      placeCar(vehicle.car, vehicle.air, x, z, yaw);
      vehicle.air.y = world.groundAt(x, z);
      vehicle.car.lateral = VEHICLE_SIM.resetLateralSentinel;
      return;
    }
  }
  const fallback = roadSample(hit.road, hit.index);
  const lane = -laneMag;
  const x = fallback.x + fallback.nx * lane;
  const z = fallback.z + fallback.nz * lane;
  placeCar(vehicle.car, vehicle.air, x, z, M.atan2(fallback.tx, fallback.tz));
  vehicle.air.y = world.groundAt(x, z);
  vehicle.car.lateral = VEHICLE_SIM.resetLateralSentinel;
}
