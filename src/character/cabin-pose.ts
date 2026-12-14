import * as THREE from 'three';
import { BOARDING, boardProgress, eased } from '../../sim/boarding.ts';
import { clamp, lerp } from '../../sim/math.ts';
import type { PlayerMode } from '../../sim/player.ts';
import { VEHICLE_SIM } from '../../sim/vehicles.ts';
import { doorHandle, driverDoorTarget, type DoorCarPose } from '../world/car-door.ts';
import { legOf, soleSurface, type GroundProbe } from './foot-plant.ts';
import { POSE } from './stride-pose.ts';
import { FOOT_SIDES } from './gait.ts';
import { parentWorldQuaternionInverse, rotateBoneWorld, twoBoneIK, type ArmsBySide } from './ik.ts';

export interface CabinVehicle {
  readonly id: number;
  readonly car: DoorCarPose;
  readonly air: { readonly y: number };
}

export const CABIN = {
  stepOver: { R: [0.04, 0.65], L: [0.42, 0.96] },
  ankle: 0.092, sillLift: 0.232, exitStepLift: 0.165, pedalHeight: 0.345,
  pedalX: 0.37, pedalZ: 0.385, footSpread: 0.12,
  outsideFootX: 1.4, outsideFootZ: -0.36, stagger: 0.16,
  kneeHeight: 0.65, kneeZ: 0.72, exitKneeZ: 0.28, poleSpread: 0.25,
  hipZ: -0.22, hipHeight: 0.438, hipApproachZ: -0.33, hipLock: 0.68, exitHipFrom: 0.20, exitHipSpan: 0.55, exitTurn: 0.48, stepClearance: 0.068,
  reachBend: 0.55, reachEnd: 0.23, release: 0.31, elbowOut: 0.52, elbowHeight: 0.64,
  wheelX: 0.365, wheelY: 0.745, wheelZ: 0.175, wheelRadius: 0.155, wheelGripFrom: 0.74,
  steerGain: 1.15, elbowSpread: 0.34, elbowZ: -0.2, elbowY: 0.52,
  kneeBlend: 0.19, exitBlend: 0.14, bodyScale: 0.86,
} as const;

