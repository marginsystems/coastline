import * as THREE from 'three';
import { BOARDING, boardProgress, eased } from '../../sim/boarding.ts';
import { clamp, lerp, smoothstep } from '../../sim/math.ts';
import type { PlayerMode } from '../../sim/player.ts';
import { vehicleSeatLayout } from '../../sim/vehicle-catalog.ts';
import { CABIN, type CabinVehicle } from './cabin-pose.ts';
import { legOf, soleSurface, type GroundProbe } from './foot-plant.ts';
import { ballBone, FOOT_SIDES, type FootSide } from './gait.ts';
import { parentWorldQuaternionInverse, twoBoneIK, type ArmsBySide, type LimbBones } from './ik.ts';

export type CarLocalClipName =
  | 'car_enter_driver'
  | 'car_exit_driver'
  | 'car_enter_passenger'
  | 'car_exit_passenger';

const MOCAP = {
  enterStartClosedX: 1.36,
  enterStartClosedZ: -0.14,
  enterStartOpenX: 1.01,
  enterStartOpenZ: -0.08,
  enterOpenPhase: 0.22,
  exitEndX: 1.44,
  exitEndZ: -0.05,
  seatedHipY: 0.79,
  enterSeatFrom: 0.34,
  enterSeatTo: 0.72,
  exitSeatFrom: 0.38,
  exitSeatTo: 0.76,
  enterWarpEnd: 0.58,
  exitWarpStart: 0.42,
  exitWarpEnd: 0.96,
  cabinOutMin: 0.34,
  cabinOutMax: 0.58,
  plantedLiftBand: 0.048,
  maxGroundDelta: 0.48,
  probeLift: 0.55,
  toeReach: 0.088,
  heelReach: 0.068,
  soleClearance: 0.004,
  poleReach: 0.5,
  ikSkipSq: 1e-6,
  enterWheelFrom: 0.86,
  exitWheelTo: 0.12,
  enterPedalFrom: 0.82,
  exitPedalTo: 0.14,
  floorboardMargin: 0.015,
  maxReachRatio: 0.985,
} as const;

export function carLocalClipName(mode: PlayerMode, passenger: boolean): CarLocalClipName | null {
  if (mode.kind === 'entering-vehicle' && mode.phase === 'board') {
    return mode.side < 0 ? 'car_enter_passenger' : 'car_enter_driver';
  }
  if (mode.kind === 'exiting-vehicle') {
    return passenger ? 'car_exit_passenger' : 'car_exit_driver';
  }
  return null;
}

export function carLocalClipPhase(mode: PlayerMode): number {
  if (mode.kind === 'entering-vehicle' && mode.phase === 'board') {
    const bp = clamp(boardProgress(mode), 0, 1);
    if (bp <= 0.12) return (bp / 0.12) * 0.06;
    if (bp <= 0.36) return 0.06 + ((bp - 0.12) / 0.24) * 0.16;
    if (bp <= 0.74) return 0.22 + ((bp - 0.36) / 0.38) * 0.38;
    if (bp <= 0.95) return 0.6 + ((bp - 0.74) / 0.21) * 0.28;
    return 0.88 + ((bp - 0.95) / 0.05) * 0.12;
  }
  if (mode.kind === 'exiting-vehicle') {
    return clamp(mode.progress, 0, 1);
  }
  return 0;
}

export function carLocalSeatSide(mode: PlayerMode, passenger: boolean): number {
  const seat = passenger ? -1 : 1;
  if (mode.kind !== 'entering-vehicle' || mode.side === seat) return seat;
  return lerp(mode.side, seat, eased(mode.cross));
}

export function carLocalSeatedFit(mode: PlayerMode): number {
  const u = carLocalClipPhase(mode);
  if (mode.kind === 'entering-vehicle' && mode.phase === 'board') {
    return eased((u - MOCAP.enterSeatFrom) / (MOCAP.enterSeatTo - MOCAP.enterSeatFrom));
  }
  if (mode.kind === 'exiting-vehicle') {
    return 1 - eased((u - MOCAP.exitSeatFrom) / (MOCAP.exitSeatTo - MOCAP.exitSeatFrom));
  }
  return 0;
}

