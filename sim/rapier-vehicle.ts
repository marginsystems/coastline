import type { Collider as RapierCollider, RigidBody as RapierRigidBody } from '@dimforge/rapier3d-deterministic-compat';
import { COASTING, driveCar, finishCarStep, followTrack, IDLE_INPUT, strikeCar, type CarDrive, type CarInput, type CarState } from './car.ts';
import { stepChassis } from './chassis.ts';
import { M } from './dmath.ts';
import { stepManualDrive, type ManualDriveState } from './manual-drive.ts';
import { clamp, wrapAngle } from './math.ts';
import { COLLISION_MASKS, type Physics } from './physics.ts';
import {
  groundedDownforceImpulse,
  isRapierGroundVehicle,
  quatFromEulerYXZ,
  quatToEulerYXZ,
  rotateVecByQuat,
  VEHICLE_PHYS,
  vehicleBodySpec,
  wheelCompressionSpeed,
  type VehicleBodySpec,
} from './rapier-vehicle-math.ts';
import type { CarTune } from './tuning.ts';
import { driverlessInput, VEHICLE_SIM, type Vehicle } from './vehicles.ts';
import { breakOnImpact } from './world/breakables.ts';
import { cityGrip, DRIVE, handlingFor } from './world/drive.ts';
import { reliefSlope } from './world/relief.ts';
import { dragUnderCar, ROLL_OVER } from './world/roll-over.ts';
import { STOREFRONT, type Storefront } from './world/storefront.ts';
import { hullReach, slideRetention, VEHICLES, type VehicleKind } from './world/vehicle-contact.ts';
import { carGroundAt } from './world/wheel-ground.ts';
import { pushOutOfBlocks, surfaceAt } from './world/world.ts';
import type { World } from './world.ts';

interface DynamicVehicleRig {
  readonly id: number;
  kind: VehicleKind;
  spec: VehicleBodySpec;
  body: RapierRigidBody;
  collider: RapierCollider;
  ragdollIgnored: boolean;
  vehicle: Vehicle;
  input: CarInput;
  tune: CarTune;
  wetness: number;
  activeDrive: boolean;
  wrecked: boolean;
  delivery: boolean;
  lastDrive: CarDrive;
  manualGearOverride: number | null;
  manualRpmOverride: number | null;
  manualApplyRpm: boolean;
  wheelOffsets: [number, number, number, number];
  groundedWheels: number;
  wasAirborne: boolean;
  prevVy: number;
  minAirVy: number;
  hasExpected: boolean;
  expectedVx: number;
  expectedVz: number;
  expectedYawRate: number;
  impactDvx: number;
  impactDvz: number;
  impactDYaw: number;
  spinHoldTimer: number;
  flippedSeconds: number;
  prevWallContact: boolean;
  preCrashSpeed: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  prevYaw: number;
  lastX: number;
  lastY: number;
  lastZ: number;
  lastYaw: number;
  lastVx: number;
  lastVz: number;
  lastYawRate: number;
  prepared: boolean;
}

export interface RapierVehiclePool {
  syncBeforeStep(vehicles: readonly Vehicle[], world: World): void;
  prepareVehicle(
    vehicle: Vehicle,
    input: CarInput,
    world: World,
    dt: number,
    wetness: number,
    manualDrive?: ManualDriveState,
    onLaunchFired?: () => void,
  ): boolean;
  finishStep(vehicles: readonly Vehicle[], world: World, dt: number): Storefront | null;
  isDynamic(vehicleId: number): boolean;
  dispose(): void;
}