export function createCabinPose(model: THREE.Object3D) {
  const waist = model.getObjectByName('DEF-spine001') ?? model.getObjectByName('DEF-spine.001');
  const legs = { L: legOf(model, 'L'), R: legOf(model, 'R') };
  const rest = {
    L: legs.L.end.getWorldQuaternion(new THREE.Quaternion()),
    R: legs.R.end.getWorldQuaternion(new THREE.Quaternion()),
  };
  const target = new THREE.Vector3(), pole = new THREE.Vector3(), hip = new THREE.Vector3();
  const axis = new THREE.Vector3(0, 1, 0), yaw = new THREE.Quaternion(), forward = new THREE.Vector3();
  const rotation = new THREE.Quaternion(), original = new THREE.Quaternion(), parent = new THREE.Quaternion();
  const origin = new THREE.Vector3();

  return (mode: PlayerMode, vehicle: CabinVehicle | undefined, hips: THREE.Bone | null, arms: ArmsBySide | null, steer: number, ground: GroundProbe | null, passenger = false) => {
    if (!vehicle || !hips || !('vehicleId' in mode) || vehicle.id !== mode.vehicleId) return;
    const car = vehicle.car;
    const seat = passenger ? -1 : 1;
    const exiting = mode.kind === 'exiting-vehicle';
    const entering = mode.kind === 'entering-vehicle';
    if (entering && mode.phase !== 'board') return;
    if (exiting && !passenger && ((mode.exitX - car.x) * Math.cos(car.yaw) - (mode.exitZ - car.z) * Math.sin(car.yaw) < BOARDING.exitDriverSideMinLateral
      || Math.abs(mode.exitY - vehicle.air.y) > BOARDING.exitRoofHeightDelta)) return;
    const board = entering ? boardProgress(mode) : 1;
    const t = clamp(exiting ? (1 - mode.progress) / (1 - BOARDING.exitSlideStart)
      : (board - BOARDING.boardSlideStart) / (BOARDING.seatedAt - BOARDING.boardSlideStart), 0, 1);
    origin.set(car.x, vehicle.air.y, car.z);
    yaw.setFromAxisAngle(axis, car.yaw);
    if (entering && arms && !mode.open && board < CABIN.release) {
      const offset = doorHandle(driverDoorTarget(mode, car));
      target.set(seat * offset.x, offset.y, offset.z).applyQuaternion(yaw).add(origin);
      pole.set(seat * VEHICLE_SIM.doorLocalX, CABIN.elbowHeight, VEHICLE_SIM.doorLocalZ + CABIN.elbowOut).applyQuaternion(yaw).add(origin);
      const grip = eased(board / BOARDING.openFrom) * eased((CABIN.release - board) / (CABIN.release - CABIN.reachEnd));
      if (waist instanceof THREE.Bone) {
        const bend = eased(board / BOARDING.openFrom) * eased((CABIN.reachEnd - board) / (CABIN.reachEnd - BOARDING.openFrom));
        rotateBoneWorld(waist, hip.set(0, 0, 1).applyQuaternion(yaw), seat * CABIN.reachBend * bend);
        waist.updateMatrixWorld(true);
      }
      twoBoneIK(passenger ? arms.R : arms.L, target, pole, grip);
    }
    if (t <= 0) return;
    const blend = exiting ? eased((t - CABIN.exitHipFrom) / CABIN.exitHipSpan) : eased(t / CABIN.hipLock);
    hips.getWorldPosition(hip);
    target.copy(hip).sub(origin).applyAxisAngle(axis, -car.yaw);
    target.z = lerp(target.z, lerp(CABIN.hipApproachZ, CABIN.hipZ, t), blend);
    target.y = lerp(target.y, CABIN.hipHeight, blend);
    target.applyQuaternion(yaw).add(origin);
    if (hips.parent) hips.position.copy(hips.parent.worldToLocal(target));
    hips.updateMatrixWorld(true);

    for (const side of FOOT_SIDES) {
      const sign = side === 'L' ? 1 : -1;
      const leg = legs[side];
      const [from, end] = CABIN.stepOver[passenger ? side === 'L' ? 'R' : 'L' : side];
      const step = eased((t - from) / (end - from));
      const weight = exiting ? 1 : eased(t / CABIN.kneeBlend);
      rotation.copy(yaw);
      target.set(seat * CABIN.outsideFootX, CABIN.ankle, CABIN.outsideFootZ + sign * CABIN.stagger).applyQuaternion(yaw).add(origin);
      if (exiting) {
        rotation.multiply(parent.setFromAxisAngle(axis, sign * POSE.footTurn * (1 - eased(step / CABIN.exitTurn))));
        target.set(sign * POSE.stance, 0, sign * POSE.stagger - POSE.ankleBehind).applyQuaternion(yaw);
        target.x += mode.exitX;
        target.z += mode.exitZ;
        const floor = ground ? soleSurface(ground, mode.exitY, target.x, target.z, rotation) : mode.exitY;
        target.y = floor + CABIN.ankle;
      } else if (entering) target.y = mode.doorY + CABIN.ankle;
      pole.set(seat * CABIN.pedalX + sign * CABIN.footSpread, CABIN.pedalHeight, CABIN.pedalZ).applyQuaternion(yaw).add(origin);
      target.lerp(pole, step);
      target.y += (exiting ? CABIN.exitStepLift : CABIN.sillLift) * Math.sin(step * Math.PI);
      const kneeDepth = exiting ? lerp(CABIN.exitKneeZ, CABIN.kneeZ, step) : CABIN.kneeZ;
      pole.set(seat * lerp(CABIN.outsideFootX, CABIN.pedalX, step) + sign * CABIN.poleSpread, CABIN.kneeHeight, kneeDepth).applyQuaternion(yaw).add(origin);
      if (exiting && t < CABIN.exitBlend) {
        leg.upper.getWorldPosition(hip);
        hip.add(forward.set(sign * CABIN.poleSpread, 0, 1).applyQuaternion(yaw));
        pole.lerp(hip, 1 - eased(t / CABIN.exitBlend));
      }
      leg.end.getWorldQuaternion(original);
      twoBoneIK(leg, target, pole, weight);
      rotation.multiply(rest[side]);
      leg.end.quaternion.copy(parentWorldQuaternionInverse(leg.end, parent).multiply(original.slerp(rotation, weight)));
      leg.end.updateMatrixWorld(true);

      if (arms && t > CABIN.wheelGripFrom) {
        const angle = steer * CABIN.steerGain;
        target.set(seat * CABIN.wheelX + sign * CABIN.wheelRadius * Math.cos(angle),
          passenger ? 0.58 : CABIN.wheelY + sign * CABIN.wheelRadius * Math.sin(angle), passenger ? 0.06 : CABIN.wheelZ).applyQuaternion(yaw).add(origin);
        pole.set(seat * CABIN.wheelX + sign * CABIN.elbowSpread, CABIN.elbowY, CABIN.elbowZ).applyQuaternion(yaw).add(origin);
        twoBoneIK(arms[side], target, pole, eased((t - CABIN.wheelGripFrom) / (1 - CABIN.wheelGripFrom)));
      }
    }
  };
}
