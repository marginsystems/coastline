import * as THREE from 'three';
import type { CarState } from '../../sim/car.ts';
import { clamp, damp, wrapAngle } from '../../sim/math.ts';
import type { PlayerState } from '../../sim/player.ts';
import type { Vehicle } from '../../sim/vehicles.ts';
import type { World } from '../../sim/world.ts';
import { ChaseCamera, chaseViewLabel, type CameraMode, type ChaseView } from './chase-camera.ts';

export const CAM = {
  footBoom: 3.65,
  footAdsBoom: 1.75,
  footShoulder: 0.65,
  footHeight: 1.56,
  crouchHeight: 1.08,
  baseFov: 64,
  sprintFov: 70,
  boomSmooth: 18,
  stepSmooth: 22,
  fovSmooth: 11,
  exitPositionSmooth: 24,
  exitTargetSmooth: 26,
} as const;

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
  kickFov(amount: number): void;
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
    carPose?: { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number },
  ): void;
}

export function createHybridCamera(): HybridCamera {
  const chase = new ChaseCamera();
  const position = new THREE.Vector3(0, 4, -8);
  const target = new THREE.Vector3(0, 1.5, 0);
  const desiredPos = new THREE.Vector3();
  const desiredTarget = new THREE.Vector3();
  let fov: number = CAM.baseFov;
  let fovKick = 0;
  let smoothBoom: number = CAM.footBoom;
  let smoothPivotY = 1.56;
  let smoothSide = 1;
  let initialized = false;
  let wasDriving = false;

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
    kickFov(amount) {
      fovKick = Math.min(4.5, fovKick + amount);
    },
    update(camera, player, vehicle, world, shoulderLeft, ads, adsZoom, lookBehind, freeLookYaw, freeLookPitch, recoilPitch, dt, carPose) {
      const inCar = (player.mode.kind === 'driving' || (player.mode.kind === 'entering-vehicle' && player.mode.phase === 'board')) && vehicle !== null;

      if (inCar && vehicle) {
        if (!wasDriving) {
          chase.setMode('chase', vehicle.car);
          chase.snapAfterRespawn(vehicle.car);
          wasDriving = true;
        }
        chase.lookBack(lookBehind);
        const cx = carPose ? carPose.x : vehicle.car.x;
        const cy = carPose ? carPose.y : vehicle.air.y;
        const cz = carPose ? carPose.z : vehicle.car.z;
        const cyaw = carPose ? carPose.yaw : vehicle.car.yaw;
        chase.update(camera, vehicle.car, cx, cz, cyaw, dt, cy);
        position.copy(camera.position);
        camera.getWorldDirection(desiredTarget);
        target.copy(camera.position).addScaledVector(desiredTarget, 24);
        fov = camera.fov;
        fovKick = 0;
        initialized = true;
        return;
      }

      const exit = player.mode.kind === 'exiting-vehicle' ? player.mode : null;
      const facingYaw = exit && vehicle ? vehicle.car.yaw : player.yaw;
      const viewYaw = wrapAngle(facingYaw + freeLookYaw);
      const viewPitch = clamp(player.pitch + freeLookPitch + recoilPitch, -1.35, 1.35);
      const sinY = Math.sin(viewYaw);
      const cosY = Math.cos(viewYaw);
      const cosP = Math.cos(viewPitch);
      const sinP = Math.sin(viewPitch);
      const targetSide = shoulderLeft ? -1 : 1;
      const eyeH = player.crouched ? CAM.crouchHeight : CAM.footHeight;
      const rawPivotY = (exit?.exitY ?? player.y) + eyeH;

      if (!initialized || wasDriving) {
        smoothPivotY = rawPivotY;
        smoothSide = targetSide;
        smoothBoom = ads ? CAM.footAdsBoom : CAM.footBoom;
      } else {
        smoothPivotY = damp(smoothPivotY, rawPivotY, CAM.stepSmooth, dt);
        smoothSide = damp(smoothSide, targetSide, 14, dt);
      }
      wasDriving = false;

      const pivotX = (exit?.exitX ?? player.x) - cosY * CAM.footShoulder * smoothSide;
      const pivotY = smoothPivotY;
      const pivotZ = (exit?.exitZ ?? player.z) + sinY * CAM.footShoulder * smoothSide;

      const wantBoom = ads ? CAM.footAdsBoom : CAM.footBoom;
      const backX = -sinY * cosP;
      const backY = -sinP;
      const backZ = -cosY * cosP;
      const hitDist = world.shotRayDist({ x: pivotX, y: pivotY, z: pivotZ }, { x: backX, y: backY, z: backZ }, wantBoom);
      const clearBoom = Math.max(0.65, hitDist - 0.18);
      smoothBoom = clearBoom < smoothBoom ? clearBoom : damp(smoothBoom, clearBoom, CAM.boomSmooth, dt);

      desiredPos.set(pivotX + backX * smoothBoom, pivotY + backY * smoothBoom, pivotZ + backZ * smoothBoom);
      const floor = world.groundAt(desiredPos.x, desiredPos.z) + 0.35;
      if (desiredPos.y < floor) desiredPos.y = floor;
      desiredTarget.set(pivotX + sinY * cosP * 28, pivotY + sinP * 28, pivotZ + cosY * cosP * 28);

      fovKick *= Math.exp(-16 * dt);
      const targetFov = (ads ? CAM.baseFov / Math.max(1, adsZoom) : player.sprinting ? CAM.sprintFov : CAM.baseFov) + fovKick;
      fov = damp(fov, targetFov, CAM.fovSmooth, dt);

      if (!initialized || (!exit && player.mode.kind !== 'entering-vehicle')) {
        position.copy(desiredPos);
        target.copy(desiredTarget);
        initialized = true;
      } else {
        position.lerp(desiredPos, 1 - Math.exp(-(exit ? CAM.exitPositionSmooth : 9) * dt));
        target.lerp(desiredTarget, 1 - Math.exp(-(exit ? CAM.exitTargetSmooth : 12) * dt));
      }
      camera.position.copy(position);
      camera.lookAt(target);
      if (Math.abs(camera.fov - fov) > 0.04) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    },
  };
}
