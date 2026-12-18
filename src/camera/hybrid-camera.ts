import { gradeAlong } from '../../sim/world/relief.ts';
import { createCrashShot } from './crash-shot.ts';
import { EJECT } from '../../sim/ejection.ts';
import { roofOverheadAt } from '../../sim/world/roof-cover.ts';
import { WARD } from '../../sim/world/hospital.ts';
import * as THREE from 'three';
import { VEHICLES } from '../../sim/world/vehicle-contact.ts';
import type { CarState } from '../../sim/car.ts';
import type { KillCamPose } from '../../sim/death-recap.ts';
import { FOOT_VIEW, footViewPivot } from '../../sim/foot-view.ts';
import { clamp, damp, lerp, smoothstep, wrapAngle } from '../../sim/math.ts';
import type { PlayerState } from '../../sim/player.ts';
import type { Vehicle } from '../../sim/vehicles.ts';
import { isPlayerVehicleId } from '../../sim/vehicle-catalog.ts';
import type { Vec3 } from '../../sim/vec.ts';
import { WORLD_PHYS, type World } from '../../sim/world.ts';
import { motionSpring } from '../motion-spring.ts';
import { ChaseCamera, chaseViewLabel, type CameraMode, type ChaseView } from './chase-camera.ts';

export const CAM = {
  baseFov: 64,
  wakeYaw: -2.2, wakePitch: -0.28, wakeEye: 0.85, wakeDistance: 2.68,
  orbitStart: 0.29, orbitEnd: 0.97, wakeCentre: -0.65,
  sprintFov: 68,
  runningBoom: 0.24, runStart: 2.75, runFull: 6.8,
  boomSmooth: 18,
  aimHz: 5.3, benchDrop: 0.38,
  aimPivotRate: 42,
  aimRollShare: 0.14,
  aimDamping: 0.9,
  rollGain: 0.13,
  rollHz: 6,
  rollDamping: 0.58,
  rollLimit: 0.032,
  flinchRollBase: 0.16,
  flinchRollPerDamage: 0.0045,
  flinchRollMax: 0.42,
  flinchTraumaBase: 0.14,
  flinchTraumaPerDamage: 0.0055,
  flinchTraumaMax: 0.48,
  flinchShieldBreakBonus: 0.18,
  flinchFovBase: 0.65,
  flinchFovPerDamage: 0.028,
  flinchFovMax: 2.2,
  flinchDriveShakeScale: 0.75,
  flinchSideDeadzone: 0.15,
  stepSmooth: 22,
  fovSmooth: 11,
  boardHandoffSeconds: 0.64,
  approachYawSmooth: 3.8,
  approachViewAngle: 0.72,
  boardingEye: 0.99,
  boardingBoom: 4.18,
  boardingPitch: -0.2,
  boardingSky: 0.105, roofMargin: 0.24, orbitSlope: 0.44, orbitFollow: 12, orbitRaise: 15,
  transitionRate: 9,
  standHold: 0.085,
  exitPositionSmooth: 24,
  exitTargetSmooth: 26,
  footShakeMetres: 0.32,
  footShakeDecay: 2.2,
  deathPitch: -0.4,
  deathEyeHeight: 0.65,
  deathBoom: 4.7,
  deathSmooth: 8,
  floorClearance: 0.35,
  bailBlendSeconds: 0.9,
} as const;

export function cameraFloorHeight(
  world: Pick<World, 'groundAt' | 'surfaceAt'> & Partial<Pick<World, 'groundBelow'>>,
  x: number,
  z: number,
  maxY?: number,
): number {
  const below = maxY !== undefined ? world.groundBelow?.(x, maxY, z, 8) : null;
  const ground = below ?? world.groundAt(x, z);
  const surface = world.surfaceAt(x, z) === 'water' ? Math.max(ground, WORLD_PHYS.seaLevel) : ground;
  return surface + CAM.floorClearance;
}

export interface DamageFlinchSample {
  readonly rollImpulse: number;
  readonly trauma: number;
  readonly fovKick: number;
}