function strikeStorefrontForCar(
  car: CarState,
  world: World['malibu'],
  x0: number,
  z0: number,
  yaw0: number,
  y0: number,
  y: number,
): Storefront | null {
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

function checkBreakablesForCar(car: CarState, world: World['malibu'], bottom: number): boolean {
  const body = { ...VEHICLES[car.structure?.kind ?? 'coupe'], yaw: car.yaw, clearance: ROLL_OVER.clearance };
  const reach = M.hypot(body.halfWidth, body.halfLength);
  let moved = false;
  for (let pass = 0; pass < 2; pass++) {
    const push = pushOutOfBlocks(world, car.x, car.z, reach, bottom, body.height, body);
    if (!push) break;
    if (breakOnImpact(world, car, push)) continue;
    if (push.lamp || push.hydrant || push.barrel || push.sign || push.mast || push.loose) {
      car.x += push.x;
      car.z += push.z;
      const into = -(car.vx * push.nx + car.vz * push.nz);
      if (into > 0) {
        car.vx += push.nx * into * 1.15;
        car.vz += push.nz * into * 1.15;
      }
      moved = true;
    }
    break;
  }
  if (world.looseMotions.size > 0) dragUnderCar(world, car, bottom);
  return moved;
}

function accumulateCollisionDelta(rig: DynamicVehicleRig, lv: { readonly x: number; readonly z: number }, avY: number): void {
  if (!rig.hasExpected) return;
  const dvx = lv.x - rig.expectedVx, dvz = lv.z - rig.expectedVz, dv = M.hypot(dvx, dvz);
  if (dv > VEHICLE_PHYS.substepImpactNoise) {
    rig.impactDvx += dvx; rig.impactDvz += dvz; rig.impactDYaw += avY - rig.expectedYawRate;
    if (rig.vehicle.driverId === null && (dv > 0.6 || Math.abs(avY - rig.expectedYawRate) > 0.35)) {
      rig.spinHoldTimer = VEHICLE_PHYS.unmannedSlideSeconds;
    } else if (dv > 1.2) rig.spinHoldTimer = VEHICLE_PHYS.spinHoldSeconds;
  }
  rig.hasExpected = false;
}

export function createRapierVehiclePool(world: World): RapierVehiclePool {
  const rigs = new Map<number, DynamicVehicleRig>();
  const activeIds = new Set<number>();
  const presentIds = new Set<number>();
  let unregisterHook: (() => void) | null = null;
  let boundPhys: Physics | null = null;
  const rayOrigin = { x: 0, y: 0, z: 0 };
  const rayDir = { x: 0, y: -1, z: 0 };

  function buildChassisCollider(phys: Physics, body: RapierRigidBody, spec: VehicleBodySpec, ragdollIgnored: boolean): RapierCollider {
    const R = phys.RAPIER;
    const desc = R.ColliderDesc.cuboid(
      spec.halfWidth,
      spec.bodyHalfY,
      spec.halfLength,
    )
      .setTranslation(0, spec.bodyCenterY, 0)
      .setMassProperties(spec.mass, { x: 0, y: spec.comY, z: 0 }, spec.inertia, { x: 0, y: 0, z: 0, w: 1 })
      .setFriction(VEHICLE_PHYS.hullFriction)
      .setRestitution(VEHICLE_PHYS.hullRestitution)
      .setCollisionGroups(ragdollIgnored ? COLLISION_MASKS.DYNAMIC_VEHICLE_NO_RAGDOLL : COLLISION_MASKS.DYNAMIC_VEHICLE);
    return phys.world.createCollider(desc, body);
  }

  function removeRig(phys: Physics, rig: DynamicVehicleRig): void {
    rig.vehicle.air.rapierOffsets = undefined;
    if (!phys.disposed) {
      phys.unregisterDynamicBody(rig.body);
      if (rig.body.isValid()) phys.world.removeRigidBody(rig.body);
    }
    rigs.delete(rig.id);
    activeIds.delete(rig.id);
  }

  function createRig(phys: Physics, v: Vehicle): DynamicVehicleRig {
    const R = phys.RAPIER;
    const spec = vehicleBodySpec(v.kind);
    const q = quatFromEulerYXZ(v.car.yaw, v.air.pitch, v.air.roll);
    const rbDesc = R.RigidBodyDesc.dynamic()
      .setTranslation(v.car.x, v.air.y, v.car.z)
      .setRotation(q)
      .setLinvel(v.car.vx, v.air.vy, v.car.vz)
      .setAngvel({ x: 0, y: v.car.yawRate, z: 0 })
      .setGravityScale(VEHICLE_PHYS.gravityScale)
      .setLinearDamping(VEHICLE_PHYS.linearDamping)
      .setAngularDamping(VEHICLE_PHYS.angularDamping)
      .setCcdEnabled(true)
      .setAdditionalSolverIterations(VEHICLE_PHYS.solverIterations);
    const body = phys.world.createRigidBody(rbDesc);
    const ragdollIgnored = phys.isVehicleRagdollIgnored(v.id);
    const collider = buildChassisCollider(phys, body, spec, ragdollIgnored);
    phys.registerDynamicBody(body);
    if (v.driverId === null && !v.delivery && v.car.speed < VEHICLE_PHYS.sleepLinearThreshold && !v.air.airborne) {
      body.sleep();
    }
    const rig: DynamicVehicleRig = {
      id: v.id,
      kind: v.kind,
      spec,
      body,
      collider,
      ragdollIgnored,
      vehicle: v,
      input: IDLE_INPUT,
      tune: v.tune,
      wetness: 0,
      activeDrive: false,
      wrecked: v.hp <= 0,
      delivery: false,
      lastDrive: COASTING,
      manualGearOverride: null,
      manualRpmOverride: null,
      manualApplyRpm: false,
      wheelOffsets: [0, 0, 0, 0],
      groundedWheels: 4,
      wasAirborne: v.air.airborne,
      prevVy: v.air.vy,
      minAirVy: v.air.vy,
      hasExpected: false,
      expectedVx: v.car.vx,
      expectedVz: v.car.vz,
      expectedYawRate: v.car.yawRate,
      impactDvx: 0,
      impactDvz: 0,
      impactDYaw: 0,
      spinHoldTimer: v.driverId === null && !v.delivery && (v.car.speed > 0.6 || Math.abs(v.car.yawRate) > 0.35) ? VEHICLE_PHYS.unmannedSlideSeconds : 0,
      flippedSeconds: 0,
      prevWallContact: false,
      preCrashSpeed: v.car.forwardSpeed,
      prevX: v.car.x,
      prevY: v.air.y,
      prevZ: v.car.z,
      prevYaw: v.car.yaw,
      lastX: v.car.x,
      lastY: v.air.y,
      lastZ: v.car.z,
      lastYaw: v.car.yaw,
      lastVx: v.car.vx,
      lastVz: v.car.vz,
      lastYawRate: v.car.yawRate,
      prepared: false,
    };
    rigs.set(v.id, rig);
    activeIds.add(v.id);
    return rig;
  }

  function snapBodyFromVehicle(rig: DynamicVehicleRig, v: Vehicle): void {
    const q = quatFromEulerYXZ(v.car.yaw, v.air.pitch, v.air.roll);
    rig.body.setTranslation({ x: v.car.x, y: v.air.y, z: v.car.z }, true);
    rig.body.setRotation(q, true);
    rig.body.setLinvel({ x: v.car.vx, y: v.air.vy, z: v.car.vz }, true);
    rig.body.setAngvel({ x: 0, y: v.car.yawRate, z: 0 }, true);
    rig.wheelOffsets = [0, 0, 0, 0];
    rig.hasExpected = false;
    rig.expectedVx = v.car.vx; rig.expectedVz = v.car.vz; rig.expectedYawRate = v.car.yawRate;
    rig.impactDvx = 0; rig.impactDvz = 0; rig.impactDYaw = 0;
    rig.lastX = v.car.x; rig.lastY = v.air.y; rig.lastZ = v.car.z; rig.lastYaw = v.car.yaw;
    rig.lastVx = v.car.vx; rig.lastVz = v.car.vz; rig.lastYawRate = v.car.yawRate;
    rig.flippedSeconds = 0; rig.prevWallContact = false; rig.preCrashSpeed = v.car.forwardSpeed;
    if (v.driverId === null && !v.delivery && v.car.speed < VEHICLE_PHYS.sleepLinearThreshold && !v.air.airborne) {
      rig.body.sleep();
    }
  }

  function stepSubstep(subDt: number): void {
    const phys = boundPhys;
    if (!phys || phys.disposed) return;
    const R = phys.RAPIER;
    const ray = new R.Ray(rayOrigin, rayDir);

    for (const rig of rigs.values()) {
      const v = rig.vehicle;
      const body = rig.body;
      if (!body.isValid()) continue;
      if (!rig.activeDrive && body.isSleeping()) continue;

      const pos = body.translation();
      const rot = body.rotation();
      const lv = body.linvel();
      const av = body.angvel();
      accumulateCollisionDelta(rig, lv, av.y);
      if (lv.y < rig.minAirVy) rig.minAirVy = lv.y;
      const spec = rig.spec;
      const downW = rotateVecByQuat({ x: 0, y: -1, z: 0 }, rot);
      const upW = { x: -downW.x, y: -downW.y, z: -downW.z };
      const euler = quatToEulerYXZ(rot);

      const surface = surfaceAt(world.malibu, pos.x, pos.z);
      const duckFloat = v.kind === 'duck' && surface === 'water';

      let grounded = 0;
      const comps: [number, number, number, number] = [0, 0, 0, 0];
      const maxImpulse = spec.mass * VEHICLE_PHYS.maxSuspForcePerKg * subDt;

      for (let i = 0; i < 4; i++) {
        const w = spec.wheels[i];
        if (!w) continue;
        const mountRel = rotateVecByQuat({ x: w[0], y: spec.mountY, z: w[1] }, rot);
        const mx = pos.x + mountRel.x;
        const my = pos.y + mountRel.y;
        const mz = pos.z + mountRel.z;

        rayOrigin.x = mx;
        rayOrigin.y = my;
        rayOrigin.z = mz;
        rayDir.x = downW.x;
        rayDir.y = downW.y;
        rayDir.z = downW.z;

        const hit = phys.world.castRayAndGetNormal(
          ray,
          spec.maxRay,
          true,
          undefined,
          COLLISION_MASKS.QUERY_VEHICLE_GROUND,
          rig.collider,
        );
        const rawAnalytic = carGroundAt(world.malibu, mx, mz);
        const analyticY = duckFloat ? Math.max(rawAnalytic, DRIVE.duckWaterHeight) : rawAnalytic;

        let dist: number | null = null;
        let nx = 0;
        let ny = 1;
        let nz = 0;
        const upSafe = Math.max(0.55, upW.y);
        if (hit && hit.normal.y > 0.45) {
          const rapierY = my + downW.y * hit.timeOfImpact;
          if (my >= analyticY - 0.15 && analyticY > rapierY && analyticY <= my) {
            dist = (my - analyticY) / upSafe;
          } else {
            dist = hit.timeOfImpact;
            nx = hit.normal.x;
            ny = hit.normal.y;
            nz = hit.normal.z;
          }
        } else if (my >= analyticY - 0.12 && my - spec.maxRay * upSafe <= analyticY) {
          dist = (my - analyticY) / upSafe;
        }

        if (dist !== null) {
          const comp = clamp(spec.restLen - dist, 0, spec.maxComp);
          if (comp > 0) {
            grounded++;
            comps[i] = comp;
            const vComp = wheelCompressionSpeed(lv, av, mountRel, nx, ny, nz);
            const dampScale = vComp >= 0 ? VEHICLE_PHYS.bumpDampScale : VEHICLE_PHYS.reboundDampScale;
            const force = clamp(spec.springK * comp + spec.dampC * dampScale * vComp, 0, spec.mass * VEHICLE_PHYS.maxSuspForcePerKg);
            const imp = clamp(force * subDt, 0, maxImpulse);
            body.applyImpulseAtPoint({ x: nx * imp, y: ny * imp, z: nz * imp }, { x: mx, y: my, z: mz }, true);
            rig.wheelOffsets[i] = clamp(comp - spec.staticSag, VEHICLE_PHYS.wheelOffsetMin, VEHICLE_PHYS.wheelOffsetMax);
          } else {
            rig.wheelOffsets[i] = clamp(-VEHICLE_PHYS.maxDroop * 0.5, VEHICLE_PHYS.wheelOffsetMin, VEHICLE_PHYS.wheelOffsetMax);
          }
        } else {
          rig.wheelOffsets[i] = VEHICLE_PHYS.wheelOffsetMin;
        }
      }

      if (grounded >= 2 && upW.y > 0.45) {
        const applyAntiRoll = (idxL: number, idxR: number) => {
          const diff = (comps[idxL] ?? 0) - (comps[idxR] ?? 0);
          if (Math.abs(diff) < 1e-4) return;
          const arImp = clamp(diff * spec.antiRollK * subDt, -maxImpulse * 0.45, maxImpulse * 0.45);
          const wL = spec.wheels[idxL];
          const wR = spec.wheels[idxR];
          if (!wL || !wR) return;
          const mL = rotateVecByQuat({ x: wL[0], y: spec.mountY, z: wL[1] }, rot);
          const mR = rotateVecByQuat({ x: wR[0], y: spec.mountY, z: wR[1] }, rot);
          body.applyImpulseAtPoint({ x: 0, y: arImp, z: 0 }, { x: pos.x + mL.x, y: pos.y + mL.y, z: pos.z + mL.z }, true);
          body.applyImpulseAtPoint({ x: 0, y: -arImp, z: 0 }, { x: pos.x + mR.x, y: pos.y + mR.y, z: pos.z + mR.z }, true);
        };
        applyAntiRoll(0, 1);
        applyAntiRoll(2, 3);
      }

      rig.groundedWheels = grounded;
      rig.spinHoldTimer = Math.max(0, rig.spinHoldTimer - subDt);

      const postSuspVel = body.linvel();
      const postSuspAng = body.angvel();
      let targetVx = postSuspVel.x;
      let targetVz = postSuspVel.z;
      let targetYawRate = postSuspAng.y;

      if (grounded >= 2 && upW.y > 0.45) {
        body.setAngularDamping(VEHICLE_PHYS.angularDamping);
        const dfImp = groundedDownforceImpulse(spec.mass, postSuspVel.x, postSuspVel.z, upW.y, subDt);
        if (dfImp < 0) body.applyImpulse({ x: 0, y: dfImp, z: 0 }, true);
        if (!rig.delivery && v.driverId === null && rig.spinHoldTimer > 0) {
          const speed = M.hypot(postSuspVel.x, postSuspVel.z);
          const grip = cityGrip(surface, rig.wetness, rig.tune.roadTyres, v.kind);
          const linKeep = slideRetention(speed, VEHICLE_PHYS.unmannedSlideDrag, grip.tyreAcceleration * (grounded / 4), subDt);
          const yawKeep = M.exp(-VEHICLE_PHYS.unmannedYawDrag * subDt);
          targetVx = postSuspVel.x * linKeep;
          targetVz = postSuspVel.z * linKeep;
          targetYawRate = postSuspAng.y * yawKeep;
          body.applyImpulse({ x: (targetVx - postSuspVel.x) * spec.mass, y: 0, z: (targetVz - postSuspVel.z) * spec.mass }, true);
          body.applyTorqueImpulse({ x: 0, y: (targetYawRate - postSuspAng.y) * spec.inertia.y, z: 0 }, true);
          rig.lastDrive = COASTING;
          rig.flippedSeconds = 0;
        } else {
        const car = v.car;
        const savedX = car.x;
        const savedZ = car.z;
        const savedYaw = car.yaw;
        car.x = pos.x;
        car.z = pos.z;
        car.yaw = euler.yaw;
        car.vx = postSuspVel.x;
        car.vz = postSuspVel.z;
        car.yawRate = postSuspAng.y;

        if (v.hp > 0 && !rig.delivery && v.driverId === null && !v.coasting && car.speed > 0) {
          const spd = M.hypot(car.vx, car.vz);
          if (spd > 0.01) {
            const keep = Math.max(0, 1 - (subDt * VEHICLE_SIM.parkingDecel) / spd);
            car.vx *= keep;
            car.vz *= keep;
          }
        }

        const offRoad = surface !== 'road' && !duckFloat;
        const baseRoughDrag = surface === 'sand' ? DRIVE.sandDrag : DRIVE.grassDrag;
        const roughDrag = v.kind === 'suv' && (surface === 'sand' || surface === 'grass')
          ? baseRoughDrag * DRIVE.suvOffRoadDragScale
          : baseRoughDrag;
        rig.lastDrive = driveCar(car, rig.input, offRoad, subDt, {
          tune: rig.tune,
          handling: handlingFor(v.kind),
          vehicleGrip: cityGrip(surface, rig.wetness, rig.tune.roadTyres, v.kind),
          roughDrag,
        });

        if (M.hypot(car.vx, car.vz) > DRIVE.gradeFromSpeed && !duckFloat) {
          const slope = reliefSlope(pos.x, pos.z);
          car.vx -= slope.x * DRIVE.gradePull * subDt;
          car.vz -= slope.z * DRIVE.gradePull * subDt;
        }
        if (surface === 'water' && !duckFloat) {
          const keep = M.exp(-DRIVE.waterDrag * subDt);
          car.vx *= keep;
          car.vz *= keep;
        }

        const gripShare = grounded / 4;
        const dvx = (car.vx - postSuspVel.x) * gripShare;
        const dvz = (car.vz - postSuspVel.z) * gripShare;
        const yawAuthority = rig.spinHoldTimer > 0 ? gripShare * 0.25 : gripShare;
        const dYaw = (car.yawRate - postSuspAng.y) * yawAuthority;

        body.applyImpulse({ x: dvx * spec.mass, y: 0, z: dvz * spec.mass }, true);
        body.applyTorqueImpulse({ x: 0, y: dYaw * spec.inertia.y, z: 0 }, true);

        const maxTiltRate = 3.2;
        if (Math.abs(postSuspAng.x) > maxTiltRate || Math.abs(postSuspAng.z) > maxTiltRate) {
          body.setAngvel(
            {
              x: clamp(postSuspAng.x, -maxTiltRate, maxTiltRate),
              y: postSuspAng.y + dYaw,
              z: clamp(postSuspAng.z, -maxTiltRate, maxTiltRate),
            },
            true,
          );
        }

        targetVx = postSuspVel.x + dvx;
        targetVz = postSuspVel.z + dvz;
        targetYawRate = postSuspAng.y + dYaw;

        car.x = savedX;
        car.z = savedZ;
        car.yaw = savedYaw;
        rig.flippedSeconds = 0;
        }
      } else {
        body.setAngularDamping(VEHICLE_PHYS.airAngularDamping);
        rig.lastDrive = COASTING;
        if (grounded === 0) {
          const steerTorque = rig.input.steer * DRIVE.airSteerYawRate * spec.inertia.y * subDt;
          body.applyTorqueImpulse({ x: 0, y: steerTorque, z: 0 }, true);
          const airKeep = M.exp(-DRIVE.airDrag * subDt);
          body.applyImpulse({ x: postSuspVel.x * (airKeep - 1) * spec.mass, y: 0, z: postSuspVel.z * (airKeep - 1) * spec.mass }, true);
          targetVx = postSuspVel.x * airKeep;
          targetVz = postSuspVel.z * airKeep;
        }
        const horizSpeed = M.hypot(postSuspVel.x, postSuspVel.z);
        if (upW.y < VEHICLE_PHYS.selfRightUpY && horizSpeed < VEHICLE_PHYS.selfRightSpeedMax && v.driverId !== null) {
          rig.flippedSeconds += subDt;
          if (rig.flippedSeconds > VEHICLE_PHYS.selfRightDelay) {
            const fwdW = rotateVecByQuat({ x: 0, y: 0, z: 1 }, rot);
            const rightSign = euler.roll >= 0 ? -1 : 1;
            const tMag = rightSign * spec.mass * VEHICLE_PHYS.selfRightTorquePerKg * subDt;
            body.applyTorqueImpulse({ x: fwdW.x * tMag, y: fwdW.y * tMag, z: fwdW.z * tMag }, true);
            body.applyImpulse({ x: 0, y: spec.mass * VEHICLE_PHYS.selfRightHopPerKg * subDt, z: 0 }, true);
          }
        } else {
          rig.flippedSeconds = 0;
        }
      }

      rig.expectedVx = targetVx;
      rig.expectedVz = targetVz;
      rig.expectedYawRate = targetYawRate;
      rig.hasExpected = true;
    }
  }

  function bindPhysics(phys: Physics): void {
    if (boundPhys === phys) return;
    unregisterHook?.();
    rigs.clear();
    activeIds.clear();
    boundPhys = phys;
    unregisterHook = phys.addPreStepHook(stepSubstep);
  }

  return {
    syncBeforeStep(vehicles, currentWorld) {
      const phys = currentWorld.phys;
      if (!phys || phys.disposed) return;
      bindPhysics(phys);
      presentIds.clear();
      for (const v of vehicles) {
        if (!isRapierGroundVehicle(v.kind)) continue;
        presentIds.add(v.id);
        let rig = rigs.get(v.id);
        if (!rig) {
          rig = createRig(phys, v);
        } else {
          rig.vehicle = v;
          if (rig.kind !== v.kind) {
            const nextSpec = vehicleBodySpec(v.kind);
            if (rig.collider.isValid()) phys.world.removeCollider(rig.collider, false);
            rig.spec = nextSpec;
            rig.kind = v.kind;
            rig.collider = buildChassisCollider(phys, rig.body, nextSpec, rig.ragdollIgnored);
            snapBodyFromVehicle(rig, v);
          } else {
            const jumped =
              M.hypot(v.car.x - rig.lastX, v.car.z - rig.lastZ) > VEHICLE_PHYS.teleportPosDist ||
              Math.abs(v.air.y - rig.lastY) > VEHICLE_PHYS.teleportYDist ||
              Math.abs(wrapAngle(v.car.yaw - rig.lastYaw)) > VEHICLE_PHYS.teleportYawRad;
            if (jumped) {
              snapBodyFromVehicle(rig, v);
            } else if (
              v.car.x !== rig.lastX ||
              v.car.z !== rig.lastZ ||
              v.car.vx !== rig.lastVx ||
              v.car.vz !== rig.lastVz ||
              v.car.yawRate !== rig.lastYawRate
            ) {
              const curPos = rig.body.translation();
              const curLv = rig.body.linvel();
              const curAv = rig.body.angvel();
              const extDv = M.hypot(v.car.vx - rig.lastVx, v.car.vz - rig.lastVz);
              rig.body.setTranslation({ x: v.car.x, y: curPos.y, z: v.car.z }, true);
              rig.body.setLinvel({ x: v.car.vx, y: curLv.y, z: v.car.vz }, true);
              rig.body.setAngvel({ x: curAv.x, y: v.car.yawRate, z: curAv.z }, true);
              if (extDv > 0.5) rig.spinHoldTimer = v.driverId === null ? VEHICLE_PHYS.unmannedSlideSeconds : VEHICLE_PHYS.spinHoldSeconds;
              rig.lastX = v.car.x; rig.lastZ = v.car.z; rig.lastVx = v.car.vx; rig.lastVz = v.car.vz; rig.lastYawRate = v.car.yawRate;
            }
          }
          const ignored = phys.isVehicleRagdollIgnored(v.id);
          if (rig.ragdollIgnored !== ignored) {
            rig.ragdollIgnored = ignored;
            rig.collider.setCollisionGroups(ignored ? COLLISION_MASKS.DYNAMIC_VEHICLE_NO_RAGDOLL : COLLISION_MASKS.DYNAMIC_VEHICLE);
          }
        }
        rig.prepared = false;
      }
      for (const rig of Array.from(rigs.values())) {
        if (!presentIds.has(rig.id)) removeRig(phys, rig);
      }
      phys.setDynamicVehicleIds(activeIds);
    },

    prepareVehicle(vehicle, input, currentWorld, dt, wetness, manualDrive, onLaunchFired) {
      const phys = currentWorld.phys;
      if (!phys || phys.disposed || !isRapierGroundVehicle(vehicle.kind)) return false;
      const rig = rigs.get(vehicle.id);
      if (!rig || !rig.body.isValid()) return false;

      const car = vehicle.car;
      const air = vehicle.air;
      car.armorScale = vehicle.tune.armorScale ?? 1;
      if (car.structure) {
        const refSpeed = rig.prevWallContact ? Math.max(car.forwardSpeed, rig.preCrashSpeed) : car.forwardSpeed;
        rig.preCrashSpeed = refSpeed;
        car.structure.speedBefore = refSpeed;
        const preVx = car.vx, preVz = car.vz, preYawRate = car.yawRate;
        stepChassis(car.structure, car.speed, dt, car, world.groundAt(car.x, car.z), true, air.y, world.groundAt);
        if (car.vx !== preVx || car.vz !== preVz) rig.body.setLinvel({ x: car.vx, y: rig.body.linvel().y, z: car.vz }, true);
        if (car.yawRate !== preYawRate) {
          const av = rig.body.angvel();
          rig.body.setAngvel({ x: av.x, y: car.yawRate, z: av.z }, true);
        }
      }
      const wrecked = vehicle.hp <= 0;
      vehicle.empStallTimer = Math.max(0, (vehicle.empStallTimer ?? 0) - dt);
      const empStalled = (vehicle.empStallTimer ?? 0) > 0;
      if (vehicle.driverId !== null) vehicle.coasting = false;
      vehicle.doorHold = wrecked || (car.speed > VEHICLE_SIM.boardSpeedLimit && !vehicle.coasting) || vehicle.driverId !== null
        ? 0 : Math.max(0, vehicle.doorHold - dt);

      const delivery = !wrecked && !empStalled && vehicle.driverId === null && vehicle.reservedBy === null ? vehicle.delivery : undefined;
      const active = delivery !== undefined || (!wrecked && vehicle.driverId !== null) || car.speed > VEHICLE_PHYS.sleepLinearThreshold || air.airborne || !rig.body.isSleeping();

      car.impact = 0;
      car.wallContact = false;
      car.wallNx = 0;
      car.wallNz = 0;
      air.landed = 0;

      const normal: CarInput = delivery ?? (!wrecked && vehicle.driverId !== null
        ? input
        : driverlessInput(vehicle));
      const effective: CarInput = empStalled
        ? { ...normal, throttle: 0, boost: false, brake: Math.max(normal.brake, car.speed > 0.25 ? 0.55 : 0) }
        : normal;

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

      rig.input = driveInput;
      rig.tune = driveTune;
      rig.wetness = wetness;
      rig.activeDrive = active;
      rig.wrecked = wrecked;
      rig.delivery = delivery !== undefined;
      rig.manualGearOverride = mStep ? mStep.overrideGear : null;
      rig.manualRpmOverride = mStep ? mStep.overrideRpm : null;
      rig.manualApplyRpm = Boolean(mStep && (mStep.launchStaging || car.forwardSpeed >= -0.5));
      rig.wasAirborne = air.airborne;
      rig.prevVy = air.vy;
      rig.minAirVy = air.vy;
      rig.impactDvx = 0;
      rig.impactDvz = 0;
      rig.impactDYaw = 0;
      rig.expectedVx = car.vx;
      rig.expectedVz = car.vz;
      rig.expectedYawRate = car.yawRate;
      rig.hasExpected = !active && rig.body.isSleeping();
      rig.prevX = car.x;
      rig.prevY = air.y;
      rig.prevZ = car.z;
      rig.prevYaw = car.yaw;
      rig.prepared = true;

      if (active && rig.body.isSleeping()) rig.body.wakeUp();
      return true;
    },

    finishStep(vehicles, currentWorld, dt) {
      let shattered: Storefront | null = null;
      for (const v of vehicles) {
        const rig = rigs.get(v.id);
        if (!rig || !rig.prepared || !rig.body.isValid()) continue;
        const pos = rig.body.translation();
        const rot = rig.body.rotation();
        const lv = rig.body.linvel();
        const av = rig.body.angvel();
        const euler = quatToEulerYXZ(rot);

        const car = v.car;
        const air = v.air;

        accumulateCollisionDelta(rig, lv, av.y);
        const dv = M.hypot(rig.impactDvx, rig.impactDvz);
        if (dv > VEHICLE_PHYS.impactDetectDelta) {
          const nx = -rig.impactDvx / dv;
          const nz = -rig.impactDvz / dv;
          const bias = clamp(rig.impactDYaw * 0.45, -1, 1);
          car.wallContact = true;
          car.wallNx = nx;
          car.wallNz = nz;
          strikeCar(car, dv, nx, nz, bias);
          rig.spinHoldTimer = VEHICLE_PHYS.spinHoldSeconds;
        }

        car.x = pos.x;
        car.z = pos.z;
        car.yaw = euler.yaw;
        car.vx = lv.x;
        car.vz = lv.z;
        car.yawRate = av.y;

        air.y = pos.y;
        air.vy = lv.y;
        air.pitch = clamp(euler.pitch, -1.55, 1.55);
        air.roll = clamp(euler.roll, -Math.PI, Math.PI);
        air.surface = surfaceAt(currentWorld.malibu, pos.x, pos.z);
        const nowAirborne = rig.groundedWheels === 0;
        if (rig.wasAirborne && !nowAirborne) {
          air.landed = Math.max(0, -Math.min(rig.prevVy, rig.minAirVy));
          if (air.landed > DRIVE.hardLanding) strikeCar(car, air.landed * 0.5, 0, 0);
        }
        air.airborne = nowAirborne;
        air.airSeconds = nowAirborne ? air.airSeconds + dt : 0;
        air.waterSeconds = air.surface === 'water' && !nowAirborne ? air.waterSeconds + dt : 0;
        air.rapierOffsets = [rig.wheelOffsets[0], rig.wheelOffsets[1], rig.wheelOffsets[2], rig.wheelOffsets[3]];

        const sf = strikeStorefrontForCar(car, currentWorld.malibu, rig.prevX, rig.prevZ, rig.prevYaw, rig.prevY, air.y);
        if (sf) {
          shattered = sf;
          rig.body.setLinvel({ x: car.vx, y: lv.y, z: car.vz }, true);
        }
        const preBreakVx = car.vx;
        const preBreakVz = car.vz;
        const propMoved = checkBreakablesForCar(car, currentWorld.malibu, air.y);
        if (propMoved) {
          rig.body.setTranslation({ x: car.x, y: pos.y, z: car.z }, true);
        }
        if (propMoved || car.vx !== preBreakVx || car.vz !== preBreakVz) {
          rig.body.setLinvel({ x: car.vx, y: lv.y, z: car.vz }, true);
        }

        const duckFloat = v.kind === 'duck' && air.surface === 'water';
        const offRoad = air.surface !== 'road' && !duckFloat;
        const hint = Math.abs(car.lateral) < DRIVE.loopReach ? car.trackIndex : null;
        followTrack(car, currentWorld.malibu.loopTrack, hint);
        if (air.airborne) car.drifting = false;
        finishCarStep(car, rig.input, offRoad, rig.lastDrive, dt, !air.airborne && (air.surface !== 'water' || duckFloat), rig.tune);
        if (air.airborne || air.surface === 'sand' || air.surface === 'grass') car.onRoad = false;

        if (rig.manualGearOverride !== null) car.gear = rig.manualGearOverride;
        if (rig.manualRpmOverride !== null && rig.manualApplyRpm) car.rpm = rig.manualRpmOverride;

        rig.prevWallContact = car.wallContact;
        rig.lastX = car.x; rig.lastY = air.y; rig.lastZ = car.z; rig.lastYaw = car.yaw;
        rig.lastVx = car.vx; rig.lastVz = car.vz; rig.lastYawRate = car.yawRate;
      }
      return shattered;
    },

    isDynamic(vehicleId) {
      return activeIds.has(vehicleId);
    },

    dispose() {
      unregisterHook?.();
      unregisterHook = null;
      if (boundPhys && !boundPhys.disposed) {
        for (const rig of Array.from(rigs.values())) removeRig(boundPhys, rig);
        boundPhys.setDynamicVehicleIds(new Set());
      } else {
        rigs.clear();
        activeIds.clear();
      }
      boundPhys = null;
    },
  };
}