export function canUseCarLocalBoarding(
  mode: PlayerMode,
  vehicle: CabinVehicle | undefined,
  passenger: boolean,
  hasClip: (name: string) => boolean,
): boolean {
  if (!vehicle || !('vehicleId' in mode) || vehicle.id !== mode.vehicleId) return false;
  if (vehicleSeatLayout(vehicle.kind).centered) return false;
  const clip = carLocalClipName(mode, passenger);
  if (!clip || !hasClip(clip)) return false;
  if (mode.kind === 'exiting-vehicle') {
    const doorSide = passenger ? -1 : 1;
    const lateral = (mode.exitX - vehicle.car.x) * Math.cos(vehicle.car.yaw)
      - (mode.exitZ - vehicle.car.z) * Math.sin(vehicle.car.yaw);
    if (doorSide * lateral < BOARDING.exitDriverSideMinLateral) return false;
    if (Math.abs(mode.exitY - vehicle.air.y) > BOARDING.exitRoofHeightDelta) return false;
  }
  return true;
}

interface FootMetrics {
  readonly side: FootSide;
  readonly leg: LimbBones;
  readonly ball: THREE.Object3D;
  readonly restQ: THREE.Quaternion;
  readonly restLift: number;
  readonly ballRestLift: number;
  readonly toeLocalFwd: THREE.Vector3;
  readonly heelLocalBack: THREE.Vector3;
  readonly reach: number;
}