export function computeDamageFlinch(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  fromX: number | undefined,
  fromZ: number | undefined,
  damage: number,
  shieldBroken: boolean,
  fallbackSide = 1,
): DamageFlinchSample {
  const safeDamage = Number.isFinite(damage) && damage > 0 ? damage : 0;
  if (safeDamage <= 0 && !shieldBroken) {
    return { rollImpulse: 0, trauma: 0, fovKick: 0 };
  }
  const bonus = shieldBroken ? CAM.flinchShieldBreakBonus : 0;
  const trauma = clamp(CAM.flinchTraumaBase + safeDamage * CAM.flinchTraumaPerDamage + bonus, 0, CAM.flinchTraumaMax);
  const fovKick = clamp(CAM.flinchFovBase + safeDamage * CAM.flinchFovPerDamage + (shieldBroken ? 0.6 : 0), 0, CAM.flinchFovMax);
  const rollMag = clamp(CAM.flinchRollBase + safeDamage * CAM.flinchRollPerDamage + bonus * 0.6, 0, CAM.flinchRollMax);
  let sideDir = fallbackSide >= 0 ? 1 : -1;
  if (fromX !== undefined && fromZ !== undefined && Number.isFinite(fromX) && Number.isFinite(fromZ)) {
    const dx = fromX - playerX;
    const dz = fromZ - playerZ;
    const dist = Math.hypot(dx, dz);
    if (dist > 1e-4) {
      const rightX = -Math.cos(playerYaw);
      const rightZ = Math.sin(playerYaw);
      const rightDot = (dx * rightX + dz * rightZ) / dist;
      if (Math.abs(rightDot) >= CAM.flinchSideDeadzone) {
        sideDir = rightDot > 0 ? 1 : -1;
      }
    }
  }
  return { rollImpulse: sideDir * rollMag, trauma, fovKick };
}

export { chaseViewLabel };

export interface HybridCamera {
  readonly position: THREE.Vector3;
  readonly target: THREE.Vector3;
  setConfine(fn: (position: THREE.Vector3) => number): void;
  setDriveMode(mode: CameraMode, car: CarState): void;
  cycleDriveView(): ChaseView;
  snapCar(car: CarState): void;
  turnDrive(pixelsX: number, pixelsY: number): void;
  shakeCar(amount: number): void;
  setArrival(enabled: boolean): void;
  setShakeScale(scale: number): void;
  setFovOffset(degrees: number): void;
  shake(amount: number): void;
  kickFov(amount: number): void;
  flinch?(
    fromX: number | undefined,
    fromZ: number | undefined,
    playerX: number,
    playerZ: number,
    playerYaw: number,
    damage: number,
    shieldBroken: boolean,
  ): void;
  update(
    camera: THREE.PerspectiveCamera,
    player: PlayerState,
    vehicle: Vehicle | null,
    world: World,
    shoulderLeft: boolean,
    ads: boolean,
    adsZoom: number,
    lookBehind: boolean,
    freeLookYaw: number,
    freeLookPitch: number,
    recoilPitch: number,
    dt: number,
    carPose?: Vec3 & { readonly yaw: number; readonly hoodMount?: Vec3 },
    killCamPose?: KillCamPose | null,
  ): void;
}