export function createCarLocalBoarding(model: THREE.Object3D) {
  const parentRoot = model.parent;
  const baseY = parentRoot ? parentRoot.getWorldPosition(new THREE.Vector3()).y : 0;
  const feet: FootMetrics[] = FOOT_SIDES.map((side) => {
    const leg = legOf(model, side);
    const hip = leg.upper.getWorldPosition(new THREE.Vector3());
    const knee = leg.lower.getWorldPosition(new THREE.Vector3());
    const ankle = leg.end.getWorldPosition(new THREE.Vector3());
    const ball = ballBone(model, side);
    const ballPos = ball.getWorldPosition(new THREE.Vector3());
    const restQ = leg.end.getWorldQuaternion(new THREE.Quaternion());
    const ballRestQ = ball.getWorldQuaternion(new THREE.Quaternion());
    return {
      side,
      leg,
      ball,
      restQ,
      restLift: Math.max(0.06, ankle.y - baseY),
      ballRestLift: Math.max(0.015, ballPos.y - baseY),
      toeLocalFwd: new THREE.Vector3(0, 0, 1).applyQuaternion(ballRestQ.clone().invert()),
      heelLocalBack: new THREE.Vector3(0, 0, -1).applyQuaternion(restQ.clone().invert()),
      reach: (hip.distanceTo(knee) + knee.distanceTo(ankle)) * MOCAP.maxReachRatio,
    };
  });

  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const carQuat = new THREE.Quaternion();
  const yawQuat = new THREE.Quaternion();
  const rootQuat = new THREE.Quaternion();
  const invYawQuat = new THREE.Quaternion();
  const ankleQ = new THREE.Quaternion();
  const ballQ = new THREE.Quaternion();
  const soleQ = new THREE.Quaternion();
  const parentInv = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const carOrigin = new THREE.Vector3();
  const seatWorld = new THREE.Vector3();
  const actualLocal = new THREE.Vector3();
  const warpVec = new THREE.Vector3();
  const carLeft = new THREE.Vector3();
  const carFwd = new THREE.Vector3();
  const hipPos = new THREE.Vector3();
  const kneePos = new THREE.Vector3();
  const anklePos = new THREE.Vector3();
  const ballPos = new THREE.Vector3();
  const dirVec = new THREE.Vector3();
  const target = new THREE.Vector3();
  const pedal = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const pole = new THREE.Vector3();
  const seatedPole = new THREE.Vector3();
  const handPos = new THREE.Vector3();
  const shoulderPos = new THREE.Vector3();
  const elbowPos = new THREE.Vector3();
  const rawAnkleY = { L: 0, R: 0 };
  const rawLift = { L: 0, R: 0 };
  const outWeight = { L: 0, R: 0 };
  const groundAtFoot = { L: 0, R: 0 };

  function soleLiftFor(
    f: FootMetrics,
    ay: number,
    aq: THREE.Quaternion,
    by: number,
    bq: THREE.Quaternion,
    scale: number,
  ): number {
    const restAnkle = f.restLift * scale;
    const ballLift = ay - (by - f.ballRestLift * scale);
    dirVec.copy(f.toeLocalFwd).applyQuaternion(bq);
    const tipY = by + dirVec.y * MOCAP.toeReach * scale;
    const tipLift = ay - (tipY - f.ballRestLift * scale);
    dirVec.copy(f.heelLocalBack).applyQuaternion(aq);
    const heelDrop = Math.max(0, -dirVec.y * MOCAP.heelReach * scale);
    return Math.max(restAnkle + heelDrop, ballLift, tipLift);
  }

  return (
    root: THREE.Object3D,
    mode: PlayerMode,
    vehicle: CabinVehicle,
    hips: THREE.Bone | null,
    arms: ArmsBySide | null,
    steer: number,
    ground: GroundProbe | null,
    passenger = false,
  ) => {
    if (!hips || (mode.kind !== 'entering-vehicle' && mode.kind !== 'exiting-vehicle')) return;
    const entering = mode.kind === 'entering-vehicle';
    const car = vehicle.car;
    const seatLayout = vehicleSeatLayout(vehicle.kind);
    const doorSide = entering ? mode.side : passenger ? -1 : 1;
    const seat = passenger ? -1 : 1;
    const seatNow = carLocalSeatSide(mode, passenger);
    const u = carLocalClipPhase(mode);
    const seatedFit = carLocalSeatedFit(mode);
    const rigScale = root.scale.y;

    carOrigin.set(car.x, vehicle.air.y, car.z);
    euler.set(vehicle.air.pitch ?? 0, car.yaw, vehicle.air.roll ?? 0, 'YXZ');
    carQuat.setFromEuler(euler);
    yawQuat.setFromAxisAngle(yAxis, car.yaw);
    invYawQuat.copy(yawQuat).invert();
    rootQuat.copy(yawQuat).slerp(carQuat, seatedFit);
    carLeft.set(1, 0, 0).applyQuaternion(yawQuat);
    carFwd.set(0, 0, 1).applyQuaternion(yawQuat);

    seatWorld.set(seatNow * seatLayout.seatX, 0, seatLayout.hipZ).applyQuaternion(carQuat).add(carOrigin);

    const anchorX = entering ? mode.doorX : mode.exitX;
    const anchorY = entering ? mode.doorY : mode.exitY;
    const anchorZ = entering ? mode.doorZ : mode.exitZ;
    actualLocal.set(anchorX - seatWorld.x, 0, anchorZ - seatWorld.z).applyQuaternion(invYawQuat);
    if (entering) {
      const openStart = mode.open ? MOCAP.enterOpenPhase : 0;
      const clipX = doorSide * (mode.open ? MOCAP.enterStartOpenX : MOCAP.enterStartClosedX);
      const clipZ = mode.open ? MOCAP.enterStartOpenZ : MOCAP.enterStartClosedZ;
      const warpW = 1 - eased((u - openStart) / Math.max(0.15, MOCAP.enterWarpEnd - openStart));
      warpVec.set((actualLocal.x - clipX) * warpW, 0, (actualLocal.z - clipZ) * warpW).applyQuaternion(yawQuat);
    } else {
      const clipX = doorSide * MOCAP.exitEndX;
      const clipZ = MOCAP.exitEndZ;
      const warpW = eased((u - MOCAP.exitWarpStart) / (MOCAP.exitWarpEnd - MOCAP.exitWarpStart));
      warpVec.set((actualLocal.x - clipX) * warpW, 0, (actualLocal.z - clipZ) * warpW).applyQuaternion(yawQuat);
    }

    root.position.copy(seatWorld).add(warpVec);
    root.quaternion.copy(rootQuat);
    root.updateMatrixWorld(true);

    const anchorFloor = ground
      ? (ground(anchorX, seatWorld.y + MOCAP.probeLift, anchorZ) ?? anchorY)
      : anchorY;
    let weightSum = 0;
    let weightedFloor = 0;
    const footSupportW = { L: 0, R: 0 };
    for (const f of feet) {
      f.leg.end.getWorldPosition(anklePos);
      f.leg.end.getWorldQuaternion(ankleQ);
      const outCoord = doorSide * ((anklePos.x - seatWorld.x) * carLeft.x + (anklePos.z - seatWorld.z) * carLeft.z);
      const ow = smoothstep(MOCAP.cabinOutMin, MOCAP.cabinOutMax, outCoord);
      outWeight[f.side] = ow;
      rawAnkleY[f.side] = anklePos.y - seatWorld.y;
      const lift = Math.max(0, rawAnkleY[f.side] - f.restLift * rigScale);
      rawLift[f.side] = lift;
      soleQ.copy(f.restQ).invert().premultiply(ankleQ);
      const fy = ground ? soleSurface(ground, seatWorld.y, anklePos.x, anklePos.z, soleQ) : anchorFloor;
      groundAtFoot[f.side] = fy;
      const sw = ow * (1 - smoothstep(0.03, 0.18, lift));
      footSupportW[f.side] = sw;
      weightSum += sw;
      weightedFloor += sw * fy;
    }
    let outsideGroundY = anchorFloor;
    if (weightSum > 0.01) {
      const avg = weightedFloor / weightSum;
      const bothMin = Math.min(groundAtFoot.L, groundAtFoot.R);
      const bothW = clamp(Math.min(footSupportW.L, footSupportW.R), 0, 1);
      outsideGroundY = lerp(avg, bothMin, bothW);
    }
    const outsideDelta = clamp(outsideGroundY - seatWorld.y, -MOCAP.maxGroundDelta, MOCAP.maxGroundDelta);
    const seatDrop = seatLayout.hipHeight - MOCAP.seatedHipY * rigScale;
    const verticalOffset = seatDrop * seatedFit + outsideDelta * (1 - seatedFit);
    root.position.y += verticalOffset;
    root.updateMatrixWorld(true);

    const pedalBlend = entering
      ? eased((u - MOCAP.enterPedalFrom) / (1 - MOCAP.enterPedalFrom))
      : 1 - eased(u / MOCAP.exitPedalTo);

    for (const f of feet) {
      const sign = f.side === 'L' ? 1 : -1;
      f.leg.upper.getWorldPosition(hipPos);
      f.leg.lower.getWorldPosition(kneePos);
      f.leg.end.getWorldPosition(anklePos);
      f.leg.end.getWorldQuaternion(ankleQ);
      f.ball.getWorldPosition(ballPos);
      f.ball.getWorldQuaternion(ballQ);

      const ow = outWeight[f.side];
      const inW = 1 - ow;
      const soleLift = soleLiftFor(f, anklePos.y, ankleQ, ballPos.y, ballQ, rigScale);
      target.copy(anklePos);

      if (ow > 0.01) {
        soleQ.copy(f.restQ).invert().premultiply(ankleQ);
        const surfaceY = ground ? soleSurface(ground, seatWorld.y, anklePos.x, anklePos.z, soleQ) : anchorFloor;
        const minOutY = surfaceY + soleLift + MOCAP.soleClearance;
        const plantedW = (1 - smoothstep(0.015, MOCAP.plantedLiftBand, rawLift[f.side])) * smoothstep(0.45, 0.7, ow);
        const desiredOutY = lerp(Math.max(anklePos.y, minOutY), minOutY, plantedW);
        target.y = lerp(target.y, desiredOutY, ow);
      }

      if (inW > 0.01) {
        const floorY = seatWorld.y + seatLayout.pedalY - MOCAP.floorboardMargin;
        const minInY = Math.max(anklePos.y, floorY);
        target.y = lerp(target.y, Math.max(target.y, minInY), inW);
        if (pedalBlend > 0.01) {
          pedal.set(seatNow * seatLayout.pedalX + sign * CABIN.footSpread, seatLayout.pedalY, seatLayout.pedalZ)
            .applyQuaternion(carQuat)
            .add(carOrigin);
          target.lerp(pedal, pedalBlend * inW);
        }
      }

      const maxReach = f.reach * rigScale;
      dirVec.copy(target).sub(hipPos);
      const dist = dirVec.length();
      if (dist > maxReach) {
        const floorMinY = ow > 0.5 && ground ? groundAtFoot[f.side] + soleLift + MOCAP.soleClearance : -Infinity;
        target.copy(hipPos).addScaledVector(dirVec, maxReach / dist);
        if (target.y < floorMinY) target.y = floorMinY;
      }

      if (target.distanceToSquared(anklePos) > MOCAP.ikSkipSq || pedalBlend * inW > 0.01) {
        mid.copy(hipPos).add(anklePos).multiplyScalar(0.5);
        pole.copy(kneePos).sub(mid);
        if (pole.lengthSq() > 1e-6) {
          pole.normalize().multiplyScalar(MOCAP.poleReach).add(kneePos);
        } else {
          pole.copy(kneePos).addScaledVector(carFwd, MOCAP.poleReach);
        }
        if (pedalBlend * inW > 0.01) {
          seatedPole.copy(hipPos)
            .addScaledVector(carFwd, CABIN.poleForward)
            .addScaledVector(carLeft, sign * CABIN.poleSpread);
          seatedPole.y = hipPos.y + CABIN.poleLift;
          pole.lerp(seatedPole, pedalBlend * inW);
        }
        twoBoneIK(f.leg, target, pole, 1);
        f.leg.end.quaternion.copy(parentWorldQuaternionInverse(f.leg.end, parentInv).multiply(ankleQ));
        f.leg.end.updateMatrixWorld(true);
      }
    }

    const crossed = entering && doorSide !== seat ? eased(mode.cross) : 1;
    const wheelGrip = crossed * (entering
      ? eased((u - MOCAP.enterWheelFrom) / (1 - MOCAP.enterWheelFrom))
      : 1 - eased(u / MOCAP.exitWheelTo));
    if (arms && wheelGrip > 0.01) {
      const angle = steer * CABIN.steerGain;
      for (const side of FOOT_SIDES) {
        const sign = side === 'L' ? 1 : -1;
        const arm = arms[side];
        arm.upper.getWorldPosition(shoulderPos);
        arm.lower.getWorldPosition(elbowPos);
        arm.end.getWorldPosition(handPos);
        target.set(
          seat * seatLayout.wheelX + sign * CABIN.wheelRadius * Math.cos(angle),
          passenger ? 0.58 : seatLayout.wheelY + sign * CABIN.wheelRadius * Math.sin(angle),
          passenger ? 0.06 : seatLayout.wheelZ,
        ).applyQuaternion(carQuat).add(carOrigin);
        mid.copy(shoulderPos).add(handPos).multiplyScalar(0.5);
        pole.copy(elbowPos).sub(mid);
        if (pole.lengthSq() > 1e-6) {
          pole.normalize().multiplyScalar(0.45).add(elbowPos);
        } else {
          pole.set(seat * seatLayout.wheelX + sign * CABIN.elbowSpread, seatLayout.wheelY - 0.22, seatLayout.wheelZ - 0.37)
            .applyQuaternion(carQuat).add(carOrigin);
        }
        twoBoneIK(arm, target, pole, wheelGrip);
      }
    }
  };
}