export function createHybridCamera(): HybridCamera {
  const chase = new ChaseCamera();
  let arrival = false;
  const position = new THREE.Vector3(0, 4, -8);
  const target = new THREE.Vector3(0, 1.5, 0);
  const crashShot = createCrashShot();
  const desiredPos = new THREE.Vector3();
  const desiredTarget = new THREE.Vector3();
  let fov: number = CAM.baseFov;
  let fovOffset = 0;
  let shakeScale = 1;
  let fovKick = 0;
  const roll = motionSpring(), zoom = motionSpring(FOOT_VIEW.boom);
  let side = 1;
  let smoothBoom: number = FOOT_VIEW.boom;
  let smoothPivotY: number = FOOT_VIEW.eyeHeight;
  let smoothSide = 1;
  let deathBlend = 0;
  let initialized = false;
  let wasDriving = false;
  let roofBlend = 0;
  let boardingYaw = 0, framing = 0, standHold = 0;
  let wasGuided = false;
  let handoff = 0;
  let bail = 0;
  const bailPos = new THREE.Vector3();
  const bailTarget = new THREE.Vector3();
  const bailAt = new THREE.Vector3();
  const lastDriveAt = new THREE.Vector3();
  const lastFootPosition = new THREE.Vector3();
  const lastFootRotation = new THREE.Quaternion();
  let footTrauma = 0;
  let shakeClock = 0;

  return {
    position,
    target,
    setConfine(fn) {
      chase.confine = fn;
    },
    setDriveMode(mode, car) {
      chase.setMode(mode, car);
    },
    cycleDriveView() {
      return chase.cycleView();
    },
    snapCar(car) {
      chase.snapAfterRespawn(car);
    },
    turnDrive(pixelsX, pixelsY) {
      chase.turn(pixelsX, pixelsY);
    },
    shakeCar(amount) {
      chase.shake(amount);
    },
    setArrival(enabled) { arrival = enabled; },
    setShakeScale(scale) {
      shakeScale = scale;
      chase.setShakeScale(scale);
      if (scale === 0) {
        footTrauma = 0;
        roll.reset();
      }
    },
    setFovOffset(degrees) {
      fovOffset = degrees;
      chase.setFovOffset(degrees);
    },
    shake(amount) {
      chase.shake(amount);
      footTrauma = Math.min(1, footTrauma + amount * shakeScale);
    },
    kickFov(amount) {
      roll.kick(side * amount * CAM.rollGain * shakeScale);
      side *= -1;
      fovKick = Math.min(4.5, fovKick + amount);
    },
    flinch(fromX, fromZ, playerX, playerZ, playerYaw, damage, shieldBroken) {
      if (shakeScale <= 0) return;
      const sample = computeDamageFlinch(playerX, playerZ, playerYaw, fromX, fromZ, damage, shieldBroken, side);
      side *= -1;
      if (wasDriving) {
        chase.shake(sample.trauma * CAM.flinchDriveShakeScale);
        return;
      }
      roll.kick(sample.rollImpulse * shakeScale);
      footTrauma = Math.min(1, footTrauma + sample.trauma * shakeScale);
      fovKick = Math.min(4.5, fovKick + sample.fovKick * shakeScale);
    },
    update(camera, player, vehicle, world, shoulderLeft, ads, adsZoom, lookBehind, freeLookYaw, freeLookPitch, recoilPitch, dt, carPose, killCamPose) {
      footTrauma = Math.max(0, footTrauma - CAM.footShakeDecay * dt);
      if (killCamPose && killCamPose.active && !player.alive) {
        wasDriving = false;
        wasGuided = false;
        deathBlend = 1;
        desiredTarget.set(killCamPose.target.x, killCamPose.target.y, killCamPose.target.z);
        const dx = killCamPose.eye.x - killCamPose.target.x;
        const dy = killCamPose.eye.y - killCamPose.target.y;
        const dz = killCamPose.eye.z - killCamPose.target.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist > 0.05) {
          const rayHit = world.shotRayDist(
            { x: killCamPose.target.x, y: killCamPose.target.y, z: killCamPose.target.z },
            { x: dx / dist, y: dy / dist, z: dz / dist },
            dist,
          );
          const clearDist = Math.max(0, Math.min(dist, rayHit - FOOT_VIEW.rearClearance));
          desiredPos.set(
            killCamPose.target.x + (dx / dist) * clearDist,
            killCamPose.target.y + (dy / dist) * clearDist,
            killCamPose.target.z + (dz / dist) * clearDist,
          );
        } else {
          desiredPos.set(killCamPose.eye.x, killCamPose.eye.y, killCamPose.eye.z);
        }
        desiredPos.y = Math.max(desiredPos.y, cameraFloorHeight(world, desiredPos.x, desiredPos.z));
        position.copy(desiredPos);
        target.copy(desiredTarget);
        initialized = true;
        camera.position.copy(position);
        camera.lookAt(target);
        fov = killCamPose.fov;
        const lens = fov + fovOffset;
        if (Math.abs(camera.fov - lens) > 0) {
          camera.fov = lens;
          camera.updateProjectionMatrix();
        }
        return;
      }
      const entry = player.mode.kind === 'entering-vehicle' ? player.mode : null;
      const inCar = player.mode.kind === 'driving' && vehicle !== null;

      if (inCar && vehicle) {
        if (!wasDriving) {
          handoff = wasGuided ? CAM.boardHandoffSeconds : 0;
          lastFootPosition.copy(position);
          lastFootRotation.copy(camera.quaternion);
          wasGuided = false;
          framing = 0;
          chase.setMode('chase', vehicle.car);
          chase.snapAfterRespawn(vehicle.car);
          if (!initialized && arrival && shakeScale > 0) chase.arrival();
          wasDriving = true;
        }
        chase.lookBack(lookBehind);
        const cx = carPose ? carPose.x : vehicle.car.x;
        const cy = carPose ? carPose.y : vehicle.air.y;
        const cz = carPose ? carPose.z : vehicle.car.z;
        const cyaw = carPose ? carPose.yaw : vehicle.car.yaw;
        chase.update(camera, vehicle.car, cx, cz, cyaw, dt, cy, isPlayerVehicleId(vehicle.kind) ? carPose?.hoodMount : undefined, vehicle.kind);
        camera.getWorldDirection(desiredTarget);
        camera.rotateX(Math.atan(gradeAlong(cx, cz, desiredTarget.x, desiredTarget.z)));
        camera.updateMatrixWorld();
        if (handoff > 0) {
          handoff = Math.max(0, handoff - dt);
          const t = handoff / CAM.boardHandoffSeconds;
          const weight = t * t * (3 - 2 * t);
          camera.position.lerp(lastFootPosition, weight);
          camera.quaternion.slerp(lastFootRotation, weight);
          camera.fov = lerp(camera.fov, fov + fovOffset, weight);
          camera.updateProjectionMatrix();
          camera.updateMatrixWorld();
        }
        position.copy(camera.position);
        camera.getWorldDirection(desiredTarget);
        target.copy(camera.position).addScaledVector(desiredTarget, 24);
        lastDriveAt.set(player.x, player.y, player.z);
        fov = camera.fov - fovOffset;
        fovKick = 0;
        roll.reset();
        initialized = true;
        return;
      }

      const exit = player.mode.kind === 'exiting-vehicle' ? player.mode : null;
      if (entry && vehicle) {
        if (!wasGuided) boardingYaw = entry.startYaw;
        const orbiting = Math.abs(freeLookYaw) + Math.abs(freeLookPitch) > 0.001;
        const desiredYaw = orbiting ? boardingYaw : vehicle.car.yaw - entry.side * CAM.approachViewAngle;
        boardingYaw = wrapAngle(boardingYaw + damp(0, wrapAngle(desiredYaw - boardingYaw), CAM.approachYawSmooth, dt));
      }
      const bench = player.mode.kind === 'bench' ? player.mode : null;
      const facingYaw = bench ? bench.look : entry ? boardingYaw : exit && vehicle ? vehicle.car.yaw : player.yaw;
      wasGuided = entry !== null;
      const fall = player.ragdoll;
      const down = fall && !fall.ejected ? 1 - smoothstep(0, EJECT.restore, fall.timer) : 1;
      const wake = 1 - smoothstep(CAM.orbitStart, CAM.orbitEnd, 1 - player.recovery / WARD.seconds);
      const viewYaw = wrapAngle(facingYaw + freeLookYaw + wake * CAM.wakeYaw);
      const respawned = player.alive && deathBlend > 0;
      deathBlend = player.alive ? 0 : damp(deathBlend, 1, CAM.deathSmooth, dt);
      const aimPitch = lerp(clamp(player.pitch + freeLookPitch + recoilPitch, -1.35, 1.35), EJECT.cameraPitch, fall ? 1 - down : 0);
      standHold = exit ? CAM.standHold : Math.max(0, standHold - dt);
      framing = standHold > 0 ? 1 : damp(framing, entry ? 1 : 0, CAM.transitionRate, dt);
      const sinY = Math.sin(viewYaw);
      const cosY = Math.cos(viewYaw);
      const atDoor = entry?.phase === 'board' ? entry : null;
      const anchorX = atDoor?.doorX ?? player.x, anchorZ = atDoor?.doorZ ?? player.z;
      let overRoof = 0;
      if (entry && vehicle) {
        const dx = anchorX - vehicle.car.x, dz = anchorZ - vehicle.car.z;
        const toward = (sinY * dx + cosY * dz) / Math.max(0.01, Math.hypot(dx, dz));
        overRoof = smoothstep(-0.25, 0.44, toward);
      }
      roofBlend = entry ? damp(roofBlend, overRoof, CAM.orbitRaise, dt) : 0;
      const manualPitch = Math.min(CAM.boardingSky, CAM.boardingPitch + (entry ? freeLookPitch : 0));
      const boardPitch = lerp(manualPitch, Math.min(manualPitch, -CAM.orbitSlope), roofBlend);
      const viewPitch = lerp(lerp(lerp(aimPitch, boardPitch, framing), CAM.deathPitch, deathBlend), CAM.wakePitch, wake);
      const cosP = Math.cos(viewPitch);
      const sinP = Math.sin(viewPitch);
      const targetSide = entry ? 0 : lerp(shoulderLeft ? -1 : 1, 0, Math.max(wake, deathBlend));
      const standingEye = player.crouched ? FOOT_VIEW.crouchEyeHeight : FOOT_VIEW.eyeHeight;
      const roof = entry && vehicle ? vehicle.air.y - player.y + VEHICLES[vehicle.kind].height + CAM.roofMargin : CAM.boardingEye;
      const boardHeight = lerp(CAM.boardingEye, Math.max(CAM.boardingEye, roof), roofBlend);
      const eyeH = lerp(lerp(standingEye, boardHeight, framing), CAM.deathEyeHeight, deathBlend);
      const rawPivotY = (exit?.exitY ?? player.y) - (bench?.progress ?? 0) * CAM.benchDrop + lerp(lerp(eyeH, CAM.wakeEye, wake), EJECT.cameraHeight, fall ? 1 - down : 0);
      const aiming = !bench && !fall && ads && player.alive && !entry && !exit;
      const running = player.mode.kind === 'on-foot' && !fall && !player.crouched && player.alive
        ? smoothstep(CAM.runStart, CAM.runFull, Math.hypot(player.vx, player.vz)) : 0;
      const wantBoom = lerp(lerp(aiming ? FOOT_VIEW.adsBoom : lerp(FOOT_VIEW.boom + running * CAM.runningBoom, CAM.boardingBoom, framing), CAM.deathBoom, deathBlend), CAM.wakeDistance, wake);

      if (initialized && wasDriving && fall && !fall.ejected) {
        bail = CAM.bailBlendSeconds;
        bailPos.copy(position).sub(lastDriveAt);
        bailTarget.copy(target).sub(lastDriveAt);
      } else if (!fall) bail = 0;
      if (!initialized || wasDriving || respawned) {
        smoothPivotY = rawPivotY;
        smoothSide = targetSide;
        smoothBoom = wantBoom;
        zoom.reset(wantBoom);
      } else {
        smoothPivotY = damp(smoothPivotY, rawPivotY, aiming ? CAM.aimPivotRate : CAM.stepSmooth, dt);
        smoothSide = damp(smoothSide, targetSide, aiming ? CAM.aimPivotRate : 14, dt);
      }
      wasDriving = false;

      const eye = { x: exit?.exitX ?? anchorX, y: smoothPivotY, z: exit?.exitZ ?? anchorZ + CAM.wakeCentre * wake };
      const { x: pivotX, y: pivotY, z: pivotZ } = footViewPivot(world, eye, sinY, cosY, smoothSide);

      const backX = -sinY * cosP;
      const backY = -sinP;
      const backZ = -cosY * cosP;
      const zoomed = zoom.step(wantBoom, CAM.aimHz, CAM.aimDamping, dt);
      const rayStart = { x: pivotX, y: pivotY, z: pivotZ }, rayDir = { x: backX, y: backY, z: backZ };
      const hitDist = (fall || entry) && world.phys ? world.phys.ray(rayStart, rayDir, zoomed, true)?.t ?? zoomed
        : world.shotRayDist(rayStart, rayDir, zoomed);
      const clearBoom = Math.max(0, hitDist - FOOT_VIEW.rearClearance);
      smoothBoom = clearBoom < smoothBoom ? clearBoom : damp(smoothBoom, clearBoom, CAM.boomSmooth, dt);

      desiredPos.set(pivotX + backX * smoothBoom, pivotY + backY * smoothBoom, pivotZ + backZ * smoothBoom);
      desiredTarget.set(pivotX + sinY * cosP * 28, pivotY + sinP * 28, pivotZ + cosY * cosP * 28);
      if (entry) desiredTarget.set(pivotX, pivotY, pivotZ);

      const shot = crashShot(player, world, desiredPos, desiredTarget, dt);
      const floorY = cameraFloorHeight(world, desiredPos.x, desiredPos.z, pivotY);
      const ceilingY = roofOverheadAt(world.malibu, desiredPos.x, pivotY, desiredPos.z);
      desiredPos.y = Math.max(desiredPos.y, floorY);
      if (ceilingY !== null && desiredPos.y > ceilingY - 0.28) {
        desiredPos.y = Math.max(floorY, ceilingY - 0.28);
      }
      fovKick *= Math.exp(-16 * dt);
      const targetFov = (aiming ? CAM.baseFov / Math.max(1, adsZoom) : player.sprinting && player.alive ? CAM.sprintFov : CAM.baseFov) + fovKick;
      fov = damp(fov, targetFov, CAM.fovSmooth, dt);

      if (!initialized || (!exit && player.mode.kind !== 'entering-vehicle')) {
        position.copy(desiredPos);
        target.copy(desiredTarget);
        if (bail > 0) {
          const hold = smoothstep(0, 1, bail / CAM.bailBlendSeconds);
          position.lerp(bailAt.set(player.x, player.y, player.z).add(bailPos), hold);
          target.lerp(bailAt.set(player.x, player.y, player.z).add(bailTarget), hold);
          bail = Math.max(0, bail - dt);
        }
        initialized = true;
      } else {
        position.lerp(desiredPos, 1 - Math.exp(-(exit ? CAM.exitPositionSmooth : CAM.orbitFollow) * dt));
        if (entry) target.copy(desiredTarget);
        else target.lerp(desiredTarget, 1 - Math.exp(-CAM.exitTargetSmooth * dt));
      }
      shakeClock += dt;
      const jolt = footTrauma * footTrauma * CAM.footShakeMetres * (1 - (shot?.weight ?? 0));
      camera.position.set(position.x + Math.sin(shakeClock * 59) * jolt, position.y + Math.sin(shakeClock * 47 + 1.3) * jolt, position.z + Math.sin(shakeClock * 53 + 2.1) * jolt);
      camera.lookAt(target);
      camera.rotateZ(clamp(roll.step(0, CAM.rollHz, CAM.rollDamping, dt), -CAM.rollLimit, CAM.rollLimit) * (aiming ? CAM.aimRollShare : 1));
      if (shot) camera.rotateZ(shot.bank * shakeScale);
      const lens = (shot ? lerp(fov, shot.fov, shot.weight) : fov) + fovOffset;
      if (Math.abs(camera.fov - lens) > (shot ? 0 : 0.04)) {
        camera.fov = lens;
        camera.updateProjectionMatrix();
      }
    },
  };
}
